using System.Text;

namespace Library.Commons;

public sealed class SqlCapabilityError : Exception
{
    public SqlCapabilityError(string message)
        : base(message)
    {
    }
}

public sealed record SqlResult(IReadOnlyList<IReadOnlyDictionary<string, object?>> Rows, long Changes);

public interface OwnerSql
{
    SqlResult Sql(SqlText text);
}

// Made only by SqliteDatabase.CreateOwnerSql (P9-2 security review S23): a factory hands its owner the
// capability without ever passing a way to prepare unchecked text.
internal sealed class OwnerSqlCapability : OwnerSql
{
    private readonly string _owner;
    private readonly HashSet<string> _ownTables;
    private readonly HashSet<string> _allTables;
    private readonly Func<string, Statement> _prepareChecked;

    internal OwnerSqlCapability(
        string owner,
        IReadOnlyList<string> ownTables,
        IReadOnlyList<string> allTables,
        Func<string, Statement> prepareChecked)
    {
        _owner = owner;
        _ownTables = SqlCheck.LowerSet(ownTables);
        _allTables = SqlCheck.LowerSet(allTables);
        _prepareChecked = prepareChecked;
    }

    public SqlResult Sql(SqlText text)
    {
        IReadOnlyList<SqlPiece> pieces = text.Pieces();
        List<object?> values = new List<object?>();
        string runText = SqlCheck.JoinText(pieces, values);
        string firstWord = SqlCheck.CheckSql(runText, values.Count, _owner, _ownTables, _allTables);
        Statement statement = _prepareChecked(runText);
        object?[] bound = values.ToArray();
        if (firstWord == "select" || firstWord == "with")
        {
            return new SqlResult(statement.All(bound), 0);
        }

        long changes = statement.Run(bound);
        return new SqlResult(Array.Empty<IReadOnlyDictionary<string, object?>>(), changes);
    }
}

// The runtime half of G4, ported from the Node port's owner-sql.ts. Every comparison is ASCII and
// ordinal (P9-2 design review D8: lower-casing with the current culture turns JOIN into "joın" under
// tr-TR, and the table checks would then miss it).
internal static class SqlCheck
{
    private enum TokenKind
    {
        Word,
        Text,
        Number,
        Placeholder,
        Punctuation,
    }

    private sealed record Token(TokenKind Kind, string Value);

    private static readonly HashSet<string> FromListEnds = new HashSet<string>(
        new string[]
        {
            "where", "group", "order", "limit", "having", "union", "except", "intersect",
            "returning", "set", "values", "select",
        },
        StringComparer.Ordinal);

    private static readonly string[] AllowedFirstWords =
        new string[] { "select", "insert", "update", "delete", "with" };

    internal static HashSet<string> LowerSet(IReadOnlyList<string> names)
    {
        HashSet<string> result = new HashSet<string>(StringComparer.Ordinal);
        foreach (string name in names) result.Add(Lower(name));
        return result;
    }

    // Joins the pieces into the text that runs: value n becomes ?n. Neighbouring text parts (from
    // $"a" + $"b") are one part (design review D4).
    internal static string JoinText(IReadOnlyList<SqlPiece> pieces, List<object?> values)
    {
        StringBuilder text = new StringBuilder();
        bool afterValue = false;
        foreach (SqlPiece piece in pieces)
        {
            if (piece.IsValue)
            {
                values.Add(piece.Value);
                text.Append('?').Append(values.Count.ToString(System.Globalization.CultureInfo.InvariantCulture));
                afterValue = true;
                continue;
            }

            string part = piece.Text!; // a text piece always carries its text
            if (part.Contains('?'))
            {
                throw new SqlCapabilityError("values only through {}: ? in the text");
            }

            // A digit right after a value would turn ?1 into ?12.
            if (afterValue && part.Length > 0 && IsDigit(part[0]))
            {
                throw new SqlCapabilityError("values only through {}: digit right after a value");
            }

            if (part.Length > 0) afterValue = false;
            text.Append(part);
        }

        return text.ToString();
    }

