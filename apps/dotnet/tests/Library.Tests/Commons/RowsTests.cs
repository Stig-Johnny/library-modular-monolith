using Library.Commons;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Commons;

// SQLite hands C# every integer as a long, so Node's number and bigint cases are both long here.
[TestClass]
public sealed class RowsTests
{
    [TestMethod(DisplayName = "readText accepts text and rejects every other value")]
    public void ReadTextAcceptsTextAndRejectsEveryOtherValue()
    {
        Assert.AreEqual("Dune", Rows.ReadText(Row("title", "Dune"), "title"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadText(Row("title", 7L), "title"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadText(Row("title", 7.0), "title"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadText(Row("title", null), "title"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadText(Empty(), "title"));
    }

    [TestMethod(DisplayName = "readInteger accepts integers, converts safe bigints and rejects every other value")]
    public void ReadIntegerAcceptsIntegersConvertsSafeBigintsAndRejectsEveryOtherValue()
    {
        Assert.AreEqual(3L, Rows.ReadInteger(Row("version", 3L), "version"));
        Assert.AreEqual(9007199254740991L, Rows.ReadInteger(Row("version", 9007199254740991L), "version"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadInteger(Row("version", "3"), "version"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadInteger(Row("version", null), "version"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadInteger(Empty(), "version"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadInteger(Row("version", 3.5), "version"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadInteger(Row("version", 9007199254740993L), "version"));
    }

    [TestMethod(DisplayName = "readNullableInteger accepts integers and NULL and rejects every other value")]
    public void ReadNullableIntegerAcceptsIntegersAndNullAndRejectsEveryOtherValue()
    {
        Assert.AreEqual(3L, Rows.ReadNullableInteger(Row("till", 3L), "till"));
        Assert.AreEqual(-9007199254740991L, Rows.ReadNullableInteger(Row("till", -9007199254740991L), "till"));
        Assert.IsNull(Rows.ReadNullableInteger(Row("till", null), "till"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadNullableInteger(Row("till", "3"), "till"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadNullableInteger(Empty(), "till"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadNullableInteger(Row("till", 3.5), "till"));
        Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadNullableInteger(Row("till", 9007199254740993L), "till"));
    }

    [TestMethod(DisplayName = "RowShapeError names the column and what was found")]
    public void RowShapeErrorNamesTheColumnAndWhatWasFound()
    {
        RowShapeError error = Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadText(Row("title", null), "title"));
        Assert.AreEqual("column title: expected text, found NULL", error.Message);
        Assert.AreEqual("title", error.Column);
        RowShapeError missing = Assert.ThrowsExactly<RowShapeError>(() => Rows.ReadText(Empty(), "title"));
        Assert.AreEqual("column title: expected text, found missing column", missing.Message);
    }

    private static Dictionary<string, object?> Row(string column, object? value)
    {
        return new Dictionary<string, object?>(StringComparer.Ordinal) { [column] = value };
    }

    private static Dictionary<string, object?> Empty()
    {
        return new Dictionary<string, object?>(StringComparer.Ordinal);
    }
}
