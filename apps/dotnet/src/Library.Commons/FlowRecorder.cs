using System.Text.Json;

namespace Library.Commons;

// flow-recorder.ts: one message of a recorded flow (G5), a log line without flow and seq, which
// the writer in Library/Main.cs adds. A component, or "actor" for a call from outside the app.
public sealed record FlowMessage(
    string Sender,
    string Receiver,
    string Kind,
    string Name,
    string? Publication);

public interface FlowRecorder
{
    void Record(FlowMessage message);
}

public static class FlowRecorders
{
    // The default everywhere: an app that is not recording a flow records nothing (G5).
    public static FlowRecorder None { get; } = new NoFlowRecorder();

    private sealed class NoFlowRecorder : FlowRecorder
    {
        public void Record(FlowMessage message)
        {
        }
    }
}

// G5's log line, without the newline. Main.cs may name File, Directory and Path only (D50), so
// Commons formats the line and Main.cs writes it; this keeps the one JSON writer in OutboxJson (D36).
public static class FlowRecords
{
    public static string JsonLine(string flow, long seq, FlowMessage message)
    {
        return OutboxJson.Write(writer =>
        {
            writer.WriteStartObject();
            writer.WriteString("flow", flow);
            writer.WriteNumber("seq", seq);
            writer.WriteString("sender", message.Sender);
            writer.WriteString("receiver", message.Receiver);
            writer.WriteString("kind", message.Kind);
            writer.WriteString("name", message.Name);
            if (message.Publication is null) writer.WriteNull("publication");
            else writer.WriteString("publication", message.Publication);
            writer.WriteEndObject();
        });
    }
}
