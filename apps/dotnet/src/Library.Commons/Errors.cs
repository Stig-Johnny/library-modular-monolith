namespace Library.Commons;

public sealed class DuplicateReceiptError : Exception
{
    public DuplicateReceiptError(string eventId, string handlerId)
        : base($"receipt exists: {eventId} {handlerId}")
    {
        EventId = eventId;
        HandlerId = handlerId;
    }

    public string EventId { get; }

    public string HandlerId { get; }
}

public sealed class NestedTransactionError : Exception
{
    public NestedTransactionError()
        : base("transaction is already running")
    {
    }
}

public sealed class AggregateRootIsStale : Exception
{
    public AggregateRootIsStale(string aggregateType, string aggregateId)
        : base($"aggregate is stale: {aggregateType} {aggregateId}")
    {
        AggregateType = aggregateType;
        AggregateId = aggregateId;
    }

    public string AggregateType { get; }

    public string AggregateId { get; }
}

public sealed class MalformedEvent : Exception
{
    public MalformedEvent(string eventType, string eventId, string field, string reason)
        : base($"malformed {eventType} {eventId}: {reason}")
    {
        EventType = eventType;
        EventId = eventId;
        Field = field;
    }

    public string EventType { get; }

    public string EventId { get; }

    public string Field { get; }
}
