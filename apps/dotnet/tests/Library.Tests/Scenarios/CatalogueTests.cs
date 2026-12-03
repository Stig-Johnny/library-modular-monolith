using Library.Catalogue;
using Library.Commons;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Scenarios;

// The lead's tests for P9-3 (D35), ported from apps/node/test/catalogue/catalogue.test.ts with the same
// names and values. Node's facade type `Catalogue` is `CatalogueFacade` in C#: inside the `Library`
// namespaces, the name Catalogue already means the namespace Library.Catalogue.
[TestClass]
public sealed class CatalogueTests
{
    private readonly List<CatalogueDatabase> _opened = new List<CatalogueDatabase>();

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (CatalogueDatabase opened in _opened) opened.Dispose();
    }

    [TestMethod(DisplayName = "S1: adding a book persists it")]
    public void S1AddingABookPersistsIt()
    {
        (CatalogueFacade app, CatalogueDatabase opened) = CreateApp();
        Result<Book, ValidationError> result = app.AddBook(
            new AddBookInput("123456789X", "  Domain-Driven Design  ", " Eric Evans "));
        Assert.IsTrue(result.IsOk);

        IReadOnlyList<IReadOnlyDictionary<string, object?>> rows =
            opened.Capability.Sql($"SELECT isbn, title, author FROM catalogue_book").Rows;
        Assert.AreEqual(1, rows.Count);
        Assert.AreEqual("123456789X", rows[0]["isbn"]);
        Assert.AreEqual("Domain-Driven Design", rows[0]["title"]);
        Assert.AreEqual("Eric Evans", rows[0]["author"]);
    }

    [TestMethod(DisplayName = "S1: an invalid ISBN is rejected")]
    public void S1AnInvalidIsbnIsRejected()
    {
        (CatalogueFacade app, CatalogueDatabase opened) = CreateApp();
        foreach (string isbn in new string[] { "123", "12345678X9", "123456789Y", "123456789|" })
        {
            Result<Book, ValidationError> result = app.AddBook(new AddBookInput(isbn, "Dune", "Frank Herbert"));
            Assert.IsFalse(result.IsOk, isbn);
            Assert.AreEqual("isbn", result.Error.Field, isbn);
            Assert.AreEqual(0, opened.Capability.Sql($"SELECT id FROM catalogue_book").Rows.Count);
        }
    }

    [TestMethod(DisplayName = "S1: a blank title or author is rejected")]
    public void S1ABlankTitleOrAuthorIsRejected()
    {
        (CatalogueFacade app, CatalogueDatabase opened) = CreateApp();
        Result<Book, ValidationError> blankTitle = app.AddBook(new AddBookInput("123456789X", "   ", "Frank Herbert"));
        Assert.IsFalse(blankTitle.IsOk);
        Assert.AreEqual("title", blankTitle.Error.Field);

        Result<Book, ValidationError> blankAuthor = app.AddBook(new AddBookInput("123456789X", "Dune", "\t"));
        Assert.IsFalse(blankAuthor.IsOk);
        Assert.AreEqual("author", blankAuthor.Error.Field);
        Assert.AreEqual(0, opened.Capability.Sql($"SELECT id FROM catalogue_book").Rows.Count);
    }

    [TestMethod(DisplayName = "S2: adding an instance stores it with its type and branch")]
    public void S2AddingAnInstanceStoresItWithItsTypeAndBranch()
    {
        (CatalogueFacade app, CatalogueDatabase opened) = CreateApp();
        AddSampleBook(app);
        Result<BookInstance, AddBookInstanceRejection> result = app.AddBookInstance(
            new AddBookInstanceInput("123456789X", "Circulating", "branch-1"));
        Assert.IsTrue(result.IsOk);

        IReadOnlyList<IReadOnlyDictionary<string, object?>> rows = opened.Capability.Sql(
            $"SELECT id, isbn, book_type, library_branch_id FROM catalogue_book_instance").Rows;
        Assert.AreEqual(1, rows.Count);
        Assert.AreEqual("123456789X", rows[0]["isbn"]);
        Assert.AreEqual("Circulating", rows[0]["book_type"]);
        Assert.AreEqual("branch-1", rows[0]["library_branch_id"]);
        Assert.AreEqual(result.Value.Id.Value, rows[0]["id"]);
    }

    [TestMethod(DisplayName = "S2: an unknown copy type is rejected without adding an instance")]
    public void S2UnknownCopyTypeIsRejectedWithoutAddingAnInstance()
    {
        (CatalogueFacade app, CatalogueDatabase opened) = CreateApp();
        AddSampleBook(app);
        Result<BookInstance, AddBookInstanceRejection> result = app.AddBookInstance(
            new AddBookInstanceInput("123456789X", "Rare", "branch-1"));
        Assert.IsFalse(result.IsOk);
        Assert.IsInstanceOfType<RejectedInput>(result.Error);
        Assert.AreEqual("bookType", ((RejectedInput)result.Error).Error.Field);
        Assert.AreEqual(0, opened.Capability.Sql($"SELECT id FROM catalogue_book_instance").Rows.Count);
        Assert.AreEqual(0, opened.Ports.Outbox.Due(0).Count);
    }

    [TestMethod(DisplayName = "S2: an instance for an unknown ISBN is rejected")]
    public void S2AnInstanceForAnUnknownIsbnIsRejected()
    {
        (CatalogueFacade app, CatalogueDatabase opened) = CreateApp();
        Result<BookInstance, AddBookInstanceRejection> result = app.AddBookInstance(
            new AddBookInstanceInput("0000000000", "Circulating", "branch-1"));

        Assert.IsFalse(result.IsOk);
        Assert.AreEqual(new UnknownIsbn("0000000000"), result.Error);
        Assert.AreEqual(0, opened.Ports.Outbox.Due(0).Count);
    }

    [TestMethod(DisplayName = "Event delivery: adding an instance appends exactly one outbox row with its event")]
    public void EventDeliveryAddingAnInstanceAppendsExactlyOneOutboxRowWithItsEvent()
    {
        (CatalogueFacade app, CatalogueDatabase opened) = CreateApp();
        AddSampleBook(app);
        Result<BookInstance, AddBookInstanceRejection> result = app.AddBookInstance(
            new AddBookInstanceInput("123456789X", "Restricted", "branch-2"));
        Assert.IsTrue(result.IsOk);

        IReadOnlyList<OutboxRow> rows = opened.Ports.Outbox.Due(0);
        Assert.AreEqual(1, rows.Count);
        OutboxRow stored = rows[0];
        Assert.AreEqual("catalogue", stored.Publisher.Module);
        Assert.AreEqual("catalogue", stored.Publisher.Component);
        string bookId = result.Value.Id.Value;
        Assert.AreEqual("BookInstanceAddedToCatalogue", stored.Event.Type);
        Assert.AreEqual(bookId, stored.Event.AggregateId);
        Assert.AreEqual(4, stored.Event.Payload.Count);
        Assert.AreEqual(bookId, stored.Event.Payload["bookId"]);
        Assert.AreEqual("123456789X", stored.Event.Payload["isbn"]);
        Assert.AreEqual("Restricted", stored.Event.Payload["bookType"]);
        Assert.AreEqual("branch-2", stored.Event.Payload["libraryBranchId"]);
    }

    [TestMethod(DisplayName = "Event delivery: a failed outbox append rolls the stored instance back")]
    public void EventDeliveryAFailedOutboxAppendRollsTheStoredInstanceBack()
    {
        // Node replaces outbox.append on the opened ports; C# builds the bus over ports whose outbox
        // refuses every append, while the catalogue keeps its own database and transaction.
        CatalogueDatabase opened = Open();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["catalogue"] = new FailingAppendPorts(opened.Ports),
            }));
        bus.Seal();
        CatalogueFacade app = CatalogueModule.CreateCatalogue(
            new CatalogueDependencies(opened, bus, new FakeClock(1000), new CountingIds()));
        AddSampleBook(app);

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => app.AddBookInstance(new AddBookInstanceInput("123456789X", "Circulating", "branch-1")));
        StringAssert.Contains(error.Message, "outbox append failed");

        Assert.AreEqual(0, opened.Capability.Sql($"SELECT id FROM catalogue_book_instance").Rows.Count);
    }

    [TestMethod(DisplayName = "Event delivery: the bus refuses an event the manifest does not list")]
    public void EventDeliveryTheBusRefusesAnEventTheManifestDoesNotList()
    {
        CatalogueDatabase opened = Open();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["catalogue"] = opened.Ports }));
        bus.Seal();
        Publisher publish = bus.PublisherFor("catalogue", "catalogue");

        Assert.ThrowsExactly<PublisherError>(() => publish(Events.NewEvent(
            "BookReturned",
            "book-1",
            new Dictionary<string, object?>(StringComparer.Ordinal),
            "event-1",
            0,
            "correlation-1",
            null)));
    }

    private (CatalogueFacade App, CatalogueDatabase Opened) CreateApp()
    {
        CatalogueDatabase opened = Open();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["catalogue"] = opened.Ports }));
        bus.Seal();
        CatalogueFacade app = CatalogueModule.CreateCatalogue(
            new CatalogueDependencies(opened, bus, new FakeClock(1000), new CountingIds()));
        return (app, opened);
    }

    private CatalogueDatabase Open()
    {
        CatalogueDatabase opened = CatalogueDatabase.OpenCatalogue(":memory:");
        _opened.Add(opened);
        return opened;
    }

    private static void AddSampleBook(CatalogueFacade app)
    {
        Result<Book, ValidationError> result = app.AddBook(
            new AddBookInput("123456789X", "Domain-Driven Design", "Eric Evans"));
        Assert.IsTrue(result.IsOk, "the sample book must be added");
    }

    private sealed class FailingAppendPorts : ModulePorts
    {
        private readonly ModulePorts _inner;

        public FailingAppendPorts(ModulePorts inner)
        {
            _inner = inner;
            Outbox = new FailingAppendOutbox(inner.Outbox);
        }

        public Manifest Manifest => _inner.Manifest;

        public OutboxStore Outbox { get; }

        public ReceiptStore Receipts => _inner.Receipts;

        public Transaction Transaction => _inner.Transaction;
    }

    private sealed class FailingAppendOutbox : OutboxStore
    {
        private readonly OutboxStore _inner;

        public FailingAppendOutbox(OutboxStore inner) => _inner = inner;

        public OutboxRow Append(OutboxEntry row) => throw new InvalidOperationException("outbox append failed");

        public IReadOnlyList<OutboxRow> Due(long now) => _inner.Due(now);

        public void MarkSent(string eventId) => _inner.MarkSent(eventId);

        public void Failed(string eventId, string handlerId, Exception error, int attempt, long nextAttemptAt)
        {
            _inner.Failed(eventId, handlerId, error, attempt, nextAttemptAt);
        }

        public void DeadLetter(string eventId, string handlerId, Exception error, int attempt)
        {
            _inner.DeadLetter(eventId, handlerId, error, attempt);
        }
    }
}

// Node's sqlite-adapters.test.ts: the SQLite catalogue outbox passes the outbox contract.
[TestClass]
public sealed class CatalogueOutboxContractTests : OutboxContract
{
    private readonly List<CatalogueDatabase> _opened = new List<CatalogueDatabase>();

    protected override OutboxStore CreateOutbox()
    {
        CatalogueDatabase opened = CatalogueDatabase.OpenCatalogue(":memory:");
        _opened.Add(opened);
        return opened.Ports.Outbox;
    }

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (CatalogueDatabase opened in _opened) opened.Dispose();
    }
}