    internal static string CheckSql(
        string text,
        int valueCount,
        string owner,
        HashSet<string> ownTables,
        HashSet<string> allTables)
    {
        List<Token> tokens = Tokenize(text);

        // Design review D2: the text that runs is the text checked, so every value must stand as its
        // own placeholder, in order; '{x}' inside quotes would be a string and drop the value.
        int expected = 1;
        foreach (Token token in tokens)
        {
            if (token.Kind != TokenKind.Placeholder) continue;
            if (token.Value != expected.ToString(System.Globalization.CultureInfo.InvariantCulture))
            {
                throw new SqlCapabilityError("values only through {}: a value is not a placeholder");
            }

            expected += 1;
        }

        if (expected - 1 != valueCount)
        {
            throw new SqlCapabilityError("values only through {}: a value is not a placeholder");
        }

        for (int index = 0; index < tokens.Count; index++)
        {
            Token token = tokens[index];
            if (token.Kind == TokenKind.Word)
            {
                string word = Lower(token.Value);
                if (index + 1 < tokens.Count && IsPunctuation(tokens[index + 1], "(") &&
                    (word == "changes" || word == "total_changes" || word == "last_insert_rowid"))
                {
                    throw new SqlCapabilityError("statement may not read connection counter: " + word);
                }
                CheckBannedWord(token.Value);
            }
            else if (token.Kind == TokenKind.Text)
            {
                foreach (string word in WordsIn(token.Value)) CheckBannedWord(word);
            }
        }

        foreach (Token token in tokens)
        {
            if (IsPunctuation(token, ";")) throw new SqlCapabilityError("cannot analyse: semicolon");
        }

        Token? first = tokens.Count > 0 ? tokens[0] : null;
        string firstWord = first is not null && first.Kind == TokenKind.Word ? Lower(first.Value) : "";
        if (Array.IndexOf(AllowedFirstWords, firstWord) < 0)
        {
            throw new SqlCapabilityError(
                "statement must start with SELECT, INSERT, UPDATE, DELETE or WITH");
        }

        HashSet<string> cteNames = new HashSet<string>(StringComparer.Ordinal);
        if (firstWord == "with")
        {
            foreach (string name in ReadWithNames(tokens))
            {
                if (allTables.Contains(name))
                {
                    throw new SqlCapabilityError($"WITH name shadows a table: {name}");
                }

                cteNames.Add(name);
            }
        }

        CheckTablePositions(tokens, owner, ownTables, cteNames);

        foreach (Token token in tokens)
        {
            // Lead review (J06): SQLite reads a single-quoted string in a table position as the table
            // (SELECT * FROM 'patrons'), so a string naming a table is checked like a word, as G4 does.
            if (token.Kind != TokenKind.Word && token.Kind != TokenKind.Text) continue;
            string name = Lower(token.Value);
            bool system = name.StartsWith("sqlite_", StringComparison.Ordinal);
            if (token.Kind == TokenKind.Text && !system && !allTables.Contains(name)) continue;
            if (system)
            {
                if (!ownTables.Contains(name))
                {
                    throw new SqlCapabilityError($"table not owned by {owner}: {name}");
                }

                continue;
            }

            if (!allTables.Contains(name)) continue;
            if (ownTables.Contains(name)) continue;
            if (cteNames.Contains(name)) continue;
            throw new SqlCapabilityError($"table not owned by {owner}: {name}");
        }

        return firstWord;
    }

