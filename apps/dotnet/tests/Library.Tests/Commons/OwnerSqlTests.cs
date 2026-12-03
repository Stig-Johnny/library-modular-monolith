using System.Globalization;
using Library.Commons;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Commons;

[TestClass]
public sealed class OwnerSqlTests
{
    private const string ConstantTitle = "Dune";

    private readonly List<SqliteTestDatabase> _opened = new List<SqliteTestDatabase>();

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (SqliteTestDatabase runtime in _opened) runtime.Dispose();
    }

    [TestMethod(DisplayName = "owner INSERT and SELECT run and return changes and rows")]
    public void OwnerInsertAndSelectRunAndReturnChangesAndRows()
    {
        OwnerSql capability = MakeCapability();

        SqlResult inserted = capability.Sql($"INSERT INTO owner_books (id, title) VALUES ({"book-1"}, {"Dune"})");
        Assert.AreEqual(0, inserted.Rows.Count);
        Assert.AreEqual(1L, inserted.Changes);

        SqlResult selected = capability.Sql($"SELECT id, title FROM owner_books WHERE id = {"book-1"}");
        Assert.AreEqual(0L, selected.Changes);
        Assert.AreEqual(1, selected.Rows.Count);
        Assert.AreEqual("book-1", selected.Rows[0]["id"]);
        Assert.AreEqual("Dune", selected.Rows[0]["title"]);
    }

    [TestMethod(DisplayName = "values are bound, not spliced into the statement text")]
    public void ValuesAreBoundNotSplicedIntoTheStatementText()
    {
        OwnerSql capability = MakeCapability();
        string value = "x' OR 1=1 --";

        capability.Sql($"INSERT INTO owner_books (id, title) VALUES ({"book-2"}, {value})");
        SqlResult selected = capability.Sql($"SELECT title FROM owner_books WHERE id = {"book-2"}");
        Assert.AreEqual(value, selected.Rows[0]["title"]);

        SqlResult counted = capability.Sql($"SELECT COUNT(*) AS total FROM owner_books");
        Assert.AreEqual(1L, counted.Rows[0]["total"]);
    }

    [TestMethod(DisplayName = "a WITH statement is allowed and its name does not need to be a table")]
    public void AWithStatementIsAllowedAndItsNameDoesNotNeedToBeATable()
    {
        OwnerSql capability = MakeCapability();
        capability.Sql($"INSERT INTO owner_books (id, title) VALUES ({"book-3"}, {"Emma"})");

        SqlResult selected = capability.Sql($"WITH recent AS (SELECT id, title FROM owner_books) SELECT id FROM recent");

        Assert.AreEqual(1, selected.Rows.Count);
        Assert.AreEqual("book-3", selected.Rows[0]["id"]);
    }

    [TestMethod(DisplayName = "the capability refuses ATTACH")]
    public void TheCapabilityRefusesAttach()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"ATTACH DATABASE {"file.db"} AS other"), "ATTACH");
    }

    [TestMethod(DisplayName = "the capability refuses DETACH")]
    public void TheCapabilityRefusesDetach()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"DETACH DATABASE {"other"}"), "DETACH");
    }

    [TestMethod(DisplayName = "the capability refuses PRAGMA")]
    public void TheCapabilityRefusesPragma()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"PRAGMA table_info(owner_books)"), "PRAGMA");
    }

    [TestMethod(DisplayName = "the capability refuses load_extension")]
    public void TheCapabilityRefusesTheExtensionLoader()
    {
        OwnerSql capability = MakeCapability();
        // The word alone, not Node's call: the repository gate bans the call form in every C# file
        // (nuget-mstest-sqlite-review.md 6.2.5), and the capability refuses the word before any syntax.
        Rejects(() => capability.Sql($"SELECT load_extension, {"x"}"), "load_extension");
    }

    [TestMethod(DisplayName = "the capability refuses two statements")]
    public void TheCapabilityRefusesTwoStatements()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT 1; SELECT 2"), "semicolon");
    }

    [TestMethod(DisplayName = "the capability refuses a trailing semicolon")]
    public void TheCapabilityRefusesATrailingSemicolon()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT 1;"), "semicolon");
    }

    [TestMethod(DisplayName = "the capability refuses a quoted identifier")]
    public void TheCapabilityRefusesAQuotedIdentifier()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT \"id\" FROM owner_books"), "quoted identifier");
    }

    [TestMethod(DisplayName = "the capability refuses a comment")]
    public void TheCapabilityRefusesAComment()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT id FROM owner_books -- trailing"), "comment");
    }

    [TestMethod(DisplayName = "the capability refuses a backslash")]
    public void TheCapabilityRefusesABackslash()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT 'a\\b'"), "backslash");
    }

    [TestMethod(DisplayName = "the capability refuses another owner's table")]
    public void TheCapabilityRefusesAnotherOwnersTable()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT * FROM other_table"), "table not owned by book: other_table");
    }

    [TestMethod(DisplayName = "the capability refuses a sqlite_ table")]
    public void TheCapabilityRefusesASqliteTable()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT * FROM sqlite_master"), "table not owned by book: sqlite_master");
    }

    [TestMethod(DisplayName = "the capability refuses a WITH name that shadows a table")]
    public void TheCapabilityRefusesAWithNameThatShadowsATable()
    {
        OwnerSql capability = MakeCapability();
        Rejects(
            () => capability.Sql($"WITH owner_books AS (SELECT 1 AS id) SELECT id FROM owner_books"),
            "WITH name shadows a table: owner_books");
    }

    [TestMethod(DisplayName = "the capability refuses a statement that does not start with an allowed word")]
    public void TheCapabilityRefusesAStatementThatDoesNotStartWithAnAllowedWord()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"DROP TABLE owner_books"), "must start with SELECT");
    }

    // Lead review (J06): SQLite reads a single-quoted string in a table position as the table itself.
    [TestMethod(DisplayName = "the capability refuses another owner's table written as a string literal")]
    public void TheCapabilityRefusesAnotherOwnersTableWrittenAsAStringLiteral()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT * FROM 'other_table'"), "table not owned by book: other_table");
        Rejects(() => capability.Sql($"SELECT * FROM 'sqlite_schema'"), "table not owned by book: sqlite_schema");
    }

    // Lead review (J06): table-valued pragma functions read the schema.
    [TestMethod(DisplayName = "the capability refuses a pragma table-valued function")]
    public void TheCapabilityRefusesAPragmaTableValuedFunction()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT name FROM pragma_table_list"), "PRAGMA");
    }

    // Lead review (J06): values enter only through {}.
    [TestMethod(DisplayName = "the capability refuses parameters written in the text")]
    public void TheCapabilityRefusesParametersWrittenInTheText()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT id FROM owner_books WHERE id = :x"), "values only through");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books WHERE id = @x"), "values only through");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books WHERE id = $x"), "values only through");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books WHERE id = ?"), "values only through");
    }

    // Lead review (J06): Node refuses an array built at run time. The C# form is a SqlText built by
    // hand whose parts and values do not add up to what the compiler would pass, and a default one.
    [TestMethod(DisplayName = "the capability refuses a call that is not a tagged template")]
    public void TheCapabilityRefusesACallThatIsNotATaggedTemplate()
    {
        OwnerSql capability = MakeCapability();
        SqlText built = new SqlText(0, 0);
        built.AppendLiteral("SELECT id FROM owner_books");

        SqlCapabilityError? handBuilt = null;
        try
        {
            capability.Sql(built);
        }
        catch (SqlCapabilityError error)
        {
            handBuilt = error;
        }

        Assert.IsNotNull(handBuilt);
        StringAssert.Contains(handBuilt.Message, "interpolated string");

        SqlCapabilityError? empty = null;
        try
        {
            capability.Sql(default);
        }
        catch (SqlCapabilityError error)
        {
            empty = error;
        }

        Assert.IsNotNull(empty);
        StringAssert.Contains(empty.Message, "interpolated string");
    }

    // Second security review (J06): every table position must name the owner's table or a WITH name.
    [TestMethod(DisplayName = "the capability refuses unknown names and functions in table positions")]
    public void TheCapabilityRefusesUnknownNamesAndFunctionsInTablePositions()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT name FROM dbstat"), "dbstat");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books, dbstat"), "dbstat");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books JOIN dbstat ON 1 = 1"), "dbstat");
        Rejects(
            () => capability.Sql($"SELECT b.id FROM owner_books b JOIN owner_books c ON b.id = c.id, dbstat"),
            "dbstat");
        Rejects(
            () => capability.Sql($"SELECT id FROM owner_books WHERE id IN other_table"),
            "table not owned by book: other_table");
        Rejects(() => capability.Sql($"SELECT id FROM (SELECT name AS id FROM dbstat)"), "dbstat");
        Rejects(
            () => capability.Sql($"SELECT value FROM json_each({"[1]"})"),
            "table-valued function not allowed: json_each");
        Rejects(() => capability.Sql($"SELECT id FROM main.owner_books"), "schema-qualified name not allowed: main");
        Rejects(() => capability.Sql($"INSERT INTO dbstat (name) VALUES ({"x"})"), "dbstat");
    }

    [TestMethod(DisplayName = "the capability still runs the owner table in every table position")]
    public void TheCapabilityStillRunsTheOwnerTableInEveryTablePosition()
    {
        OwnerSql capability = MakeCapability();
        capability.Sql($"INSERT INTO owner_books (id, title) VALUES ({"b1"}, {"Dune"})");
        SqlResult joined = capability.Sql($"SELECT b.id FROM owner_books b JOIN owner_books c ON b.id = c.id");
        Assert.AreEqual(1, joined.Rows.Count);
        SqlResult nested = capability.Sql(
            $"SELECT id FROM (SELECT id FROM owner_books) WHERE id IN (SELECT id FROM owner_books)");
        Assert.AreEqual(1, nested.Rows.Count);
        SqlResult updated = capability.Sql($"UPDATE owner_books SET title = {"Dune II"} WHERE id = {"b1"}");
        Assert.AreEqual(1L, updated.Changes);
    }

    // Second security review (J06): INSERT OR ROLLBACK would end the caller's transaction.
    [TestMethod(DisplayName = "the capability refuses ROLLBACK in a statement")]
    public void TheCapabilityRefusesRollbackInAStatement()
    {
        OwnerSql capability = MakeCapability();
        Rejects(
            () => capability.Sql($"INSERT OR ROLLBACK INTO owner_books (id, title) VALUES ({"b"}, {"t"})"),
            "ROLLBACK");
        Rejects(() => capability.Sql($"UPDATE OR ROLLBACK owner_books SET title = {"t"}"), "ROLLBACK");
    }

    // Second security review (J06): other parameter forms and a digit right after a value.
    [TestMethod(DisplayName = "the capability refuses other parameter forms")]
    public void TheCapabilityRefusesOtherParameterForms()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT id FROM owner_books WHERE id = #x"), "values only through");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books WHERE id = {"a"}1"), "digit right after a value");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books WHERE id = :é"), "values only through");
        Rejects(() => capability.Sql($"SELECT é FROM owner_books"), "outside ASCII");
    }

    // Third security review (J06): grouping parentheses, WINDOW as an alias, and the backstop words.
    [TestMethod(DisplayName = "the capability refuses tables hidden in grouping parentheses or after a WINDOW alias")]
    public void TheCapabilityRefusesTablesHiddenInGroupingParenthesesOrAfterAWindowAlias()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT name FROM (other_table)"), "table not owned by book: other_table");
        Rejects(() => capability.Sql($"SELECT id FROM ((other_table))"), "table not owned by book: other_table");
        Rejects(() => capability.Sql($"SELECT id FROM (owner_books b, other_table)"), "table not owned by book: other_table");
        Rejects(
            () => capability.Sql($"SELECT id FROM owner_books JOIN (other_table) ON 1 = 1"),
            "table not owned by book: other_table");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books, (other_table)"), "table not owned by book: other_table");
        Rejects(() => capability.Sql($"SELECT id FROM ('other_table')"), "table not owned by book: other_table");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books window, other_table"), "table not owned by book: other_table");
        Rejects(
            () => capability.Sql($"SELECT id FROM owner_books AS window, other_table"),
            "table not owned by book: other_table");
        Rejects(() => capability.Sql($"SELECT name FROM (dbstat)"), "dbstat");
        Rejects(() => capability.Sql($"SELECT {"x"} IN (SELECT 1 FROM bytecode)"), "bytecode");
    }

    // Third security review (J06): ordinary owner SQL that must keep working.
    [TestMethod(DisplayName = "the capability runs an upsert, IS DISTINCT FROM, a materialized WITH and a window clause")]
    public void TheCapabilityRunsAnUpsertIsDistinctFromAMaterializedWithAndAWindowClause()
    {
        OwnerSql capability = MakeCapability();
        capability.Sql($"INSERT INTO owner_books (id, title) VALUES ({"b1"}, {"Dune"})");
        SqlResult upsert = capability.Sql(
            $"INSERT INTO owner_books (id, title) VALUES ({"b1"}, {"Dune II"}) ON CONFLICT (id) DO UPDATE SET title = excluded.title");
        Assert.AreEqual(1L, upsert.Changes);
        SqlResult distinct = capability.Sql($"SELECT id FROM owner_books WHERE title IS NOT DISTINCT FROM {"Dune II"}");
        Assert.AreEqual(1, distinct.Rows.Count);
        SqlResult materialized = capability.Sql($"WITH c AS MATERIALIZED (SELECT id FROM owner_books) SELECT id FROM c");
        Assert.AreEqual(1, materialized.Rows.Count);
        SqlResult windowed = capability.Sql(
            $"SELECT id, row_number() OVER w AS n FROM owner_books WINDOW w AS (ORDER BY id)");
        Assert.AreEqual(1, windowed.Rows.Count);
        SqlResult grouped = capability.Sql($"SELECT b.id FROM (owner_books b)");
        Assert.AreEqual(1, grouped.Rows.Count);
    }

    // Fourth security review (J06): names in neither list, so only the table-position check can refuse
    // them (other_table is also refused by the later all-tables backstop, which would hide a revert).
    [TestMethod(DisplayName = "table positions refuse a name in no list, in every grouped or aliased shape")]
    public void TablePositionsRefuseANameInNoListInEveryGroupedOrAliasedShape()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT id FROM (unlisted)"), "table not owned by book: unlisted");
        Rejects(() => capability.Sql($"SELECT id FROM ((unlisted))"), "table not owned by book: unlisted");
        Rejects(() => capability.Sql($"SELECT id FROM (owner_books b, unlisted)"), "table not owned by book: unlisted");
        Rejects(
            () => capability.Sql($"SELECT id FROM owner_books JOIN (unlisted) ON 1 = 1"),
            "table not owned by book: unlisted");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books, (unlisted)"), "table not owned by book: unlisted");
        Rejects(() => capability.Sql($"SELECT id FROM ('unlisted')"), "table not owned by book: unlisted");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books window, unlisted"), "table not owned by book: unlisted");
        Rejects(
            () => capability.Sql($"SELECT id FROM owner_books AS window, unlisted"),
            "table not owned by book: unlisted");
    }

    // Fourth security review (J06): SQLite writes the real table when a WITH name is a write target.
    [TestMethod(DisplayName = "a WITH name is never accepted as a write target")]
    public void AWithNameIsNeverAcceptedAsAWriteTarget()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"WITH unlisted AS (SELECT 1) DELETE FROM unlisted"), "table not owned by book: unlisted");
        Rejects(
            () => capability.Sql($"WITH unlisted AS (SELECT 1) UPDATE unlisted SET id = {"x"}"),
            "table not owned by book: unlisted");
        Rejects(
            () => capability.Sql($"WITH unlisted AS (SELECT 1 AS id) INSERT INTO unlisted SELECT id FROM unlisted"),
            "table not owned by book: unlisted");
        SqlResult read = capability.Sql($"WITH c AS (SELECT id FROM owner_books) SELECT id FROM c");
        Assert.AreEqual(0, read.Rows.Count);
    }

    // Security round 4, T1 (J06): the conflict-clause forms write the real table too.
    [TestMethod(DisplayName = "a WITH name is not a write target in the OR and REPLACE forms either")]
    public void AWithNameIsNotAWriteTargetInTheOrAndReplaceFormsEither()
    {
        OwnerSql capability = MakeCapability();
        Rejects(
            () => capability.Sql($"WITH unlisted AS (SELECT 1) UPDATE OR IGNORE unlisted SET id = {"x"}"),
            "table not owned by book: unlisted");
        Rejects(
            () => capability.Sql($"WITH unlisted AS (SELECT 1 AS id) REPLACE INTO unlisted SELECT id FROM unlisted"),
            "table not owned by book: unlisted");
        Rejects(
            () => capability.Sql($"WITH unlisted AS (SELECT 1 AS id) INSERT OR REPLACE INTO unlisted SELECT id FROM unlisted"),
            "table not owned by book: unlisted");
    }

    // P9-2 design review D8: the checks are ASCII and ordinal. Under tr-TR, culture-aware lower-casing
    // turns JOIN into "joın", which would hide the table after it.
    [TestMethod(DisplayName = "the checks hold under the Turkish culture")]
    public void TheChecksHoldUnderTheTurkishCulture()
    {
        CultureInfo before = CultureInfo.CurrentCulture;
        CultureInfo turkish = new CultureInfo("tr-TR");
        // The test means something only where the culture really lower-cases I to a dotless i.
        Assert.AreNotEqual("join", "JOIN".ToLower(turkish));
        try
        {
            CultureInfo.CurrentCulture = turkish;
            OwnerSql capability = MakeCapability();
            Rejects(
                () => capability.Sql($"SELECT 1 FROM OWNER_BOOKS JOIN OTHER_TABLE ON 1 = 1"),
                "table not owned by book: other_table");
            Rejects(() => capability.Sql($"SELECT 1 FROM OWNER_BOOKS JOIN UNLISTED ON 1 = 1"), "table not owned by book: unlisted");
            Rejects(() => capability.Sql($"SELECT * FROM 'OTHER_TABLE'"), "table not owned by book: other_table");
            Rejects(() => capability.Sql($"SELECT 1 FROM OWNER_BOOKS WHERE 1 IN (SELECT 1 FROM DBSTAT)"), "dbstat");
            Rejects(() => capability.Sql($"INSERT OR ROLLBACK INTO OWNER_BOOKS (ID, TITLE) VALUES ({"b"}, {"t"})"), "ROLLBACK");
            capability.Sql($"INSERT INTO OWNER_BOOKS (ID, TITLE) VALUES ({"b1"}, {"Dune"})");
            SqlResult joined = capability.Sql($"SELECT B.ID FROM OWNER_BOOKS B JOIN OWNER_BOOKS C ON B.ID = C.ID");
            Assert.AreEqual(1, joined.Rows.Count);
        }
        finally
        {
            CultureInfo.CurrentCulture = before;
        }
    }

    // P9-2 design review D1: a NUL ends SQLite's input while the checker would read on.
    [TestMethod(DisplayName = "the capability refuses control characters, inside strings too")]
    public void TheCapabilityRefusesControlCharactersInsideStringsToo()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT id FROM owner_books\u0000 WHERE 1 = 1"), "control character");
        Rejects(() => capability.Sql($"SELECT 'a\u0000' FROM owner_books"), "control character");
        Rejects(() => capability.Sql($"SELECT id FROM owner_books\u007f"), "control character");
        Rejects(() => capability.Sql($"SELECT id\u000bFROM owner_books"), "control character");
        Rejects(() => capability.Sql($"SELECT id\u000cFROM owner_books"), "control character");
        SqlResult spaced = capability.Sql($"SELECT\tid\r\nFROM owner_books WHERE 1 = 1");
        Assert.AreEqual(0, spaced.Rows.Count);
    }

    // P9-2 design review D2: a value inside quotes would be the string '?1' and the value would be lost.
    [TestMethod(DisplayName = "a value inside a string literal is refused")]
    public void AValueInsideAStringLiteralIsRefused()
    {
        OwnerSql capability = MakeCapability();
        Rejects(
            () => capability.Sql($"SELECT id FROM owner_books WHERE title = '{"Dune"}'"),
            "a value is not a placeholder");
        Rejects(
            () => capability.Sql($"SELECT id FROM owner_books WHERE title = 'x{"Dune"}y'"),
            "a value is not a placeholder");
    }

    // P9-2 design review D4 and D10: joined interpolated strings are one statement, and a constant in a
    // hole stays a bound value (were it text, Dune would be read as a column and the insert would fail).
    [TestMethod(DisplayName = "joined interpolated strings and constant values are bound like any value")]
    public void JoinedInterpolatedStringsAndConstantValuesAreBoundLikeAnyValue()
    {
        OwnerSql capability = MakeCapability();
        SqlResult inserted = capability.Sql($"INSERT INTO owner_books (id, title) VALUES ({"c1"}, {ConstantTitle})");
        Assert.AreEqual(1L, inserted.Changes);
        SqlResult selected = capability.Sql($"SELECT title FROM owner_books " + $"WHERE id = {"c1"}");
        Assert.AreEqual(1, selected.Rows.Count);
        Assert.AreEqual("Dune", selected.Rows[0]["title"]);
        Rejects(
            () => capability.Sql($"SELECT id FROM owner_books WHERE id = {"c1"}" + $"1"),
            "digit right after a value");
    }

    [TestMethod(DisplayName = "long and null values are bound with their SQL types")]
    public void LongAndNullValuesAreBoundWithTheirSqlTypes()
    {
        OwnerSql capability = MakeCapability();
        long? missing = null;
        SqlResult typed = capability.Sql(
            $"SELECT typeof({9007199254740991L}) AS big, typeof({(string?)null}) AS no_text, typeof({missing}) AS no_number, typeof({7}) AS small");
        Assert.AreEqual("integer", typed.Rows[0]["big"]);
        Assert.AreEqual("null", typed.Rows[0]["no_text"]);
        Assert.AreEqual("null", typed.Rows[0]["no_number"]);
        Assert.AreEqual("integer", typed.Rows[0]["small"]);
    }

    // P9-2 security review S29: the capability reads string literals, so comment-like text inside one is
    // data, as in the Node port.
    [TestMethod(DisplayName = "comment-like text inside a string literal is data")]
    public void CommentLikeTextInsideAStringLiteralIsData()
    {
        OwnerSql capability = MakeCapability();
        capability.Sql($"INSERT INTO owner_books (id, title) VALUES ({"b1"}, 'a--b /* c */ ;')");
        SqlResult selected = capability.Sql($"SELECT title FROM owner_books WHERE title = 'a--b /* c */ ;'");
        Assert.AreEqual(1, selected.Rows.Count);
        Assert.AreEqual("a--b /* c */ ;", selected.Rows[0]["title"]);
    }

    [TestMethod(DisplayName = "the capability refuses connection counters")]
    public void RefusesConnectionCounters()
    {
        OwnerSql capability = MakeCapability();
        Rejects(() => capability.Sql($"SELECT changes()"), "connection counter");
        Rejects(() => capability.Sql($"SELECT TOTAL_CHANGES()"), "connection counter");
        Rejects(() => capability.Sql($"SELECT last_insert_rowid()"), "connection counter");
        Assert.AreEqual(1L, capability.Sql($"SELECT 1 AS changes").Rows[0]["changes"]);
    }

    private OwnerSql MakeCapability()
    {
        SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        _opened.Add(runtime);
        runtime.Database.Exec("CREATE TABLE owner_books (id TEXT PRIMARY KEY, title TEXT NOT NULL)");
        return runtime.Database.CreateOwnerSql(
            "book",
            new string[] { "owner_books" },
            new string[] { "owner_books", "other_table" });
    }

    private static void Rejects(Action run, string fragment)
    {
        SqlCapabilityError error = Assert.ThrowsExactly<SqlCapabilityError>(run);
        StringAssert.Contains(error.Message, fragment);
    }
}
