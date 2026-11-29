namespace Library.Commons;

public sealed class RowShapeError : Exception
{
    public RowShapeError(string column, string expected, object? found, bool missing)
        : base($"column {column}: expected {expected}, found {FoundOf(found, missing)}")
    {
        Column = column;
    }

    public string Column { get; }

    // The Node port's wording, so the three apps report a bad row the same way.
    private static string FoundOf(object? value, bool missing)
    {
        if (missing) return "missing column";
        return value switch
        {
            null => "NULL",
            string text => $"string {text}",
            long number => $"number {number.ToString(System.Globalization.CultureInfo.InvariantCulture)}",
            double number => $"number {number.ToString(System.Globalization.CultureInfo.InvariantCulture)}",
            byte[] bytes => $"blob of {bytes.Length} bytes",
            _ => "a value of another type",
        };
    }
}

public static class Rows
{
    // Node reads SQLite integers as JavaScript numbers; the C# port keeps the same safe range so a
    // row that one app refuses is refused by the others too.
    private const long MaxSafeInteger = 9007199254740991;

    public static string ReadText(IReadOnlyDictionary<string, object?> row, string column)
    {
        bool present = row.TryGetValue(column, out object? value);
        if (present && value is string text) return text;
        throw new RowShapeError(column, "text", value, !present);
    }

    public static long ReadInteger(IReadOnlyDictionary<string, object?> row, string column)
    {
        bool present = row.TryGetValue(column, out object? value);
        if (present && value is long number && IsSafe(number)) return number;
        throw new RowShapeError(column, "integer", value, !present);
    }

    public static long? ReadNullableInteger(IReadOnlyDictionary<string, object?> row, string column)
    {
        bool present = row.TryGetValue(column, out object? value);
        if (present && value is null) return null;
        if (present && value is long number && IsSafe(number)) return number;
        throw new RowShapeError(column, "integer", value, !present);
    }

    private static bool IsSafe(long number) => number is >= -MaxSafeInteger and <= MaxSafeInteger;
}
