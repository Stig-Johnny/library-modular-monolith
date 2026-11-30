using Library.Commons;
using Library.Lending.Patron;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using BookId = Library.Catalogue.BookId;

namespace Library.Tests.Support;

// The ids and constants half of the Node port's test/support/library.ts (its application half is
// TestLibrary.cs): the parsed ids the scenario tests use, one home for each (a test that cannot parse its
// own fixture fails here, not later).
// Node's DAY in test/support/library.ts: one day in clock milliseconds, one home for every test.
internal static class TestTime
{
    public const long Day = 86_400_000;
}

internal static class TestIds
{
    public static BookId BookIdOf(string input)
    {
        Result<BookId, ValidationError> parsed = BookId.Of(input);
        Assert.IsTrue(parsed.IsOk, input);
        return parsed.Value;
    }

    public static PatronId PatronIdOf(string input)
    {
        Result<PatronId, ValidationError> parsed = PatronId.Of(input);
        Assert.IsTrue(parsed.IsOk, input);
        return parsed.Value;
    }

    public static LibraryBranchId BranchOf(string input)
    {
        Result<LibraryBranchId, ValidationError> parsed = LibraryBranchId.Of(input);
        Assert.IsTrue(parsed.IsOk, input);
        return parsed.Value;
    }
}

// The scenario tests' id generator: id-1, id-2, ... in call order, as the Node tests' counter.
public sealed class CountingIds : IdGenerator
{
    private int _next;

    public string Next()
    {
        _next += 1;
        return "id-" + _next.ToString(System.Globalization.CultureInfo.InvariantCulture);
    }
}

internal static class Payloads
{
    // Node's assert.deepEqual on a payload: the same keys, and each key with the same value.
    public static void AssertPayload(
        Dictionary<string, object?> expected,
        IReadOnlyDictionary<string, object?> actual)
    {
        CollectionAssert.AreEqual(SortedKeys(expected), SortedKeys(actual));
        foreach (KeyValuePair<string, object?> field in expected)
        {
            Assert.AreEqual(field.Value, actual[field.Key], field.Key);
        }
    }

    private static string[] SortedKeys(IEnumerable<KeyValuePair<string, object?>> fields)
    {
        List<string> keys = new List<string>();
        foreach (KeyValuePair<string, object?> field in fields) keys.Add(field.Key);
        keys.Sort(StringComparer.Ordinal);
        return keys.ToArray();
    }
}
