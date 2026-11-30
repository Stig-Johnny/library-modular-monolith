using System.Buffers;
using System.Text;
using System.Text.Json;

namespace Library.Commons;

// The outbox's JSON columns: the event document and the three delivery maps, in the Node port's
// field names. Written with Utf8JsonWriter and read with JsonDocument, never the reflection
// serializer (D36). A stored document that is not in this shape fails loudly.
internal static class OutboxJson
{
    internal static string WriteEvent(DomainEvent @event)
    {
        return Write(writer =>
        {
            writer.WriteStartObject();
            writer.WriteString("eventId", @event.EventId);
            writer.WriteString("type", @event.Type);
            writer.WriteNumber("schemaVersion", @event.SchemaVersion);
            writer.WriteNumber("occurredAt", @event.OccurredAt);
            writer.WriteString("aggregateId", @event.AggregateId);
            if (@event.CausationId is null) writer.WriteNull("causationId");
            else writer.WriteString("causationId", @event.CausationId);
            writer.WriteString("correlationId", @event.CorrelationId);
            writer.WriteStartObject("payload");
            foreach (KeyValuePair<string, object?> field in @event.Payload)
            {
                switch (field.Value)
                {
                    case null:
                        writer.WriteNull(field.Key);
                        break;
                    case string text:
                        writer.WriteString(field.Key, text);
                        break;
                    case long number:
                        writer.WriteNumber(field.Key, number);
                        break;
                    default:
                        throw new ArgumentException(
                            $"{field.Key} must be a string, a long or null", nameof(@event));
                }
            }

            writer.WriteEndObject();
            writer.WriteEndObject();
        });
    }

    internal static DomainEvent ReadEvent(string json)
    {
        using JsonDocument document = JsonDocument.Parse(json);
        JsonElement root = RequireObject(document.RootElement, "event_json");
        Dictionary<string, object?> payload = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (JsonProperty field in RequireObject(Property(root, "payload"), "payload").EnumerateObject())
        {
            payload[field.Name] = field.Value.ValueKind switch
            {
                JsonValueKind.Null => null,
                JsonValueKind.String => field.Value.GetString(),
                JsonValueKind.Number => Integer(field.Value, field.Name),
                _ => throw new InvalidOperationException($"event_json: payload {field.Name} is not a value"),
            };
        }

        Events.CheckPayload(payload);
        JsonElement causation = Property(root, "causationId");
        return new DomainEvent(
            EventId: Text(Property(root, "eventId"), "eventId"),
            Type: Text(Property(root, "type"), "type"),
            SchemaVersion: checked((int)Integer(Property(root, "schemaVersion"), "schemaVersion")),
            OccurredAt: Integer(Property(root, "occurredAt"), "occurredAt"),
            AggregateId: Text(Property(root, "aggregateId"), "aggregateId"),
            CausationId: causation.ValueKind == JsonValueKind.Null ? null : Text(causation, "causationId"),
            CorrelationId: Text(Property(root, "correlationId"), "correlationId"),
            Payload: payload);
    }

    internal static string WriteIntegers(IReadOnlyDictionary<string, long> map)
    {
        return Write(writer =>
        {
            writer.WriteStartObject();
            foreach (KeyValuePair<string, long> entry in map) writer.WriteNumber(entry.Key, entry.Value);
            writer.WriteEndObject();
        });
    }

    internal static string WriteTexts(IReadOnlyDictionary<string, string> map)
    {
        return Write(writer =>
        {
            writer.WriteStartObject();
            foreach (KeyValuePair<string, string> entry in map) writer.WriteString(entry.Key, entry.Value);
            writer.WriteEndObject();
        });
    }

    internal static Dictionary<string, long> ReadIntegers(string json, string column)
    {
        using JsonDocument document = JsonDocument.Parse(json);
        Dictionary<string, long> map = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (JsonProperty entry in RequireObject(document.RootElement, column).EnumerateObject())
        {
            map[entry.Name] = Integer(entry.Value, $"{column} {entry.Name}");
        }

        return map;
    }

    internal static Dictionary<string, string> ReadTexts(string json, string column)
    {
        using JsonDocument document = JsonDocument.Parse(json);
        Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (JsonProperty entry in RequireObject(document.RootElement, column).EnumerateObject())
        {
            map[entry.Name] = Text(entry.Value, $"{column} {entry.Name}");
        }

        return map;
    }

    // J07-4: internal so FlowRecords (FlowRecorder.cs) formats the flow log line with this one writer.
    internal static string Write(Action<Utf8JsonWriter> write)
    {
        ArrayBufferWriter<byte> buffer = new ArrayBufferWriter<byte>();
        using (Utf8JsonWriter writer = new Utf8JsonWriter(buffer))
        {
            write(writer);
        }

        return Encoding.UTF8.GetString(buffer.WrittenSpan);
    }

    private static JsonElement RequireObject(JsonElement element, string name)
    {
        if (element.ValueKind != JsonValueKind.Object)
        {
            throw new InvalidOperationException($"column is not an object: {name}");
        }

        return element;
    }

    private static JsonElement Property(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out JsonElement value))
        {
            throw new InvalidOperationException($"event_json: missing {name}");
        }

        return value;
    }

    private static string Text(JsonElement element, string name)
    {
        if (element.ValueKind != JsonValueKind.String)
        {
            throw new InvalidOperationException($"{name} is not text");
        }

        return element.GetString()!; // a String element always has a string
    }

    private static long Integer(JsonElement element, string name)
    {
        if (element.ValueKind != JsonValueKind.Number || !element.TryGetInt64(out long number))
        {
            throw new InvalidOperationException($"{name} is not an integer");
        }

        return number;
    }
}