    private static List<Token> Tokenize(string text)
    {
        if (text.Contains('\\')) throw new SqlCapabilityError("cannot analyse: backslash");

        List<Token> tokens = new List<Token>();
        int index = 0;
        while (index < text.Length)
        {
            char character = text[index];
            // Design review D1: a NUL ends SQLite's input while this checker reads on, so control
            // characters are refused everywhere, inside strings too.
            if (IsControl(character)) throw new SqlCapabilityError("cannot analyse: control character");

            if (IsSpace(character))
            {
                index += 1;
                continue;
            }

            if (character == '-' && At(text, index + 1) == '-')
            {
                throw new SqlCapabilityError("cannot analyse: comment");
            }

            if (character == '/' && At(text, index + 1) == '*')
            {
                throw new SqlCapabilityError("cannot analyse: comment");
            }

            if (character == '"' || character == '`' || character == '[')
            {
                throw new SqlCapabilityError("cannot analyse: quoted identifier");
            }

            if (character == '\'')
            {
                index += 1;
                StringBuilder value = new StringBuilder();
                bool closed = false;
                while (index < text.Length)
                {
                    char current = text[index];
                    if (IsControl(current)) throw new SqlCapabilityError("cannot analyse: control character");
                    if (current == '\'')
                    {
                        if (At(text, index + 1) == '\'')
                        {
                            value.Append('\'');
                            index += 2;
                            continue;
                        }

                        index += 1;
                        closed = true;
                        break;
                    }

                    value.Append(current);
                    index += 1;
                }

                if (!closed) throw new SqlCapabilityError("cannot analyse: statement");
                tokens.Add(new Token(TokenKind.Text, value.ToString()));
                continue;
            }

            if (character == '?')
            {
                // Only JoinText writes ?, always as ?n; the digits are the value's number.
                int start = index + 1;
                index = start;
                while (index < text.Length && IsDigit(text[index])) index += 1;
                if (index == start) throw new SqlCapabilityError("values only through {}: ? in the text");
                tokens.Add(new Token(TokenKind.Placeholder, text.Substring(start, index - start)));
                continue;
            }

            if (IsWordStart(character))
            {
                int start = index;
                while (index < text.Length && IsWordPart(text[index])) index += 1;
                tokens.Add(new Token(TokenKind.Word, text.Substring(start, index - start)));
                continue;
            }

            if (IsDigit(character))
            {
                int start = index;
                while (index < text.Length && IsNumberPart(text[index])) index += 1;
                tokens.Add(new Token(TokenKind.Number, text.Substring(start, index - start)));
                continue;
            }

            // Second security review (J06): SQLite reads :x, @x, $x and #x (also with non-ASCII names)
            // as parameters, so these characters are refused outside string literals; values enter
            // only through {}. Non-ASCII is refused there too.
            if (character == ':' || character == '@' || character == '$' || character == '#')
            {
                throw new SqlCapabilityError("values only through {}: parameter in the text");
            }

            if (character > '~') throw new SqlCapabilityError("cannot analyse: character outside ASCII");

            tokens.Add(new Token(TokenKind.Punctuation, character.ToString()));
            index += 1;
        }

        return tokens;
    }

    private static List<string> WordsIn(string text)
    {
        List<string> words = new List<string>();
        int index = 0;
        while (index < text.Length)
        {
            if (!IsWordStart(text[index]))
            {
                index += 1;
                continue;
            }

            int start = index;
            while (index < text.Length && IsWordPart(text[index])) index += 1;
            words.Add(text.Substring(start, index - start));
        }

        return words;
    }

    private static void CheckBannedWord(string word)
    {
        string lower = Lower(word);
        if (lower == "attach") throw new SqlCapabilityError("statement may not use ATTACH");
        // Third security review (J06), as a backstop: the schema-reading virtual tables and functions.
        if (lower == "dbstat" || lower == "bytecode" || lower == "tables_used")
        {
            throw new SqlCapabilityError($"statement may not use {lower}");
        }

        // Second security review (J06): INSERT OR ROLLBACK ends the caller's transaction.
        if (lower == "rollback") throw new SqlCapabilityError("statement may not use ROLLBACK");
        if (lower == "detach") throw new SqlCapabilityError("statement may not use DETACH");
        // Lead review (J06): table-valued pragma functions (pragma_table_list, ...) read the schema too.
        if (lower == "pragma" || lower.StartsWith("pragma_", StringComparison.Ordinal))
        {
            throw new SqlCapabilityError("statement may not use PRAGMA");
        }

        if (lower == "load_extension")
        {
            throw new SqlCapabilityError("statement may not use load_extension");
        }
    }

