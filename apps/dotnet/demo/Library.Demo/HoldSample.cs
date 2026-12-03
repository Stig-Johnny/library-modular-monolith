using System.Buffers;
using System.Text.Json;
using Library.Catalogue;
using Library.Commons;
using Library.Lending.Patron;
using Library.Lending.PatronProfile;

namespace Library.Demo;

internal sealed record DemoResult(int Status, byte[] Body);

// The HTTP host serializes commands. Only the current selection and recordings live here.
internal sealed class HoldSample : IDisposable, Clock, IdGenerator, FlowRecorder
{
    private readonly LibraryApp _library;
    private readonly Action<string> _publish;
    // The catalogue facade exposes commands only. Keep the titles it accepted for display and duplicate checks.
    private readonly Dictionary<string, string> _titles = new(StringComparer.Ordinal);
    private BookInstance _copy;
    private PatronId _patron;
    private List<string>? _recording;
    private string? _flow;
    private Receipt? _receipt;
    private Receipt? _copyReceipt;
    private sealed record Receipt(int Status, List<string> Messages);

    public HoldSample(Action<string> publish)
    {
        _publish = publish;
        _library = LibraryMain.CreateLibrary(new LibraryDependencies(":memory:", ":memory:", this, this, LiveRecorder: this));
        try
        {
            const string isbn = "0321125215";
            Book book = _library.Catalogue.AddBook(new AddBookInput(isbn, "Domain-Driven Design", "Eric Evans")).Value;
            _titles.Add(isbn, book.Title);
            _copy = _library.Catalogue.AddBookInstance(new AddBookInstanceInput(isbn, "Circulating", "central")).Value;
            _library.Drain();
            _patron = _library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;
            _library.Drain();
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
        if (_recording is null || _flow is null) return;
        string line = FlowRecords.JsonLine(_flow, _recording.Count + 1, message);
        _recording.Add(line);
        _publish(line);
    }

    private T Record<T>(string flow, Func<T> command, out List<string> messages)
    {
        messages = new List<string>();
        _recording = messages;
        _flow = flow;
        try
        {
            T result = command();
            _library.Drain();
            return result;
        }
        finally
        {
            _recording = null;
            _flow = null;
        }
    }

    public HoldHttpResult PlaceHold(string? path, string body)
    {
        if (path != "/profiles/" + _patron.Value + "/holds") return new HoldHttpResult(404, "Unknown sample");
        HoldHttpResult reply = Record("place-on-hold", () => _library.Lending.PlaceHttpHold(_patron.Value, body), out var messages);
        _receipt = new Receipt(reply.Status, messages);
        return reply;
    }

    public DemoResult Command(string route, string body)
    {
        string[] fields = route switch
        {
            "/demo/books" => new string[] { "isbn", "title", "author" },
            "/demo/copies" => new string[] { "isbn", "libraryBranchId" },
            "/demo/patrons" => new string[] { "patronType" },
            _ => Array.Empty<string>(),
        };
        if (fields.Length == 0) return Failure(404, "Unknown sample");
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        try
        {
            using JsonDocument document = JsonDocument.Parse(body);
            if (document.RootElement.ValueKind != JsonValueKind.Object) return Failure(400, "body must be a JSON object");
            foreach (JsonProperty field in document.RootElement.EnumerateObject())
            {
                if (!fields.Contains(field.Name)) return Failure(400, "unknown field: " + field.Name);
                if (field.Value.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(field.Value.GetString()))
                    return Failure(400, field.Name + " must be a nonempty string");
                if (!values.TryAdd(field.Name, field.Value.GetString()!)) return Failure(400, "duplicate field: " + field.Name);
            }
            foreach (string field in fields)
                if (!values.ContainsKey(field)) return Failure(400, field + " must be a nonempty string");
        }
        catch (JsonException) { return Failure(400, "body must be a JSON object"); }
        catch (InvalidOperationException) { return Failure(400, "body must be a JSON object"); }

        if (route == "/demo/books")
        {
            string isbn = values["isbn"];
            if (_titles.ContainsKey(isbn)) return Failure(409, "ISBN already exists");
            var result = Record("add-book", () => _library.Catalogue.AddBook(new AddBookInput(isbn, values["title"], values["author"])), out _);
            if (!result.IsOk) return Failure(400, result.Error.Message);
            Book book = result.Value;
            _titles.Add(book.Isbn.Value, book.Title);
            return Created(writer =>
            {
                writer.WriteString("isbn", book.Isbn.Value);
                writer.WriteString("title", book.Title);
            });
        }
        if (route == "/demo/copies")
        {
            var input = new AddBookInstanceInput(values["isbn"], "Circulating", values["libraryBranchId"]);
            var result = Record("add-book-instance", () => _library.Catalogue.AddBookInstance(input), out var messages);
            if (!result.IsOk) return result.Error is UnknownIsbn ? Failure(404, "Unknown ISBN")
                : Failure(400, ((RejectedInput)result.Error).Error.Message);
            _copy = result.Value;
            _copyReceipt = new Receipt(201, messages);
            return Created(writer =>
            {
                writer.WriteString("bookId", _copy.Id.Value);
                writer.WriteString("libraryBranchId", _copy.LibraryBranchId.Value);
            });
        }
        var patronType = PatronType.Of(values["patronType"]);
        if (!patronType.IsOk) return Failure(400, patronType.Error.Message);
        _patron = Record("create-patron", () => _library.Lending.CreatePatron(new CreatePatronInput(patronType.Value)), out _).PatronId;
        return Created(writer => writer.WriteString("patronId", _patron.Value));
    }

    public byte[] Sheet() => Json(writer =>
    {
        writer.WriteStartArray("rows");
        foreach (var row in _library.Lending.SheetHolds())
        {
            writer.WriteStartObject();
            writer.WriteString("bookId", row.BookId.Value);
            writer.WriteString("patronId", row.PatronId.Value);
            writer.WriteString("libraryBranchId", row.LibraryBranchId.Value);
            writer.WriteString("status", row.Status.Value);
            writer.WriteEndObject();
        }
        writer.WriteEndArray();
    });

    public byte[] Snapshot() => Json(writer =>
    {
        writer.WriteString("backend", "C# / .NET");
        writer.WriteString("patronId", _patron.Value);
        writer.WriteString("bookId", _copy.Id.Value);
        writer.WriteString("libraryBranchId", _copy.LibraryBranchId.Value);
        writer.WriteString("title", _titles[_copy.Isbn.Value]);
        WriteReceipt(writer, "receipt", _receipt);
        WriteReceipt(writer, "copyReceipt", _copyReceipt);
        writer.WriteStartObject("state");
        writer.WriteNumber("patronHolds", _library.Lending.PatronHolds(_patron).Count);
        writer.WriteBoolean("available", _library.Lending.FindAvailableBook(_copy.Id) is not null);
        writer.WriteBoolean("heldByPatron", _library.Lending.FindBookOnHold(_copy.Id, _patron) is not null);
        var hold = _library.Lending.SheetHolds().SingleOrDefault(row => row.BookId == _copy.Id && row.PatronId == _patron);
        writer.WriteString("sheet", hold?.Status.Value);
        writer.WriteEndObject();
    });

    private static void WriteReceipt(Utf8JsonWriter writer, string name, Receipt? receipt)
    {
        if (receipt is null) { writer.WriteNull(name); return; }
        writer.WriteStartObject(name);
        writer.WriteNumber("status", receipt.Status);
        writer.WriteStartArray("messages");
        foreach (string message in receipt.Messages) writer.WriteRawValue(message);
        writer.WriteEndArray();
        writer.WriteEndObject();
    }

    private static DemoResult Created(Action<Utf8JsonWriter> fields) => new(201, Json(fields));
    private static DemoResult Failure(int status, string reason) => new(status, Error(reason));
    internal static byte[] Error(string reason) => Json(writer => writer.WriteString("reason", reason));

    private static byte[] Json(Action<Utf8JsonWriter> fields)
    {
        ArrayBufferWriter<byte> buffer = new ArrayBufferWriter<byte>();
        using (Utf8JsonWriter writer = new Utf8JsonWriter(buffer))
        {
            writer.WriteStartObject();
            fields(writer);
            writer.WriteEndObject();
        }
        return buffer.WrittenSpan.ToArray();
    }

    public void Dispose() => _library.Dispose();
}
