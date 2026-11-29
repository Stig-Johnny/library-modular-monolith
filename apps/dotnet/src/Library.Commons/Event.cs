namespace Library.Commons;

public sealed record DomainEvent(
    string EventId,
    string Type,
    int SchemaVersion,
    long OccurredAt,
    string AggregateId,
    string? CausationId,
    string CorrelationId,
    // A payload value is a string, a long or null, nothing else; the outbox stores and restores exactly these.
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
    // JavaScript's Number.MAX_SAFE_INTEGER: the one bound for a number the three apps all carry exactly
    // (P9-4 review R7: one home, used by the payload rule, the row readers and lending's hold end).
    public const long MaxSafeInteger = 9007199254740991;

    public static DomainEvent NewEvent(
        string type,
        string aggregateId,
        IReadOnlyDictionary<string, object?> payload,
        string eventId,
        long occurredAt,
        string correlationId,
        string? causationId)
    {
        // A copy, so a later mutation of the caller's dictionary cannot change the event.
        Dictionary<string, object?> stored =
            new Dictionary<string, object?>(payload, StringComparer.Ordinal);
        CheckPayload(stored);

        return new DomainEvent(
            EventId: eventId,
            Type: type,
            SchemaVersion: 1,
            OccurredAt: occurredAt,
            AggregateId: aggregateId,
            CausationId: causationId,
            CorrelationId: correlationId,
            Payload: stored);
    }

    // The one payload rule: NewEvent and the publisher both call this, so a hand-built event
    // (or a with copy) cannot take a bad value into an outbox.
    internal static void CheckPayload(IReadOnlyDictionary<string, object?> payload)
    {
        foreach (KeyValuePair<string, object?> field in payload)
        {
            if (field.Value is null or string) continue;
            if (field.Value is long number && number is >= -MaxSafeInteger and <= MaxSafeInteger)
            {
                continue;
            }

            throw new ArgumentException(
                $"{field.Key} must be a string, a long within the safe-integer range, or null",
                nameof(payload));
        }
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

        // A payload long outside the safe range would not survive the Node port's JSON numbers, so both ports refuse it.
        if (value is long number && number is >= -MaxSafeInteger and <= MaxSafeInteger) return number;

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
        if (!@event.Payload.TryGetValue(field, out object? value) || value is not string text)
        {
            // A missing field is undefined in the Node port, not a string, so it is malformed.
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