    private static List<string> ReadWithNames(List<Token> tokens)
    {
        List<string> names = new List<string>();
        int index = 1;
        if (IsWord(TokenAt(tokens, index), "recursive")) index += 1;

        while (index < tokens.Count)
        {
            Token name = tokens[index];
            if (name.Kind != TokenKind.Word) break;
            int next = index + 1;
            if (IsPunctuation(TokenAt(tokens, next), "("))
            {
                int afterColumns = SkipParens(tokens, next);
                if (afterColumns == -1) break;
                next = afterColumns;
            }

            if (!IsWord(TokenAt(tokens, next), "as")) break;
            int open = next + 1;
            // AS [NOT] MATERIALIZED (
            if (IsWord(TokenAt(tokens, open), "not") && IsWord(TokenAt(tokens, open + 1), "materialized"))
            {
                open += 2;
            }
            else if (IsWord(TokenAt(tokens, open), "materialized"))
            {
                open += 1;
            }

            if (!IsPunctuation(TokenAt(tokens, open), "(")) break;
            names.Add(Lower(name.Value));
            int end = SkipParens(tokens, open);
            if (end == -1) break;
            index = end;
            if (IsPunctuation(TokenAt(tokens, index), ","))
            {
                index += 1;
                continue;
            }

            break;
        }

        return names;
    }

    private static int SkipParens(List<Token> tokens, int open)
    {
        int depth = 0;
        for (int index = open; index < tokens.Count; index += 1)
        {
            if (IsPunctuation(tokens[index], "("))
            {
                depth += 1;
            }
            else if (IsPunctuation(tokens[index], ")"))
            {
                depth -= 1;
                if (depth == 0) return index + 1;
            }
        }

        return -1;
    }

    // Second security review (J06): G4 checks the name in every table position, and so must the run
    // time. A name after FROM, JOIN, INTO, UPDATE or IN, or after a comma in a FROM list, must be one
    // of the owner's tables or a WITH name. Unknown names (dbstat, a table-valued function),
    // schema-qualified names and a function call in a table position are refused.
    private static void CheckTablePositions(
        List<Token> tokens,
        string owner,
        HashSet<string> ownTables,
        HashSet<string> cteNames)
    {
        int depth = 0;
        HashSet<int> fromList = new HashSet<int>();
        // True when the next token stands in a table position.
        bool expect = false;
        // Fourth security review (J06): SQLite never resolves a write target (INSERT INTO, UPDATE,
        // DELETE FROM) to a WITH name; it writes the real table of that name. A target must be the
        // owner's own table.
        bool target = false;
        for (int index = 0; index < tokens.Count; index += 1)
        {
            Token token = tokens[index];

            if (expect)
            {
                expect = false;
                bool isTarget = target;
                target = false;
                if (IsPunctuation(token, "("))
                {
                    depth += 1;
                    // Third security review (J06): ( after a table position is a subquery only when
                    // SELECT, WITH or VALUES follows. Otherwise it groups table names (FROM (t),
                    // FROM (a, b)), and the names inside are table positions too.
                    Token? inner = TokenAt(tokens, index + 1);
                    if (IsWord(inner, "select") || IsWord(inner, "with") || IsWord(inner, "values")) continue;
                    fromList.Add(depth);
                    expect = true;
                    continue;
                }

                if (token.Kind != TokenKind.Word && token.Kind != TokenKind.Text)
                {
                    throw new SqlCapabilityError("cannot analyse: table position");
                }

                if (IsPunctuation(TokenAt(tokens, index + 1), "."))
                {
                    throw new SqlCapabilityError($"schema-qualified name not allowed: {token.Value}");
                }

                string lower = Lower(token.Value);
                if (ownTables.Contains(lower) || (!isTarget && cteNames.Contains(lower))) continue;
                // An owner's table may be followed by a column list (INSERT INTO t (a, b)); any other
                // name followed by ( is a table-valued function.
                if (IsPunctuation(TokenAt(tokens, index + 1), "("))
                {
                    throw new SqlCapabilityError($"table-valued function not allowed: {token.Value}");
                }

                throw new SqlCapabilityError($"table not owned by {owner}: {lower}");
            }

            if (IsPunctuation(token, "("))
            {
                depth += 1;
                continue;
            }

            if (IsPunctuation(token, ")"))
            {
                fromList.Remove(depth);
                depth -= 1;
                continue;
            }

            if (IsPunctuation(token, ","))
            {
                if (fromList.Contains(depth)) expect = true;
                continue;
            }

            if (token.Kind != TokenKind.Word) continue;

            string word = Lower(token.Value);
            Token? previous = TokenAt(tokens, index - 1);
            if (word == "window")
            {
                // Third security review (J06): WINDOW is not reserved, so it can be an alias. Only the
                // clause WINDOW <name> AS ( ends a FROM list.
                if (IsWord(TokenAt(tokens, index + 1)) &&
                    IsWord(TokenAt(tokens, index + 2), "as") &&
                    IsPunctuation(TokenAt(tokens, index + 3), "("))
                {
                    fromList.Remove(depth);
                }

                continue;
            }

            if (FromListEnds.Contains(word)) fromList.Remove(depth);
            if (word == "from")
            {
                // a IS [NOT] DISTINCT FROM b compares values; it names no table.
                Token? before = TokenAt(tokens, index - 2);
                if (IsWord(previous, "distinct") && (IsWord(before, "is") || IsWord(before, "not"))) continue;
                fromList.Add(depth);
                expect = true;
                target = IsWord(previous, "delete");
            }
            else if (word == "join")
            {
                expect = true;
            }
            else if (word == "into")
            {
                expect = true;
                target = true;
            }
            else if (word == "update")
            {
                // ON CONFLICT ... DO UPDATE SET updates the row in hand; it names no table (as in G4).
                if (IsWord(previous, "do")) continue;
                // UPDATE OR <conflict> name
                if (IsWord(TokenAt(tokens, index + 1), "or")) index += 2;
                expect = true;
                target = true;
            }
            else if (word == "in")
            {
                if (!IsPunctuation(TokenAt(tokens, index + 1), "(")) expect = true;
            }
        }

        if (expect) throw new SqlCapabilityError("cannot analyse: table position");
    }

