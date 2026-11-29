using Library.Catalogue;
using Library.Commons;

namespace Library.Lending.Patron;

// publish.ts: one builder for every patron event. The command takes its correlation id first; a
// handler event carries the cause's correlation and causation ids.
internal static class PatronPublish
{
    public static void PatronCreated(
        ApplicationPorts ports,
        LendingPatron patron,
        string correlationId)
    {
        PublishPatronEvent(
            ports,
            "PatronCreated",
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["patronType"] = patron.PatronType.Value,
            },
            patron.PatronId,
            correlationId,
            null);
    }

    public static void BookPlacedOnHold(
        ApplicationPorts ports,
        BookPlacedOnHold placed,
        string correlationId)
    {
        PublishPatronEvent(
            ports,
            "BookPlacedOnHold",
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = placed.PatronId.Value,
                ["bookId"] = placed.BookId.Value,
                ["libraryBranchId"] = placed.LibraryBranchId.Value,
                ["till"] = placed.Till,
            },
            placed.PatronId,
            correlationId,
            null);
    }

    public static void MaximumNumberOfHoldsReached(
        ApplicationPorts ports,
        MaximumNumberOfHoldsReached maximum,
        string correlationId)
    {
        PublishPatronEvent(
            ports,
            "MaximumNumberOfHoldsReached",
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = maximum.PatronId.Value,
                ["numberOfHolds"] = (long)maximum.NumberOfHolds,
            },
            maximum.PatronId,
            correlationId,
            null);
    }

    public static void BookHoldFailed(
        ApplicationPorts ports,
        BookHoldFailed failed,
        string correlationId)
    {
        PublishPatronEvent(
            ports,
            "BookHoldFailed",
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = failed.PatronId.Value,
                ["bookId"] = failed.BookId.Value,
                ["libraryBranchId"] = failed.LibraryBranchId?.Value,
                ["reason"] = failed.Reason,
            },
            failed.PatronId,
            correlationId,
            null);
    }

    public static void BookHoldCanceled(
        ApplicationPorts ports,
        CancelledHold cancelled,
        DomainEvent cause)
    {
        PublishPatronEvent(
            ports,
            "BookHoldCanceled",
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = cancelled.Patron.PatronId.Value,
                ["bookId"] = cancelled.Hold.BookId.Value,
                ["libraryBranchId"] = cancelled.Hold.LibraryBranchId.Value,
                ["reason"] = "duplicate",
            },
            cancelled.Patron.PatronId,
            cause.CorrelationId,
            cause.EventId);
    }

    private static void PublishPatronEvent(
        ApplicationPorts ports,
        string eventType,
        IReadOnlyDictionary<string, object?> payload,
        PatronId patronId,
        string correlationId,
        string? causationId)
    {
        ports.Publish(Events.NewEvent(
            eventType,
            patronId.Value,
            payload,
            ports.Ids.Next(),
            ports.Clock.Now(),
            correlationId,
            causationId));
    }
}
