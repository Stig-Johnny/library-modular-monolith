using Library.Commons;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Commons;

[TestClass]
public sealed class ResultTests
{
    [TestMethod(DisplayName = "valueOrThrow returns the value of an ok result")]
    public void ValueOrThrowReturnsTheValueOfAnOkResult()
    {
        string value = Results.ValueOrThrow(Result<string, ValidationError>.Ok("book-1"));

        Assert.AreEqual("book-1", value);
    }

    [TestMethod(DisplayName = "valueOrThrow throws the error of a failed result, so a corrupt stored value is loud")]
    public void ValueOrThrowThrowsTheErrorOfAFailedResult()
    {
        ValidationError error = new("bookId", "bookId must not be empty");

        ValidationError thrown = Assert.ThrowsExactly<ValidationError>(
            () => Results.ValueOrThrow(Result<string, ValidationError>.Err(error)));

        Assert.AreSame(error, thrown);
    }
}
