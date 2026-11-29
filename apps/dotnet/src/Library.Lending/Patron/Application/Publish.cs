using Library.Commons;

namespace Library.Lending.Patron;

// The patron component's events, built only from values its ports supply. A command event uses its own
// id as the correlation id; a handler event carries the cause's correlation and causation ids.
internal static class PatronPublish
{
    public static DomainEvent PatronCreated(ApplicationPorts ports, LendingPatron patron)
    {
        string eventId = ports.Ids.Next();
        return Events.NewEvent(
            "PatronCreated",
            patron.PatronId.Value,
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["patronType"] = patron.PatronType.Value,
            },
            eventId,
            ports.Clock.Now(),
            eventId,
            null);
    }

    public static DomainEvent BookPlacedOnHold(ApplicationPorts ports, PatronId patronId, Hold hold)
    {
        string eventId = ports.Ids.Next();
        return Events.NewEvent(
            "BookPlacedOnHold",
            hold.BookId.Value,
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patronId.Value,
                ["bookId"] = hold.BookId.Value,
                ["libraryBranchId"] = hold.LibraryBranchId.Value,
                ["till"] = hold.Till,
            },
            eventId,
            ports.Clock.Now(),
            eventId,
            null);
    }

    public static DomainEvent MaximumNumberOfHoldsReached(
        ApplicationPorts ports,
        PatronId patronId,
        int numberOfHolds)
    {
        string eventId = ports.Ids.Next();
        return Events.NewEvent(
            "MaximumNumberOfHoldsReached",
            patronId.Value,
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patronId.Value,
                ["numberOfHolds"] = (long)numberOfHolds,
            },
            eventId,
            ports.Clock.Now(),
            eventId,
            null);
    }

    public static DomainEvent BookHoldFailed(
        ApplicationPorts ports,
        PatronId patronId,
        Library.Catalogue.BookId bookId,
        string? libraryBranchId,
        string reason)
    {
        string eventId = ports.Ids.Next();
        return Events.NewEvent(
            "BookHoldFailed",
            patronId.Value,
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patronId.Value,
                ["bookId"] = bookId.Value,
                ["libraryBranchId"] = libraryBranchId,
                ["reason"] = reason,
            },
            eventId,
            ports.Clock.Now(),
            eventId,
            null);
    }

    public static DomainEvent BookHoldCanceled(
        ApplicationPorts ports,
        CancelledHold cancelled,
        DomainEvent cause)
    {
        string eventId = ports.Ids.Next();
        return Events.NewEvent(
            "BookHoldCanceled",
            cancelled.Patron.PatronId.Value,
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = cancelled.Patron.PatronId.Value,
                ["bookId"] = cancelled.Hold.BookId.Value,
                ["libraryBranchId"] = cancelled.Hold.LibraryBranchId.Value,
                ["reason"] = "duplicate",
            },
            eventId,
            ports.Clock.Now(),
            cause.CorrelationId,
            cause.EventId);
    }
}
