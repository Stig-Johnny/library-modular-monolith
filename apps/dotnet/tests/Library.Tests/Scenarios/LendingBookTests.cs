using Library.Commons;
using Library.Lending;
using Library.Lending.Book;
using Library.Lending.Patron;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static Library.Tests.Support.Payloads;
using static Library.Tests.Support.TestIds;
// Aliases, not `using Library.Catalogue;`: Catalogue's own Books and BooksAdapter would clash with the
// lending book's if Catalogue ever grants its internals to the tests (D38).
using BookId = Library.Catalogue.BookId;
using BookType = Library.Catalogue.BookType;

namespace Library.Tests.Scenarios;

// The lead's tests for P9-4 (D35), ported from apps/node/test/lending/book.test.ts with the same names,
// inputs and values. Node's book union is LendingBook in C# (AvailableBook, BookOnHold, CheckedOutBook):
// inside the Library.Lending namespaces the name Book already means the namespace Library.Lending.Book.
[TestClass]
public sealed class LendingBookTests
{
    private readonly List<LendingDatabase> _opened = new List<LendingDatabase>();

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (LendingDatabase opened in _opened) opened.Dispose();
    }

    [TestMethod(DisplayName = "S3: BookInstanceAddedToCatalogue stores an available copy at the event branch")]
    public void S3BookInstanceAddedToCatalogueStoresAnAvailableCopyAtTheEventBranch()
    {
        (LendingDatabase opened, Bus bus, _) = CreateApp();
        AddBook(bus, "book-1", "Restricted", "branch-2");

        LendingBook? book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        Assert.AreEqual("Available", book.State);
        Assert.AreEqual("Restricted", book.BookType.Value);
        Assert.AreEqual("branch-2", book.LibraryBranchId.Value);
        Assert.AreEqual(0, book.Version);
        Assert.AreEqual(
            new BookForHold(BookIdOf("book-1"), BookType.Restricted, BranchOf("branch-2")),
            new BookQueriesAdapter(opened.Book).FindAvailableBook(BookIdOf("book-1")));
    }

    [TestMethod(DisplayName = "S16: BookPlacedOnHold puts an available copy on hold until the event till")]
    public void S16BookPlacedOnHoldPutsAnAvailableCopyOnHoldUntilTheEventTill()
    {
        (LendingDatabase opened, Bus bus, _) = CreateApp();
        AddBook(bus);
        PlaceHold(bus, "patron-A", 5000);

        LendingBook? book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        BookOnHold? onHold = book as BookOnHold;
        Assert.IsNotNull(onHold);
        Assert.AreEqual(1, onHold.Version);
        Assert.AreEqual("patron-A", onHold.ByPatron.Value);
        Assert.AreEqual(5000, onHold.Till);
        Assert.AreEqual(
            new BookForHold(BookIdOf("book-1"), BookType.Circulating, BranchOf("branch-1")),
            new BookQueriesAdapter(opened.Book).FindBookOnHold(BookIdOf("book-1"), PatronIdOf("patron-A")));
    }

    [TestMethod(DisplayName = "S17/F2: BookHoldCanceled releases the book only when the holder cancels")]
    public void S17F2BookHoldCanceledReleasesTheBookOnlyWhenTheHolderCancels()
    {
        (LendingDatabase opened, Bus bus, _) = CreateApp();
        AddBook(bus);
        PlaceHold(bus, "patron-A");

        DeliverBook(bus, "BookHoldCanceled", BookAndPatron("book-1", "patron-B"), "cancel-B");
        LendingBook? book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        BookOnHold? onHold = book as BookOnHold;
        Assert.IsNotNull(onHold);
        Assert.AreEqual(1, onHold.Version);
        Assert.AreEqual("patron-A", onHold.ByPatron.Value);

        DeliverBook(bus, "BookHoldCanceled", BookAndPatron("book-1", "patron-A"), "cancel-A");
        book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        Assert.AreEqual("Available", book.State);
        Assert.AreEqual(2, book.Version);
    }

    [TestMethod(DisplayName = "S17/F2: BookHoldExpired releases the book only when the holder expires")]
    public void S17F2BookHoldExpiredReleasesTheBookOnlyWhenTheHolderExpires()
    {
        (LendingDatabase opened, Bus bus, _) = CreateApp();
        AddBook(bus);
        PlaceHold(bus, "patron-A");

        DeliverBook(bus, "BookHoldExpired", BookAndPatron("book-1", "patron-B"), "expire-B");
        LendingBook? book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        BookOnHold? onHold = book as BookOnHold;
        Assert.IsNotNull(onHold);
        Assert.AreEqual(1, onHold.Version);
        Assert.AreEqual("patron-A", onHold.ByPatron.Value);

        DeliverBook(bus, "BookHoldExpired", BookAndPatron("book-1", "patron-A"), "expire-A");
        book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        Assert.AreEqual("Available", book.State);
        Assert.AreEqual(2, book.Version);
    }

    [TestMethod(DisplayName = "S17/F2: BookCheckedOut and BookReturned follow only the holding patron")]
    public void S17F2BookCheckedOutAndBookReturnedFollowOnlyTheHoldingPatron()
    {
        (LendingDatabase opened, Bus bus, _) = CreateApp();
        AddBook(bus);
        PlaceHold(bus, "patron-A");

        DeliverBook(bus, "BookCheckedOut", BookAndPatron("book-1", "patron-B"), "checkout-B");
        LendingBook? book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        BookOnHold? onHold = book as BookOnHold;
        Assert.IsNotNull(onHold);
        Assert.AreEqual(1, onHold.Version);
        Assert.AreEqual("patron-A", onHold.ByPatron.Value);

        DeliverBook(bus, "BookReturned", BookAndPatron("book-1", "patron-A"), "return-OnHold");
        book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        Assert.AreEqual("OnHold", book.State);
        Assert.AreEqual(1, book.Version);

        DeliverBook(bus, "BookCheckedOut", BookAndPatron("book-1", "patron-A"), "checkout-A");
        book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        CheckedOutBook? checkedOut = book as CheckedOutBook;
        Assert.IsNotNull(checkedOut);
        Assert.AreEqual(2, checkedOut.Version);
        Assert.AreEqual("patron-A", checkedOut.ByPatron.Value);

        DeliverBook(bus, "BookReturned", BookAndPatron("book-1", "patron-B"), "return-B");
        book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        CheckedOutBook? stillCheckedOut = book as CheckedOutBook;
        Assert.IsNotNull(stillCheckedOut);
        Assert.AreEqual(2, stillCheckedOut.Version);
        Assert.AreEqual("patron-A", stillCheckedOut.ByPatron.Value);

        DeliverBook(bus, "BookReturned", BookAndPatron("book-1", "patron-A"), "return-A");
        book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        Assert.AreEqual("Available", book.State);
        Assert.AreEqual(3, book.Version);
    }

    [TestMethod(DisplayName = "S18: a redelivered BookPlacedOnHold publishes BookDuplicateHoldFound exactly once")]
    public void S18ARedeliveredBookPlacedOnHoldPublishesBookDuplicateHoldFoundExactlyOnce()
    {
        // Node replaces outbox.markSent on the opened ports after createApp; C# cannot replace a method,
        // so the bus gets ports whose outbox crashes on the first markSent, over the same stored outbox.
        LendingDatabase opened = Open();
        ModulePorts crashing = new ModulePortSet(
            opened.Ports.Manifest,
            new CrashOnceOnMarkSent(opened.Ports.Outbox),
            opened.Ports.Receipts,
            opened.Ports.Transaction);
        (Bus bus, FakeClock clock) = Wire(opened, crashing);
        AddBook(bus);
        PlaceHold(bus, "patron-A");

        Publisher publisher = bus.PublisherFor("lending", "patron");
        opened.Ports.Transaction.Run(() =>
        {
            publisher(Events.NewEvent(
                "BookPlacedOnHold",
                "book-1",
                new Dictionary<string, object?>(StringComparer.Ordinal)
                {
                    ["bookId"] = "book-1",
                    ["patronId"] = "patron-B",
                    ["till"] = 9000L,
                    ["libraryBranchId"] = "branch-1",
                },
                "hold-B",
                clock.Now(),
                "correlation-hold-B",
                null));
        });

        OutboxStore outbox = opened.Ports.Outbox;
        Dispatcher dispatcher = Dispatchers.CreateDispatcher(new DispatcherOptions(bus, clock, 5));
        InvalidOperationException crash = Assert.ThrowsExactly<InvalidOperationException>(
            () => dispatcher.DispatchOnce());
        StringAssert.Contains(crash.Message, "crash before markSent");

        List<OutboxRow> published = RowsOfType(outbox.Due(0), "BookDuplicateHoldFound");
        Assert.AreEqual(1, published.Count);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["bookId"] = "book-1",
                ["firstPatronId"] = "patron-A",
                ["secondPatronId"] = "patron-B",
                ["libraryBranchId"] = "branch-1",
            },
            published[0].Event.Payload);

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        List<OutboxRow> newDuplicates = RowsOfType(outbox.Due(0), "BookDuplicateHoldFound");
        Assert.AreEqual(0, newDuplicates.Count);
    }

    [TestMethod(DisplayName = "S18: a repeat hold by the same patron publishes nothing")]
    public void S18ARepeatHoldByTheSamePatronPublishesNothing()
    {
        (LendingDatabase opened, Bus bus, _) = CreateApp();
        AddBook(bus);
        PlaceHold(bus, "patron-A");
        PlaceHold(bus, "patron-A");

        LendingBook? book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        Assert.AreEqual("OnHold", book.State);
        Assert.AreEqual(1, book.Version);
        Assert.AreEqual(0, opened.Ports.Outbox.Due(0).Count);
    }

    [TestMethod(DisplayName = "S20/F10: saving from a stale version throws AggregateRootIsStale and keeps the stored version")]
    public void S20F10SavingFromAStaleVersionThrowsAggregateRootIsStaleAndKeepsTheStoredVersion()
    {
        (LendingDatabase opened, Bus bus, _) = CreateApp();
        AddBook(bus);
        Books books = new BooksAdapter(opened.Book);
        LendingBook? first = books.Find(BookIdOf("book-1"));
        Assert.IsNotNull(first);

        LendingBook current = LendingBook.PlaceOnHold(first, PatronIdOf("patron-A"), null);
        books.Save(current, first.Version);
        LendingBook? saved = books.Find(BookIdOf("book-1"));
        Assert.IsNotNull(saved);
        Assert.AreEqual(1, saved.Version);

        LendingBook stale = LendingBook.PlaceOnHold(first, PatronIdOf("patron-B"), null);
        Assert.ThrowsExactly<AggregateRootIsStale>(() => books.Save(stale, first.Version));

        LendingBook? stored = books.Find(BookIdOf("book-1"));
        Assert.IsNotNull(stored);
        Assert.AreEqual(1, stored.Version);
        BookOnHold? onHold = stored as BookOnHold;
        Assert.IsNotNull(onHold);
        Assert.AreEqual("patron-A", onHold.ByPatron.Value);
    }

    [TestMethod(DisplayName = "Q5: events about an unknown book id are ignored")]
    public void Q5EventsAboutAnUnknownBookIdAreIgnored()
    {
        (LendingDatabase opened, Bus bus, _) = CreateApp();
        DeliverBook(
            bus,
            "BookPlacedOnHold",
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["bookId"] = "missing",
                ["patronId"] = "patron-A",
                ["till"] = null,
                ["libraryBranchId"] = "branch-1",
            },
            "unknown-hold");
        DeliverBook(bus, "BookHoldCanceled", BookAndPatron("missing", "patron-A"), "unknown-cancel");
        DeliverBook(bus, "BookHoldExpired", BookAndPatron("missing", "patron-A"), "unknown-expire");
        DeliverBook(bus, "BookCheckedOut", BookAndPatron("missing", "patron-A"), "unknown-checkout");
        DeliverBook(bus, "BookReturned", BookAndPatron("missing", "patron-A"), "unknown-return");

        Assert.IsNull(new BooksAdapter(opened.Book).Find(BookIdOf("missing")));
        Assert.AreEqual(0, opened.Ports.Outbox.Due(0).Count);
    }

    [TestMethod(DisplayName = "Q3: a BookPlacedOnHold without a till is malformed, not an open-ended hold")]
    public void Q3ABookPlacedOnHoldWithoutATillIsMalformedNotAnOpenEndedHold()
    {
        (LendingDatabase opened, Bus bus, _) = CreateApp();
        AddBook(bus);

        MalformedEvent error = Assert.ThrowsExactly<MalformedEvent>(() => DeliverBook(
            bus,
            "BookPlacedOnHold",
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["bookId"] = "book-1",
                ["patronId"] = "patron-A",
                ["libraryBranchId"] = "branch-1",
            },
            "malformed-hold"));
        Assert.AreEqual("BookPlacedOnHold", error.EventType);
        Assert.AreEqual("malformed-hold", error.EventId);
        Assert.AreEqual("till", error.Field);
        StringAssert.Contains(error.Message, "till");

        LendingBook? book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        Assert.AreEqual("Available", book.State);
    }

    [TestMethod(DisplayName = "Q7: libraryBranchIdOf and bookIdOf trim and reject whitespace-only input")]
    public void Q7LibraryBranchIdOfAndBookIdOfTrimAndRejectWhitespaceOnlyInput()
    {
        Result<LibraryBranchId, ValidationError> branch = LibraryBranchId.Of(" branch-1 ");
        Assert.IsTrue(branch.IsOk);
        Assert.AreEqual("branch-1", branch.Value.Value);
        Assert.IsFalse(LibraryBranchId.Of("   ").IsOk);

        Result<BookId, ValidationError> book = BookId.Of(" book-1 ");
        Assert.IsTrue(book.IsOk);
        Assert.AreEqual("book-1", book.Value.Value);
        Assert.IsFalse(BookId.Of("   ").IsOk);
    }

    private (LendingDatabase Opened, Bus Bus, FakeClock Clock) CreateApp()
    {
        LendingDatabase opened = Open();
        (Bus bus, FakeClock clock) = Wire(opened, opened.Ports);
        return (opened, bus, clock);
    }

    // createApp's wiring, with the ports the bus sees given separately (the same as the database's, except
    // in S18).
    private static (Bus Bus, FakeClock Clock) Wire(LendingDatabase opened, ModulePorts busPorts)
    {
        FakeClock clock = new FakeClock(1000);
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = busPorts }));
        LendingModule.CreateLending(new LendingDependencies(opened, bus, clock, new CountingIds()));
        bus.Seal();
        return (bus, clock);
    }

    private LendingDatabase Open()
    {
        LendingDatabase opened = LendingDatabase.OpenLending(":memory:");
        _opened.Add(opened);
        return opened;
    }

    private static void DeliverBook(Bus bus, string type, Dictionary<string, object?> payload, string eventId)
    {
        RegisteredHandler? handler = null;
        foreach (RegisteredHandler candidate in bus.HandlersFor(type))
        {
            if (handler is null && candidate.Module == "lending" && candidate.Component == "book") handler = candidate;
        }

        Assert.IsNotNull(handler);
        string aggregateId = payload.TryGetValue("bookId", out object? id) && id is string text ? text : "";
        handler.Handler(Events.NewEvent(
            type,
            aggregateId,
            payload,
            eventId,
            1000,
            "correlation-" + eventId,
            null));
    }

    private static void AddBook(
        Bus bus,
        string id = "book-1",
        string bookType = "Circulating",
        string libraryBranchId = "branch-1")
    {
        DeliverBook(
            bus,
            "BookInstanceAddedToCatalogue",
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["bookId"] = id,
                ["bookType"] = bookType,
                ["libraryBranchId"] = libraryBranchId,
            },
            "added-" + id);
    }

    private static void PlaceHold(Bus bus, string patronId, long? till = 5000, string id = "book-1")
    {
        DeliverBook(
            bus,
            "BookPlacedOnHold",
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["bookId"] = id,
                ["patronId"] = patronId,
                ["till"] = till,
                ["libraryBranchId"] = "branch-1",
            },
            "hold-" + patronId + "-" + id);
    }

    // The { bookId, patronId } payload the Node test writes inline for cancel, expiry, checkout and return.
    private static Dictionary<string, object?> BookAndPatron(string bookId, string patronId)
    {
        return new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["bookId"] = bookId,
            ["patronId"] = patronId,
        };
    }

    private static List<OutboxRow> RowsOfType(IReadOnlyList<OutboxRow> rows, string type)
    {
        List<OutboxRow> matching = new List<OutboxRow>();
        foreach (OutboxRow row in rows)
        {
            if (row.Event.Type == type) matching.Add(row);
        }

        return matching;
    }

    private sealed class CrashOnceOnMarkSent : OutboxStore
    {
        private readonly OutboxStore _inner;
        private bool _crashed;

        public CrashOnceOnMarkSent(OutboxStore inner) => _inner = inner;

        public OutboxRow Append(OutboxEntry row) => _inner.Append(row);

        public IReadOnlyList<OutboxRow> Due(long now) => _inner.Due(now);

        public void MarkSent(string eventId)
        {
            if (!_crashed)
            {
                _crashed = true;
                throw new InvalidOperationException("crash before markSent");
            }

            _inner.MarkSent(eventId);
        }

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
