using System.Buffers;
using System.Text.Json;
using Library.Catalogue;
using Library.Commons;
using Library.Lending.Patron;
using Library.Lending.PatronProfile;

namespace Library.Demo;

// One visitor's local sample. The server serializes commands and snapshots from this library.
internal sealed class HoldSample : IDisposable, Clock, IdGenerator, FlowRecorder
{
    private const string Branch = "central";
    private const string Flow = "place-on-hold";
    private readonly LibraryApp _library;
    private readonly BookId _book;
    private readonly PatronId _patron;
    private List<string>? _recording;
    private Receipt? _receipt;

    private sealed record Receipt(int Status, List<string> Messages);

    public HoldSample()
    {
        _library = LibraryMain.CreateLibrary(new LibraryDependencies(":memory:", ":memory:", this, this, LiveRecorder: this));
        try
        {
            const string isbn = "0321125215";
            _ = _library.Catalogue.AddBook(new AddBookInput(isbn, "Domain-Driven Design", "Eric Evans")).Value;
            _book = _library.Catalogue.AddBookInstance(new AddBookInstanceInput(isbn, "Circulating", Branch)).Value.Id;
            _library.Drain();
            _patron = _library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;
        }
        catch
        {
            _library.Dispose();
            throw;
        }
    }

    long Clock.Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    string IdGenerator.Next() => Guid.NewGuid().ToString("D");

    void FlowRecorder.Record(FlowMessage message)
    {
        if (_recording is not null)
        {
            _recording.Add(FlowRecords.JsonLine(Flow, _recording.Count + 1, message));
        }
    }

    public HoldHttpResult PlaceHold(string? path, string body)
    {
        if (path != "/profiles/" + _patron.Value + "/holds") return new HoldHttpResult(404, "Unknown sample");
        _receipt = null;
        _recording = new List<string>();
        try
        {
            HoldHttpResult reply = _library.Lending.PlaceHttpHold(_patron.Value, body);
            _library.Drain();
            _receipt = new Receipt(reply.Status, _recording);
            return reply;
        }
        finally
        {
            _recording = null;
        }
    }

    public byte[] Snapshot() => Json(writer =>
    {
        writer.WriteStartObject();
        writer.WriteString("backend", "C# / .NET");
        writer.WriteString("patronId", _patron.Value);
        writer.WriteString("bookId", _book.Value);
        writer.WriteString("libraryBranchId", Branch);
        if (_receipt is null) writer.WriteNull("receipt");
        else
        {
            writer.WriteStartObject("receipt");
            writer.WriteNumber("status", _receipt.Status);
            writer.WriteStartArray("messages");
            foreach (string message in _receipt.Messages) writer.WriteRawValue(message);
            writer.WriteEndArray();
            writer.WriteEndObject();
        }
        writer.WriteStartObject("state");
        writer.WriteNumber("patronHolds", _library.Lending.PatronHolds(_patron).Count);
        writer.WriteBoolean("available", _library.Lending.FindAvailableBook(_book) is not null);
        writer.WriteBoolean("heldByPatron", _library.Lending.FindBookOnHold(_book, _patron) is not null);
        var hold = _library.Lending.SheetHolds().SingleOrDefault(row => row.BookId == _book && row.PatronId == _patron);
        writer.WriteString("sheet", hold?.Status.Value);
        writer.WriteEndObject();
        writer.WriteEndObject();
    });

    internal static byte[] Error(string reason) => Json(writer =>
    {
        writer.WriteStartObject();
        writer.WriteString("reason", reason);
        writer.WriteEndObject();
    });

    private static byte[] Json(Action<Utf8JsonWriter> write)
    {
        ArrayBufferWriter<byte> buffer = new ArrayBufferWriter<byte>();
        using (Utf8JsonWriter writer = new Utf8JsonWriter(buffer)) write(writer);
        return buffer.WrittenSpan.ToArray();
    }

    public void Dispose() => _library.Dispose();
}
