using System.Runtime.CompilerServices;

namespace Library.Commons;

// The C# form of the Node port's sql tagged template. For Sql($"... {value} ..."), the compiler calls
// AppendLiteral for each text part and AppendFormatted for each value, so a value never becomes SQL
// text. Only string, long (and narrower integers) and null compile as values; there is no overload
// with an alignment or a format. The constructor and the Append methods are public only because the
// compiler-generated code lives in the caller's project; the repository gate refuses them outside
// Library.Commons (P9-2 design review D3).
[InterpolatedStringHandler]
public ref struct SqlText
{
    private readonly int _literalLength;
    private readonly int _formattedCount;
    private readonly List<SqlPiece> _pieces;

    public SqlText(int literalLength, int formattedCount)
    {
        _literalLength = literalLength;
        _formattedCount = formattedCount;
        _pieces = new List<SqlPiece>();
    }

    public void AppendLiteral(string text)
    {
        _pieces.Add(new SqlPiece(false, text, null));
    }

    public void AppendFormatted(string? value)
    {
        _pieces.Add(new SqlPiece(true, null, value));
    }

    public void AppendFormatted(long value)
    {
        _pieces.Add(new SqlPiece(true, null, value));
    }

    public void AppendFormatted(long? value)
    {
        _pieces.Add(new SqlPiece(true, null, value));
    }

    // Design review D9: a char would widen to long and bind its code. Choosing this overload is a
    // compile error.
    [Obsolete("a char is not an SQL value: pass a string", error: true)]
    public void AppendFormatted(char value)
    {
        throw new SqlCapabilityError("a char is not an SQL value");
    }

    // Security review S9: the same for a nullable char, which would widen to long?.
    [Obsolete("a char is not an SQL value: pass a string", error: true)]
    public void AppendFormatted(char? value)
    {
        throw new SqlCapabilityError("a char is not an SQL value");
    }

    // The pieces in order, after the detector: the compiler passes the total length of the text parts
    // and the number of values, and a SqlText built by hand that does not add up is refused (the C#
    // form of Node's check that the template object is real). A default SqlText has no pieces.
    internal IReadOnlyList<SqlPiece> Pieces()
    {
        if (_pieces is null) throw new SqlCapabilityError("sql must be used as an interpolated string");
        int literalLength = 0;
        int values = 0;
        foreach (SqlPiece piece in _pieces)
        {
            if (piece.IsValue) values += 1;
            else literalLength += piece.Text!.Length; // a text piece always carries its text
        }

        if (literalLength != _literalLength || values != _formattedCount)
        {
            throw new SqlCapabilityError("sql must be used as an interpolated string");
        }

        return _pieces;
    }
}

internal sealed record SqlPiece(bool IsValue, string? Text, object? Value);
