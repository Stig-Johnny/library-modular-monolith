using System.Buffers;
using System.Text.Json;
using Library.Catalogue;
using Library.Commons;
using Library.Lending.Patron;

namespace Library.Demo;

// The runtime observation uses the real recorder and both stale-view decisions in a fresh sample.
internal sealed class DuplicateObservation : Clock, IdGenerator, FlowRecorder
{
    private readonly List<string> _messages = new List<string>();
    private bool _recording;

    long Clock.Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    string IdGenerator.Next() => Guid.NewGuid().ToString("D");
    void FlowRecorder.Record(FlowMessage message)
    {
        if (_recording) _messages.Add(FlowRecords.JsonLine("duplicate-hold", _messages.Count + 1, message));
    }

    internal byte[] Run()
    {
        using LibraryApp app = LibraryMain.CreateLibrary(new LibraryDependencies(":memory:", ":memory:", this, this, LiveRecorder: this));
        const string isbn = "0321125215";
        _ = app.Catalogue.AddBook(new AddBookInput(isbn, "Observation", "Library")).Value;
        BookId book = app.Catalogue.AddBookInstance(new AddBookInstanceInput(isbn, "Circulating", "west")).Value.Id;
        PatronId first = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;
        PatronId second = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;
        app.Drain();
        _recording = true;
        foreach (PatronId patron in new[] { first, second })
        {
            if (!app.Lending.PlaceOnHold(new PlaceOnHoldInput(patron, book, 3)).IsOk) throw new InvalidOperationException("Expected two stale-view holds");
        }
        app.Drain();
        var rows = app.Lending.SheetHolds().Where(row => row.BookId == book).ToArray();
        ArrayBufferWriter<byte> bytes = new ArrayBufferWriter<byte>();
        using (Utf8JsonWriter writer = new Utf8JsonWriter(bytes))
        {
            writer.WriteStartObject();
            writer.WriteNumber("status", 200);
            writer.WriteStartArray("messages");
            foreach (string message in _messages) writer.WriteRawValue(message);
            writer.WriteEndArray();
            writer.WriteStartObject("state");
            writer.WriteBoolean("heldByFirst", app.Lending.FindBookOnHold(book, first) is not null);
            writer.WriteBoolean("heldBySecond", app.Lending.FindBookOnHold(book, second) is not null);
            writer.WriteNumber("firstHolds", app.Lending.PatronHolds(first).Count);
            writer.WriteNumber("secondHolds", app.Lending.PatronHolds(second).Count);
            writer.WriteString("firstSheet", rows.SingleOrDefault(row => row.PatronId == first)?.Status.Value);
            writer.WriteString("secondSheet", rows.SingleOrDefault(row => row.PatronId == second)?.Status.Value);
            writer.WriteEndObject();
            writer.WriteEndObject();
        }
        return bytes.WrittenSpan.ToArray();
    }
}
