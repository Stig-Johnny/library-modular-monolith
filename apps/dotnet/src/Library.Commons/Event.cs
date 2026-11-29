namespace Library.Commons;

public sealed record DomainEvent(
    string EventId,
    string Type,
    int SchemaVersion,
    long OccurredAt,
    string AggregateId,
    string? CausationId,
    string CorrelationId,
    IReadOnlyDictionary<string, object?> Payload);

public sealed record Manifest(
    IReadOnlyDictionary<string, IReadOnlyList<string>> Publishes,
    IReadOnlyDictionary<string, IReadOnlyList<string>> Handles);

public sealed record PublisherIdentity(string Module, string Component);

public sealed record OutboxRow(
    long Seq,
    DomainEvent Event,
    PublisherIdentity Publisher,
    IReadOnlyDictionary<string, int> Attempts);

public sealed record OutboxEntry(DomainEvent Event, PublisherIdentity Publisher);

public static class Events
{
    private const long MaxSafeInteger = 9007199254740991;

    public static DomainEvent NewEvent(
        string type,
        string aggregateId,
        IReadOnlyDictionary<string, object?> payload,
        string eventId,
        long occurredAt,
        string correlationId,
        string? causationId)
    {
        return new DomainEvent(
            EventId: eventId,
            Type: type,
            SchemaVersion: 1,
            OccurredAt: occurredAt,
            AggregateId: aggregateId,
            CausationId: causationId,
            CorrelationId: correlationId,
            Payload: payload);
    }

    public static long? NullableIntegerField(DomainEvent @event, string field)
    {
        if (!@event.Payload.TryGetValue(field, out object? value))
        {
            // A missing field is undefined in the Node port, not null: it is malformed, not absent.
            throw new MalformedEvent(
                @event.Type,
                @event.EventId,
                field,
                $"{field} must be a number or null");
        }

        if (value is null) return null;

        long? number = value switch
        {
            int integer => integer,
            long integer => integer,
            short integer => integer,
            sbyte integer => integer,
            byte integer => integer,
            ushort integer => integer,
            uint integer => integer,
            _ => null,
        };
        // Number.isSafeInteger in the Node port: a number outside this range has already lost precision.
        if (number is >= -MaxSafeInteger and <= MaxSafeInteger) return number;

        throw new MalformedEvent(
            @event.Type,
            @event.EventId,
            field,
            $"{field} must be a number or null");
    }

    public static T EventField<T>(
        DomainEvent @event,
        string field,
        Func<string, Result<T, ValidationError>> parse)
    {
        if (!@event.Payload.TryGetValue(field, out object? value))
        {
            // A missing field is undefined in the Node port, not a string, so it is malformed.
            throw new MalformedEvent(
                @event.Type,
                @event.EventId,
                field,
                $"{field} must be a string");
        }

        if (value is not string text)
        {
            throw new MalformedEvent(
                @event.Type,
                @event.EventId,
                field,
                $"{field} must be a string");
        }

        Result<T, ValidationError> parsed = parse(text);
        if (!parsed.IsOk)
        {
            throw new MalformedEvent(
                @event.Type,
                @event.EventId,
                field,
                parsed.Error.Message);
        }

        return parsed.Value;
    }
}
