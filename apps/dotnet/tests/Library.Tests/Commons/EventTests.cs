using Library.Commons;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Commons;

[TestClass]
public sealed class EventTests
{
    [TestMethod(DisplayName = "eventField returns the parsed value of a good field")]
    public void EventFieldReturnsTheParsedValueOfAGoodField()
    {
        string value = Events.EventField(
            EventWith(new Dictionary<string, object?> { ["bookId"] = " book-1 " }),
            "bookId",
            BookIdField);

        Assert.AreEqual("book-1", value);
    }

    [TestMethod(DisplayName = "eventField throws MalformedEvent naming a missing field")]
    public void EventFieldThrowsMalformedEventNamingAMissingField()
    {
        MalformedEvent error = Assert.ThrowsExactly<MalformedEvent>(
            () => Events.EventField(EventWith(new Dictionary<string, object?>()), "bookId", BookIdField));

        AssertMalformedFor("bookId", error);
    }

    [TestMethod(DisplayName = "eventField throws MalformedEvent naming a non-string field")]
    public void EventFieldThrowsMalformedEventNamingANonStringField()
    {
        MalformedEvent error = Assert.ThrowsExactly<MalformedEvent>(
            () => Events.EventField(
                EventWith(new Dictionary<string, object?> { ["bookId"] = 7 }),
                "bookId",
                BookIdField));

        AssertMalformedFor("bookId", error);
    }

    [TestMethod(DisplayName = "eventField throws MalformedEvent naming a field whose parse fails")]
    public void EventFieldThrowsMalformedEventNamingAFieldWhoseParseFails()
    {
        MalformedEvent error = Assert.ThrowsExactly<MalformedEvent>(
            () => Events.EventField(
                EventWith(new Dictionary<string, object?> { ["bookId"] = "   " }),
                "bookId",
                BookIdField));

        AssertMalformedFor("bookId", error);
    }

    [TestMethod(DisplayName = "nullableIntegerField accepts null and safe integers, rejects anything else")]
    public void NullableIntegerFieldAcceptsNullAndSafeIntegersRejectsAnythingElse()
    {
        long? nothing = Events.NullableIntegerField(
            EventWith(new Dictionary<string, object?> { ["till"] = null }),
            "till");
        Assert.IsNull(nothing);

        long? fiveThousand = Events.NullableIntegerField(
            EventWith(new Dictionary<string, object?> { ["till"] = 5000L }),
            "till");
        Assert.AreEqual<long?>(5000L, fiveThousand);

        MalformedEvent missing = Assert.ThrowsExactly<MalformedEvent>(
            () => Events.NullableIntegerField(EventWith(new Dictionary<string, object?>()), "till"));
        AssertMalformedFor("till", missing);

        MalformedEvent text = Assert.ThrowsExactly<MalformedEvent>(
            () => Events.NullableIntegerField(
                EventWith(new Dictionary<string, object?> { ["till"] = "5000" }),
                "till"));
        AssertMalformedFor("till", text);

        MalformedEvent fractional = Assert.ThrowsExactly<MalformedEvent>(
            () => Events.NullableIntegerField(
                EventWith(new Dictionary<string, object?> { ["till"] = 1.5 }),
                "till"));
        AssertMalformedFor("till", fractional);
    }

    private static DomainEvent EventWith(IReadOnlyDictionary<string, object?> payload)
    {
        return Events.NewEvent(
            type: "BookPlacedOnHold",
            aggregateId: "book-1",
            payload: payload,
            eventId: "event-1",
            occurredAt: 1000,
            correlationId: "correlation-1",
            causationId: null);
    }

    private static Result<string, ValidationError> BookIdField(string text)
    {
        return Results.TrimmedNonEmpty("bookId", text);
    }

    private static void AssertMalformedFor(string field, MalformedEvent error)
    {
        Assert.AreEqual("BookPlacedOnHold", error.EventType);
        Assert.AreEqual("event-1", error.EventId);
        Assert.AreEqual(field, error.Field);
    }
}
