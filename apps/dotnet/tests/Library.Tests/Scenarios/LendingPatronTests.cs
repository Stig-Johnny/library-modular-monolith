using Library.Commons;
using Library.Lending;
using Library.Lending.Book;
using Library.Lending.Patron;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static Library.Tests.Support.Payloads;
using static Library.Tests.Support.TestIds;
using static Library.Tests.Support.TestTime;
// Aliases, not `using Library.Catalogue;`: Catalogue's own Books and BooksAdapter would clash with the
// lending book's if Catalogue ever grants its internals to the tests (D38).
using BookId = Library.Catalogue.BookId;
using BookType = Library.Catalogue.BookType;

namespace Library.Tests.Scenarios;

// The lead's tests for P9-4 (D35), ported from apps/node/test/lending/patron.test.ts with the same names,
// inputs and values. Node's Patron type is LendingPatron in C#, and Node's facade type Lending is
// LendingFacade: inside the Library namespaces, Patron and Lending already mean namespaces.
[TestClass]
public sealed class LendingPatronTests
{
    private readonly List<LendingDatabase> _opened = new List<LendingDatabase>();

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (LendingDatabase opened in _opened) opened.Dispose();
    }

    [TestMethod(DisplayName = "S4/F1: a regular patron cannot hold a restricted book")]
    public void S4F1ARegularPatronCannotHoldARestrictedBook()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        AddBook(opened, "book-1", BookType.Restricted);
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7));
        Assert.IsFalse(result.IsOk, "expected a rejection");
        Assert.AreEqual(new HoldRejection("Regular patrons cannot hold restricted books"), result.Error);

        List<DomainEvent> failed = EventsOfType(opened, "BookHoldFailed");
        Assert.AreEqual(1, failed.Count);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["bookId"] = "book-1",
                ["libraryBranchId"] = "branch-1",
                ["reason"] = "Regular patrons cannot hold restricted books",
            },
            failed[0].Payload);
        Assert.AreEqual(0, EventsOfType(opened, "BookPlacedOnHold").Count);
        LendingPatron? stored = new PatronsAdapter(opened.Patron).Find(patron.PatronId);
        Assert.IsNotNull(stored);
        Assert.AreEqual(0, stored.Holds.Count);
    }

    [TestMethod(DisplayName = "S5: a researcher can hold a circulating book")]
    public void S5AResearcherCanHoldACirculatingBook()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        AddBook(opened);
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Researcher));

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7));
        Assert.IsTrue(result.IsOk, "expected the hold to be placed");

        List<DomainEvent> placed = EventsOfType(opened, "BookPlacedOnHold");
        Assert.AreEqual(1, placed.Count);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["bookId"] = "book-1",
                ["libraryBranchId"] = "branch-1",
                ["till"] = 1000 + 7 * Day,
            },
            placed[0].Payload);
    }

    [TestMethod(DisplayName = "S6: a regular patron with five holds cannot hold another book")]
    public void S6ARegularPatronWithFiveHoldsCannotHoldAnotherBook()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        HoldBooks(
            lending,
            opened,
            patron.PatronId,
            new string[] { "book-1", "book-2", "book-3", "book-4", "book-5" });
        AddBook(opened, "book-6");

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-6"), 7));
        Assert.IsFalse(result.IsOk, "expected a rejection");
        Assert.AreEqual(new HoldRejection("patron cannot hold more books"), result.Error);
        Assert.AreEqual(5, EventsOfType(opened, "BookPlacedOnHold").Count);
        LendingPatron? stored = new PatronsAdapter(opened.Patron).Find(patron.PatronId);
        Assert.IsNotNull(stored);
        Assert.AreEqual(5, stored.Holds.Count);
    }

    [TestMethod(DisplayName = "S7: two overdue checkouts at the book branch block a hold")]
    public void S7TwoOverdueCheckoutsAtTheBookBranchBlockAHold()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        AddBook(opened);
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        AddOverdue(opened, patron.PatronId, 2);

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7));
        Assert.IsFalse(result.IsOk, "expected a rejection");
        Assert.AreEqual(new HoldRejection("cannot place on hold when there are overdue checkouts"), result.Error);

        List<DomainEvent> failed = EventsOfType(opened, "BookHoldFailed");
        Assert.AreEqual(1, failed.Count);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["bookId"] = "book-1",
                ["libraryBranchId"] = "branch-1",
                ["reason"] = "cannot place on hold when there are overdue checkouts",
            },
            failed[0].Payload);
    }

    [TestMethod(DisplayName = "S8: overdue checkouts at another branch do not block a hold")]
    public void S8OverdueCheckoutsAtAnotherBranchDoNotBlockAHold()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        AddBook(opened, "book-1", BookType.Circulating, "branch-1");
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        AddOverdue(opened, patron.PatronId, 2, "branch-2");

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7));
        Assert.IsTrue(result.IsOk, "expected the hold to be placed");
        Assert.AreEqual(1, EventsOfType(opened, "BookPlacedOnHold").Count);
    }

    [TestMethod(DisplayName = "S9: a regular patron cannot place an open ended hold")]
    public void S9ARegularPatronCannotPlaceAnOpenEndedHold()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        AddBook(opened);
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), null));
        Assert.IsFalse(result.IsOk, "expected a rejection");
        Assert.AreEqual(new HoldRejection("regular patron cannot place open ended holds"), result.Error);
    }

    [TestMethod(DisplayName = "S10: a researcher can place an open ended hold")]
    public void S10AResearcherCanPlaceAnOpenEndedHold()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        AddBook(opened);
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Researcher));

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), null));
        Assert.IsTrue(result.IsOk, "expected the hold to be placed");

        List<DomainEvent> placed = EventsOfType(opened, "BookPlacedOnHold");
        Assert.AreEqual(1, placed.Count);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["bookId"] = "book-1",
                ["libraryBranchId"] = "branch-1",
                ["till"] = null,
            },
            placed[0].Payload);
    }

    [TestMethod(DisplayName = "S11: a close ended hold of N days ends N days after it starts")]
    public void S11ACloseEndedHoldOfNDaysEndsNDaysAfterItStarts()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        AddBook(opened);
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 3));
        Assert.IsTrue(result.IsOk, "expected the hold to be placed");

        List<DomainEvent> placed = EventsOfType(opened, "BookPlacedOnHold");
        Assert.AreEqual(1, placed.Count);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["bookId"] = "book-1",
                ["libraryBranchId"] = "branch-1",
                ["till"] = 1000 + 3 * Day,
            },
            placed[0].Payload);
    }

    [TestMethod(DisplayName = "S12: the hold that makes exactly five also reaches the maximum")]
    public void S12TheHoldThatMakesExactlyFiveAlsoReachesTheMaximum()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        HoldBooks(lending, opened, patron.PatronId, new string[] { "book-1", "book-2", "book-3", "book-4" });
        AddBook(opened, "book-5");

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-5"), 7));
        Assert.IsTrue(result.IsOk, "expected the hold to be placed");

        List<DomainEvent> maximum = EventsOfType(opened, "MaximumNumberOfHoldsReached");
        Assert.AreEqual(1, maximum.Count);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["numberOfHolds"] = 5L,
            },
            maximum[0].Payload);
        LendingPatron? stored = new PatronsAdapter(opened.Patron).Find(patron.PatronId);
        Assert.IsNotNull(stored);
        Assert.AreEqual(5, stored.Holds.Count);
    }

    [TestMethod(DisplayName = "F11: a researcher reaching five holds gets no maximum warning")]
    public void F11AResearcherReachingFiveHoldsGetsNoMaximumWarning()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Researcher));
        HoldBooks(
            lending,
            opened,
            patron.PatronId,
            new string[] { "book-1", "book-2", "book-3", "book-4", "book-5" });

        Assert.AreEqual(0, EventsOfType(opened, "MaximumNumberOfHoldsReached").Count);
    }

    [TestMethod(DisplayName = "S-3/F1: a second hold on the same copy by the same patron is rejected and published")]
    public void ReviewS3F1ASecondHoldOnTheSameCopyByTheSamePatronIsRejectedAndPublished()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        AddBook(opened);
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));

        Result<BookPlacedOnHold, PlaceOnHoldRejection> first = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7));
        Assert.IsTrue(first.IsOk, "expected the first hold");

        Result<BookPlacedOnHold, PlaceOnHoldRejection> second = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7));
        Assert.IsFalse(second.IsOk, "expected the second hold to be rejected");
        Assert.AreEqual(new HoldRejection("patron already holds this book"), second.Error);

        List<DomainEvent> failed = EventsOfType(opened, "BookHoldFailed");
        Assert.AreEqual(1, failed.Count);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["bookId"] = "book-1",
                ["libraryBranchId"] = "branch-1",
                ["reason"] = "patron already holds this book",
            },
            failed[0].Payload);
        Assert.AreEqual(1, EventsOfType(opened, "BookPlacedOnHold").Count);
        LendingPatron? stored = new PatronsAdapter(opened.Patron).Find(patron.PatronId);
        Assert.IsNotNull(stored);
        Assert.AreEqual(1, stored.Holds.Count);
    }

    [TestMethod(DisplayName = "S4-S12: policies run in order and the first rejection wins")]
    public void S4ToS12PoliciesRunInOrderAndTheFirstRejectionWins()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        PatronCreated regular = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        HoldBooks(
            lending,
            opened,
            regular.PatronId,
            new string[] { "book-1", "book-2", "book-3", "book-4", "book-5" });
        AddOverdue(opened, regular.PatronId, 2, "branch-1");
        AddBook(opened, "book-6", BookType.Restricted, "branch-1");

        Result<BookPlacedOnHold, PlaceOnHoldRejection> restricted = lending.PlaceOnHold(
            new PlaceOnHoldInput(regular.PatronId, BookIdOf("book-6"), null));
        Assert.IsFalse(restricted.IsOk, "expected the restricted book rejection");
        Assert.AreEqual(new HoldRejection("Regular patrons cannot hold restricted books"), restricted.Error);

        AddBook(opened, "book-7", BookType.Circulating, "branch-1");
        Result<BookPlacedOnHold, PlaceOnHoldRejection> overdue = lending.PlaceOnHold(
            new PlaceOnHoldInput(regular.PatronId, BookIdOf("book-7"), 7));
        Assert.IsFalse(overdue.IsOk, "expected the overdue rejection");
        Assert.AreEqual(new HoldRejection("cannot place on hold when there are overdue checkouts"), overdue.Error);

        PatronCreated other = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        HoldBooks(
            lending,
            opened,
            other.PatronId,
            new string[] { "book-8", "book-9", "book-10", "book-11", "book-12" });
        AddBook(opened, "book-13", BookType.Circulating, "branch-1");
        Result<BookPlacedOnHold, PlaceOnHoldRejection> maximum = lending.PlaceOnHold(
            new PlaceOnHoldInput(other.PatronId, BookIdOf("book-13"), null));
        Assert.IsFalse(maximum.IsOk, "expected the maximum holds rejection");
        Assert.AreEqual(new HoldRejection("patron cannot hold more books"), maximum.Error);
    }

    [TestMethod(DisplayName = "S11: holdDays must be a whole number of at least one")]
    public void S11HoldDaysMustBeAWholeNumberOfAtLeastOne()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        // J07-3 review R1: 366 and 2e8 days are refused too (MaximumHoldDays).
        foreach (double holdDays in new double[] { 0, -1, 1.5, 366, 200_000_000 })
        {
            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
                new PlaceOnHoldInput(PatronIdOf("missing"), BookIdOf("book-1"), holdDays));
            Assert.IsFalse(result.IsOk, "expected a validation error");
            // Node's `result.error instanceof ValidationError`: C# carries the ValidationError in RejectedHoldInput.
            Assert.IsTrue(result.Error is RejectedHoldInput, "expected a validation error");
        }

        Assert.AreEqual(0, EventsOf(opened).Count);
    }

    [TestMethod(DisplayName = "F1: an unknown patron is rejected without an event")]
    public void F1AnUnknownPatronIsRejectedWithoutAnEvent()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(PatronIdOf("missing"), BookIdOf("book-1"), 7));
        Assert.IsFalse(result.IsOk, "expected a rejection");
        Assert.AreEqual(new HoldRejection("patron not found"), result.Error);
        Assert.AreEqual(0, EventsOf(opened).Count);
    }

    [TestMethod(DisplayName = "F1: a missing available book publishes BookHoldFailed")]
    public void F1AMissingAvailableBookPublishesBookHoldFailed()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7));
        Assert.IsFalse(result.IsOk, "expected a rejection");
        Assert.AreEqual(new HoldRejection("book is not available"), result.Error);

        List<DomainEvent> failed = EventsOfType(opened, "BookHoldFailed");
        Assert.AreEqual(1, failed.Count);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = patron.PatronId.Value,
                ["bookId"] = "book-1",
                ["libraryBranchId"] = null,
                ["reason"] = "book is not available",
            },
            failed[0].Payload);
    }

    [TestMethod(DisplayName = "S19: real path duplicate holds are compensated for the second patron")]
    public void S19RealPathDuplicateHoldsAreCompensatedForTheSecondPatron()
    {
        (LendingDatabase opened, Bus bus, FakeClock clock, LendingFacade lending) = CreateApp();
        AddBook(opened);
        PatronCreated first = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        PatronCreated second = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));

        Result<BookPlacedOnHold, PlaceOnHoldRejection> firstHold = lending.PlaceOnHold(
            new PlaceOnHoldInput(first.PatronId, BookIdOf("book-1"), 7));
        Assert.IsTrue(firstHold.IsOk, "expected the first hold");
        Result<BookPlacedOnHold, PlaceOnHoldRejection> secondHold = lending.PlaceOnHold(
            new PlaceOnHoldInput(second.PatronId, BookIdOf("book-1"), 7));
        Assert.IsTrue(secondHold.IsOk, "expected the second hold");

        clock.Advance(5_000);

        Dispatcher dispatcher = Dispatchers.CreateDispatcher(new DispatcherOptions(bus, clock, 5));
        DomainEvent? duplicate = null;
        for (int pass = 0; pass < 20 && duplicate is null; pass += 1)
        {
            if (dispatcher.DispatchOnce() == 0) break;
            List<DomainEvent> found = EventsOfType(opened, "BookDuplicateHoldFound");
            duplicate = found.Count > 0 ? found[0] : null;
        }

        Assert.IsNotNull(duplicate);

        clock.Advance(3_000);

        Dictionary<string, DomainEvent> cancellations = new Dictionary<string, DomainEvent>(StringComparer.Ordinal);
        for (int pass = 0; pass < 20; pass += 1)
        {
            if (dispatcher.DispatchOnce() == 0) break;
            foreach (OutboxRow row in opened.Ports.Outbox.Due(clock.Now()))
            {
                if (row.Event.Type == "BookHoldCanceled") cancellations[row.Event.EventId] = row.Event;
            }
        }

        Assert.AreEqual(1, cancellations.Count);
        DomainEvent? cancellation = null;
        foreach (DomainEvent canceled in cancellations.Values) cancellation = canceled;
        Assert.IsNotNull(cancellation);
        AssertPayload(
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["patronId"] = second.PatronId.Value,
                ["bookId"] = "book-1",
                ["libraryBranchId"] = "branch-1",
                ["reason"] = "duplicate",
            },
            cancellation.Payload);
        Assert.AreEqual(clock.Now(), cancellation.OccurredAt);
        Assert.AreNotEqual(duplicate.OccurredAt, cancellation.OccurredAt);

        LendingBook? book = new BooksAdapter(opened.Book).Find(BookIdOf("book-1"));
        Assert.IsNotNull(book);
        BookOnHold? onHold = book as BookOnHold;
        Assert.IsNotNull(onHold);
        Assert.AreEqual(first.PatronId, onHold.ByPatron);

        Patrons patrons = new PatronsAdapter(opened.Patron);
        LendingPatron? firstStored = patrons.Find(first.PatronId);
        Assert.IsNotNull(firstStored);
        Assert.AreEqual(1, firstStored.Holds.Count);
        LendingPatron? secondStored = patrons.Find(second.PatronId);
        Assert.IsNotNull(secondStored);
        Assert.AreEqual(0, secondStored.Holds.Count);
    }

    [TestMethod(DisplayName = "F10: saving a patron from a stale version throws AggregateRootIsStale")]
    public void F10SavingAPatronFromAStaleVersionThrowsAggregateRootIsStale()
    {
        (LendingDatabase opened, _, _, LendingFacade lending) = CreateApp();
        AddBook(opened, "book-1");
        AddBook(opened, "book-2");
        PatronCreated patron = lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        Patrons patrons = new PatronsAdapter(opened.Patron);
        LendingPatron? first = patrons.Find(patron.PatronId);
        Assert.IsNotNull(first);

        BookForHold bookOne = new BookForHold(BookIdOf("book-1"), BookType.Circulating, BranchOf("branch-1"));
        Result<HoldPlacement, HoldRejection> current = LendingPatron.PlaceOnHold(first, bookOne, 5000);
        Assert.IsTrue(current.IsOk, "expected a hold");
        patrons.Save(current.Value.Patron, first.Version);
        LendingPatron? saved = patrons.Find(patron.PatronId);
        Assert.IsNotNull(saved);
        Assert.AreEqual(1, saved.Version);

        // Node spreads { ...bookOne, bookId }; the C# form of a spread over a record is a with expression.
        Result<HoldPlacement, HoldRejection> stale = LendingPatron.PlaceOnHold(
            first,
            bookOne with { BookId = BookIdOf("book-2") },
            5000);
        Assert.IsTrue(stale.IsOk, "expected a hold");
        Assert.ThrowsExactly<AggregateRootIsStale>(() => patrons.Save(stale.Value.Patron, first.Version));

        LendingPatron? stored = patrons.Find(patron.PatronId);
        Assert.IsNotNull(stored);
        Assert.AreEqual(1, stored.Version);
        Assert.AreEqual(1, stored.Holds.Count);
    }

    private (LendingDatabase Opened, Bus Bus, FakeClock Clock, LendingFacade Lending) CreateApp()
    {
        LendingDatabase opened = LendingDatabase.OpenLending(":memory:");
        _opened.Add(opened);
        FakeClock clock = new FakeClock(1000);
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = opened.Ports }));
        LendingFacade lending = LendingModule.CreateLending(
            new LendingDependencies(opened, bus, clock, new CountingIds()));
        bus.Seal();
        return (opened, bus, clock, lending);
    }

    // Node's default bookType is 'Circulating'; a C# default parameter must be a constant, hence null.
    private static void AddBook(
        LendingDatabase opened,
        string id = "book-1",
        BookType? bookType = null,
        string branchId = "branch-1")
    {
        new BooksAdapter(opened.Book).Insert(
            LendingBook.NewAvailableBook(BookIdOf(id), bookType ?? BookType.Circulating, BranchOf(branchId)));
    }

    private static List<DomainEvent> EventsOf(LendingDatabase opened)
    {
        List<DomainEvent> events = new List<DomainEvent>();
        foreach (OutboxRow row in opened.Ports.Outbox.Due(0)) events.Add(row.Event);
        return events;
    }

    private static List<DomainEvent> EventsOfType(LendingDatabase opened, string type)
    {
        List<DomainEvent> events = new List<DomainEvent>();
        foreach (DomainEvent @event in EventsOf(opened))
        {
            if (@event.Type == type) events.Add(@event);
        }

        return events;
    }

    private static void HoldBooks(LendingFacade lending, LendingDatabase opened, PatronId patron, string[] books)
    {
        foreach (string id in books)
        {
            AddBook(opened, id);
            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = lending.PlaceOnHold(
                new PlaceOnHoldInput(patron, BookIdOf(id), 7));
            Assert.IsTrue(result.IsOk, "expected a hold for " + id);
        }
    }

    private static void AddOverdue(LendingDatabase opened, PatronId patron, int count, string branchId = "branch-1")
    {
        Patrons patrons = new PatronsAdapter(opened.Patron);
        LendingPatron? stored = patrons.Find(patron);
        Assert.IsNotNull(stored);
        List<OverdueCheckout> overdueCheckouts = new List<OverdueCheckout>();
        for (int index = 0; index < count; index += 1)
        {
            overdueCheckouts.Add(new OverdueCheckout(
                BookIdOf("overdue-" + index.ToString(System.Globalization.CultureInfo.InvariantCulture)),
                BranchOf(branchId)));
        }

        // Node spreads { ...stored, overdueCheckouts, version }; the C# form over a record is a with expression.
        patrons.Save(
            stored with { OverdueCheckouts = overdueCheckouts, Version = stored.Version + 1 },
            stored.Version);
    }
}