    private static Token? TokenAt(List<Token> tokens, int index)
    {
        return index >= 0 && index < tokens.Count ? tokens[index] : null;
    }

    private static bool IsPunctuation(Token? token, string value)
    {
        return token is not null && token.Kind == TokenKind.Punctuation && token.Value == value;
    }

    private static bool IsWord(Token? token, string? value = null)
    {
        return token is not null && token.Kind == TokenKind.Word && (value is null || Lower(token.Value) == value);
    }

    private static char At(string text, int index) => index < text.Length ? text[index] : '\0';

    // ASCII only: A-Z become a-z, every other character stays as it is.
    private static string Lower(string text)
    {
        StringBuilder lower = new StringBuilder(text.Length);
        foreach (char character in text)
        {
            lower.Append(character >= 'A' && character <= 'Z' ? (char)(character + ('a' - 'A')) : character);
        }

        return lower.ToString();
    }

    private static bool IsWordStart(char character)
    {
        return (character >= 'A' && character <= 'Z') || (character >= 'a' && character <= 'z') || character == '_';
    }

    private static bool IsWordPart(char character)
    {
        return IsWordStart(character) || IsDigit(character) || character == '$';
    }

    private static bool IsDigit(char character) => character >= '0' && character <= '9';

    private static bool IsNumberPart(char character)
    {
        return IsDigit(character) || IsWordPart(character) || character == '.';
    }

    // Space, tab, LF and CR are the accepted whitespace in both backends.
    private static bool IsSpace(char character)
    {
        return character == ' ' || character == '\t' || character == '\n' || character == '\r';
    }

    // Below 0x20 except tab, LF and CR, and DEL: the one control-character rule of Commons' SQL.
    internal static bool IsControl(char character)
    {
        return (character < ' ' && !IsSpace(character)) || character == '\u007f';
    }
}
