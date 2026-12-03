using Library.Commons;
using Library.Lending;
using Library.Lending.Book;
using Library.Lending.DailySheet;
using Library.Lending.Patron;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static Library.Tests.Support.TestIds;
using static Library.Tests.Support.TestTime;
// Aliases, not `using Library.Catalogue;`: Catalogue's own Books and BooksAdapter would clash with the
// lending book's if Catalogue ever grants its internals to the tests (D38).
using BookId = Library.Catalogue.BookId;
using BookType = Library.Catalogue.BookType;

namespace Library.Tests.Scenarios;

// The lead's P9-4 fix-job tests (D35): one or more per test gap G1-G12 of the fresh review
// (opus-p9-4-review.md), each pinning the Node code's behaviour at the cited line. They are written so
// that the findings W4, W5, W9, W10, R1, R2, R3, R6 and W14 fail on the worker's first patch; W1's tests
// do not compile until LendingFacade carries the book and patron queries.
[TestClass]
public sealed class LendingGapTests
{
    private const string Ann = "patron-ann";
    private const string Bob = "patron-bob";

    private readonly List<LendingDatabase> _opened = new List<LendingDatabase>();

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (LendingDatabase opened in _opened) opened.Dispose();
    }

    // G1

    [TestMethod(DisplayName = "S6/R1: a researcher with five holds can hold another book")]
    public void S6R1AResearcherWithFiveHoldsCanHoldAnotherBook()
    {
        // Node: patron.ts:108-113, the maximum-holds policy applies to Regular patrons only.
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Researcher));
        HoldBooks(app, patron.PatronId, new string[] { "book-1", "book-2", "book-3", "book-4", "book-5" });
        AddBook(app.Opened, "book-6");

        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = app.Lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-6"), 7));
        Assert.IsTrue(result.IsOk, "expected the sixth hold to be placed");
        Assert.AreEqual(6, EventsOfType(app, "BookPlacedOnHold").Count);
        Assert.AreEqual(0, EventsOfType(app, "BookHoldFailed").Count);
        Assert.AreEqual(0, EventsOfType(app, "MaximumNumberOfHoldsReached").Count);
        LendingPatron? stored = new PatronsAdapter(app.Opened.Patron).Find(patron.PatronId);
        Assert.IsNotNull(stored);
        Assert.AreEqual(6, stored.Holds.Count);
    }

    // G2

    [TestMethod(DisplayName = "S-3/W4: a patron with five holds and two overdue checkouts asking again for a held copy is told it already holds it")]
    public void ReviewS3W4APatronWithFiveHoldsAndTwoOverdueCheckoutsAskingAgainIsToldItAlreadyHoldsIt()
    {
        // Node: patron.ts:131-143, the S-3 duplicate check runs before the four policies.
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        HoldBooks(app, patron.PatronId, new string[] { "book-1", "book-2", "book-3", "book-4", "book-5" });
        AddOverdue(app.Opened, patron.PatronId, 2, "branch-1");

        // No dispatch has run, so the book component still lists book-1 as available.
        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = app.Lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7));
        Assert.IsFalse(result.IsOk, "expected a rejection");
        Assert.AreEqual(new HoldRejection("patron already holds this book"), result.Error);

        List<DomainEvent> failed = EventsOfType(app, "BookHoldFailed");
        Assert.AreEqual(1, failed.Count);
        Assert.AreEqual("patron already holds this book", failed[0].Payload["reason"]);
    }

    [TestMethod(DisplayName = "S-3/W4: the duplicate check runs before the restricted-book and maximum-holds policies")]
    public void ReviewS3W4TheDuplicateCheckRunsBeforeTheRestrictedBookAndMaximumHoldsPolicies()
    {
        // Node: patron.ts:131-134, S-3 returns before restrictedBookPolicy and maximumHoldsPolicy (:135-143).
        List<Hold> five = new List<Hold>();
        foreach (string id in new string[] { "book-1", "book-2", "book-3", "book-4", "book-5" })
        {
            five.Add(new Hold(BookIdOf(id), BranchOf("branch-1"), 5000));
        }

        LendingPatron full = new LendingPatron(
            PatronIdOf("patron-full"),
            PatronType.Regular,
            five,
            Array.Empty<OverdueCheckout>(),
            5);
        Result<HoldPlacement, HoldRejection> again = LendingPatron.PlaceOnHold(
            full,
            new BookForHold(BookIdOf("book-3"), BookType.Circulating, BranchOf("branch-1")),
            5000);
        Assert.IsFalse(again.IsOk, "expected a rejection");
        Assert.AreEqual(new HoldRejection("patron already holds this book"), again.Error);

        LendingPatron holdsRestricted = new LendingPatron(
            PatronIdOf("patron-restricted"),
            PatronType.Regular,
            new List<Hold> { new Hold(BookIdOf("book-r"), BranchOf("branch-1"), 5000) },
            Array.Empty<OverdueCheckout>(),
            1);
        Result<HoldPlacement, HoldRejection> restricted = LendingPatron.PlaceOnHold(
            holdsRestricted,
            new BookForHold(BookIdOf("book-r"), BookType.Restricted, BranchOf("branch-1")),
            5000);
        Assert.IsFalse(restricted.IsOk, "expected a rejection");
        Assert.AreEqual(new HoldRejection("patron already holds this book"), restricted.Error);
    }

    // G3

    [TestMethod(DisplayName = "W9: createPatron takes the correlation id, then the patron id, then the event id")]
    public void W9CreatePatronTakesTheCorrelationIdThenThePatronIdThenTheEventId()
    {
        // Node: create-patron.ts:19-20 and publish.ts:23-32 (aggregateId patronId, eventId ids.next()).
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        Assert.AreEqual("id-2", patron.PatronId.Value);

        CollectionAssert.AreEqual(
            new string[] { "PatronCreated event=id-3 aggregate=id-2 correlation=id-1 causation=null" },
            Trace(EventsOf(app)));
    }

    [TestMethod(DisplayName = "W9: placeOnHold's events share the command's one correlation id and name the patron as aggregate")]
    public void W9PlaceOnHoldsEventsShareTheCommandsOneCorrelationIdAndNameThePatronAsAggregate()
    {
        // Node: place-on-hold.ts:47 (correlation first) and :102-121, both events through publish.ts:23-32.
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        HoldBooks(app, patron.PatronId, new string[] { "book-1", "book-2", "book-3", "book-4", "book-5" });

        CollectionAssert.AreEqual(
            new string[]
            {
                "PatronCreated event=id-3 aggregate=id-2 correlation=id-1 causation=null",
                "BookPlacedOnHold event=id-5 aggregate=id-2 correlation=id-4 causation=null",
                "BookPlacedOnHold event=id-7 aggregate=id-2 correlation=id-6 causation=null",
                "BookPlacedOnHold event=id-9 aggregate=id-2 correlation=id-8 causation=null",
                "BookPlacedOnHold event=id-11 aggregate=id-2 correlation=id-10 causation=null",
                "BookPlacedOnHold event=id-13 aggregate=id-2 correlation=id-12 causation=null",
                "MaximumNumberOfHoldsReached event=id-14 aggregate=id-2 correlation=id-12 causation=null",
            },
            Trace(EventsOf(app)));
    }

    [TestMethod(DisplayName = "W9: placeOnHold takes its correlation id first, also when it rejects the hold")]
    public void W9PlaceOnHoldTakesItsCorrelationIdFirstAlsoWhenItRejectsTheHold()
    {
        // Node: place-on-hold.ts:47 runs before the holdDays check (:49) and the patron lookup (:61-64).
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));

        Assert.IsFalse(
            app.Lending.PlaceOnHold(new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 0)).IsOk,
            "expected a validation error");
        Assert.IsFalse(
            app.Lending.PlaceOnHold(new PlaceOnHoldInput(PatronIdOf("missing"), BookIdOf("book-1"), 7)).IsOk,
            "expected patron not found");
        Assert.IsFalse(
            app.Lending.PlaceOnHold(new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7)).IsOk,
            "expected book is not available");
        AddBook(app.Opened, "book-2", BookType.Restricted);
        Assert.IsFalse(
            app.Lending.PlaceOnHold(new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-2"), 7)).IsOk,
            "expected the restricted book rejection");

        CollectionAssert.AreEqual(
            new string[]
            {
                "PatronCreated event=id-3 aggregate=id-2 correlation=id-1 causation=null",
                "BookHoldFailed event=id-7 aggregate=id-2 correlation=id-6 causation=null",
                "BookHoldFailed event=id-9 aggregate=id-2 correlation=id-8 causation=null",
            },
            Trace(EventsOf(app)));
    }

    [TestMethod(DisplayName = "W9/S19: handler events carry the cause's correlation id and event id")]
    public void W9S19HandlerEventsCarryTheCausesCorrelationIdAndEventId()
    {
        // Node: book/application/handlers.ts:46-60 and patron/application/handlers.ts:19-30.
        App app = CreateApp();
        (PatronCreated first, PatronCreated second) = RunDuplicateHolds(app);
        Assert.AreEqual("id-2", first.PatronId.Value);
        Assert.AreEqual("id-5", second.PatronId.Value);

        CollectionAssert.AreEqual(
            new string[]
            {
                "PatronCreated event=id-3 aggregate=id-2 correlation=id-1 causation=null",
                "PatronCreated event=id-6 aggregate=id-5 correlation=id-4 causation=null",
                "BookPlacedOnHold event=id-8 aggregate=id-2 correlation=id-7 causation=null",
                "BookPlacedOnHold event=id-10 aggregate=id-5 correlation=id-9 causation=null",
                "BookDuplicateHoldFound event=id-11 aggregate=book-1 correlation=id-9 causation=id-10",
                "BookHoldCanceled event=id-12 aggregate=id-5 correlation=id-9 causation=id-11",
            },
            Trace(app.Recorded));
    }

    // G4

    [TestMethod(DisplayName = "S22/W10: the sheet lists holds and checkouts by book id, then patron id")]
    public void S22W10TheSheetListsHoldsAndCheckoutsByBookIdThenPatronId()
    {
        // Node: sheets.ts:130 and :138, ORDER BY book_id, patron_id.
        App app = CreateApp();
        PublishAsPatron(app, "BookPlacedOnHold", Bob, HoldPayload("book-2", Bob, "branch-1", 5_000_000L), "hold-2-bob");
        PublishAsPatron(app, "BookPlacedOnHold", Bob, HoldPayload("book-1", Bob, "branch-1", 5_000_000L), "hold-1-bob");
        PublishAsPatron(app, "BookPlacedOnHold", Ann, HoldPayload("book-1", Ann, "branch-1", 5_000_000L), "hold-1-ann");
        CollectionAssert.AreEqual(
            new SheetHold[]
            {
                new SheetHold(BookIdOf("book-1"), PatronIdOf(Ann), BranchOf("branch-1"), 5_000_000, HoldStatus.Active),
                new SheetHold(BookIdOf("book-1"), PatronIdOf(Bob), BranchOf("branch-1"), 5_000_000, HoldStatus.Active),
                new SheetHold(BookIdOf("book-2"), PatronIdOf(Bob), BranchOf("branch-1"), 5_000_000, HoldStatus.Active),
            },
            new List<SheetHold>(app.Lending.SheetHolds()));

        PublishAsPatron(app, "BookCheckedOut", Bob, BookPatronBranch("book-2", Bob, "branch-1"), "checkout-2-bob");
        PublishAsPatron(app, "BookCheckedOut", Bob, BookPatronBranch("book-1", Bob, "branch-1"), "checkout-1-bob");
        PublishAsPatron(app, "BookCheckedOut", Ann, BookPatronBranch("book-1", Ann, "branch-1"), "checkout-1-ann");
        CollectionAssert.AreEqual(
            new SheetCheckout[]
            {
                new SheetCheckout(BookIdOf("book-1"), PatronIdOf(Ann), BranchOf("branch-1"), CheckoutStatus.CheckedOut),
                new SheetCheckout(BookIdOf("book-1"), PatronIdOf(Bob), BranchOf("branch-1"), CheckoutStatus.CheckedOut),
                new SheetCheckout(BookIdOf("book-2"), PatronIdOf(Bob), BranchOf("branch-1"), CheckoutStatus.CheckedOut),
            },
            new List<SheetCheckout>(app.Lending.SheetCheckouts()));
    }

    [TestMethod(DisplayName = "W11: a patron's holds and overdue checkouts are read in book id order")]
    public void W11APatronsHoldsAndOverdueCheckoutsAreReadInBookIdOrder()
    {
        // Node: patrons.ts:27 and :57, ORDER BY book_id.
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        Patrons patrons = new PatronsAdapter(app.Opened.Patron);
        LendingPatron? stored = patrons.Find(patron.PatronId);
        Assert.IsNotNull(stored);

        // Written in reverse key order, so only an ORDER BY (or an index scan) gives the sorted list back.
        patrons.Save(
            stored with
            {
                Holds = new List<Hold>
                {
                    new Hold(BookIdOf("book-2"), BranchOf("branch-1"), 5000),
                    new Hold(BookIdOf("book-1"), BranchOf("branch-1"), 5000),
                },
                OverdueCheckouts = new List<OverdueCheckout>
                {
                    new OverdueCheckout(BookIdOf("overdue-2"), BranchOf("branch-2")),
                    new OverdueCheckout(BookIdOf("overdue-1"), BranchOf("branch-2")),
                },
                Version = stored.Version + 1,
            },
            stored.Version);

        LendingPatron? read = patrons.Find(patron.PatronId);
        Assert.IsNotNull(read);
        List<string> holds = new List<string>();
        foreach (Hold hold in read.Holds) holds.Add(hold.BookId.Value);
        CollectionAssert.AreEqual(new string[] { "book-1", "book-2" }, holds);
        List<string> overdue = new List<string>();
        foreach (OverdueCheckout checkout in read.OverdueCheckouts) overdue.Add(checkout.BookId.Value);
        CollectionAssert.AreEqual(new string[] { "overdue-1", "overdue-2" }, overdue);
    }

    // G5

    [TestMethod(DisplayName = "Q3/R2: a BookDuplicateHoldFound missing firstPatronId or libraryBranchId is malformed")]
    public void Q3R2ABookDuplicateHoldFoundMissingFirstPatronIdOrLibraryBranchIdIsMalformed()
    {
        // Node: patron/application/events.ts:36-45, called first by patron/application/handlers.ts:11.
        App app = CreateApp();

        Dictionary<string, object?> noFirst = DuplicatePayload("book-1", "patron-first", "patron-second", "branch-1");
        noFirst.Remove("firstPatronId");
        MalformedEvent first = Assert.ThrowsExactly<MalformedEvent>(
            () => DeliverToPatron(app.Bus, noFirst, "duplicate-no-first"));
        Assert.AreEqual("BookDuplicateHoldFound", first.EventType);
        Assert.AreEqual("duplicate-no-first", first.EventId);
        Assert.AreEqual("firstPatronId", first.Field);

        Dictionary<string, object?> noBranch = DuplicatePayload("book-1", "patron-first", "patron-second", "branch-1");
        noBranch.Remove("libraryBranchId");
        MalformedEvent branch = Assert.ThrowsExactly<MalformedEvent>(
            () => DeliverToPatron(app.Bus, noBranch, "duplicate-no-branch"));
        Assert.AreEqual("BookDuplicateHoldFound", branch.EventType);
        Assert.AreEqual("duplicate-no-branch", branch.EventId);
        Assert.AreEqual("libraryBranchId", branch.Field);

        Assert.AreEqual(0, EventsOf(app).Count);
    }

    [TestMethod(DisplayName = "Q3/R2: a BookDuplicateHoldFound is parsed bookId first, then the patrons, then the branch")]
    public void Q3R2ABookDuplicateHoldFoundIsParsedBookIdFirst()
    {
        // Node: patron/application/events.ts:40-43, bookId is the first field read.
        App app = CreateApp();
        Dictionary<string, object?> payload = DuplicatePayload("book-1", "patron-first", "patron-second", "branch-1");
        payload.Remove("bookId");
        payload.Remove("secondPatronId");

        MalformedEvent error = Assert.ThrowsExactly<MalformedEvent>(
            () => DeliverToPatron(app.Bus, payload, "duplicate-no-book"));
        Assert.AreEqual("bookId", error.Field);
    }

    [TestMethod(DisplayName = "Q3/C1: a BookPlacedOnHold is parsed bookId first, then patronId")]
    public void Q3C1ABookPlacedOnHoldIsParsedBookIdFirstThenPatronId()
    {
        // Node: patron/application/events.ts:47-53, bookId is the first field read.
        App app = CreateApp();
        RegisteredHandler? handler = null;
        foreach (RegisteredHandler candidate in app.Bus.HandlersFor("BookPlacedOnHold"))
        {
            if (handler is null && candidate.Module == "lending" && candidate.Component == "book") handler = candidate;
        }

        Assert.IsNotNull(handler);
        Dictionary<string, object?> payload = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["libraryBranchId"] = "branch-1",
            ["till"] = 5000L,
        };
        MalformedEvent error = Assert.ThrowsExactly<MalformedEvent>(() => handler.Handler(Events.NewEvent(
            "BookPlacedOnHold",
            "book-1",
            payload,
            "hold-no-ids",
            1000,
            "correlation-hold-no-ids",
            null)));
        Assert.AreEqual("bookId", error.Field);
    }

    // G6

    [TestMethod(DisplayName = "S22/R3: a hold placed again after a cancel is active again with the new till and branch")]
    public void S22R3AHoldPlacedAgainAfterACancelIsActiveAgainWithTheNewTillAndBranch()
    {
        // Node: sheets.ts:72-81, INSERT ... ON CONFLICT (book_id, patron_id) DO UPDATE SET.
        App app = CreateApp();
        PublishAsPatron(app, "BookPlacedOnHold", Ann, HoldPayload("book-1", Ann, "branch-1", 5_000_000L), "hold-1");
        PublishAsPatron(app, "BookPlacedOnHold", Ann, HoldPayload("book-2", Ann, "branch-1", 5_000_000L), "hold-2");
        PublishAsPatron(app, "BookHoldCanceled", Ann, CancelPayload("book-1", Ann, "branch-1"), "cancel-1");
        PublishAsPatron(app, "BookPlacedOnHold", Ann, HoldPayload("book-1", Ann, "branch-2", 9_000_000L), "hold-1-again");

        CollectionAssert.AreEqual(
            new SheetHold[]
            {
                new SheetHold(BookIdOf("book-1"), PatronIdOf(Ann), BranchOf("branch-2"), 9_000_000, HoldStatus.Active),
                new SheetHold(BookIdOf("book-2"), PatronIdOf(Ann), BranchOf("branch-1"), 5_000_000, HoldStatus.Active),
            },
            new List<SheetHold>(app.Lending.SheetHolds()));
    }

    [TestMethod(DisplayName = "R3: the sheet updates a repeated hold or checkout in its row, as ON CONFLICT DO UPDATE does")]
    public void R3TheSheetUpdatesARepeatedHoldOrCheckoutInItsRow()
    {
        // Node: sheets.ts:72-81 and :91-99; REPLACE would delete the row and insert one with a new rowid.
        App app = CreateApp();
        PublishAsPatron(app, "BookPlacedOnHold", Ann, HoldPayload("book-1", Ann, "branch-1", 5_000_000L), "hold-1");
        PublishAsPatron(app, "BookPlacedOnHold", Ann, HoldPayload("book-2", Ann, "branch-1", 5_000_000L), "hold-2");
        long holdRow = HoldRowId(app.Opened, "book-1", Ann);
        PublishAsPatron(app, "BookHoldCanceled", Ann, CancelPayload("book-1", Ann, "branch-1"), "cancel-1");
        PublishAsPatron(app, "BookPlacedOnHold", Ann, HoldPayload("book-1", Ann, "branch-2", 9_000_000L), "hold-1-again");
        Assert.AreEqual(holdRow, HoldRowId(app.Opened, "book-1", Ann));

        PublishAsPatron(app, "BookCheckedOut", Ann, BookPatronBranch("book-3", Ann, "branch-1"), "checkout-3");
        PublishAsPatron(app, "BookCheckedOut", Ann, BookPatronBranch("book-4", Ann, "branch-1"), "checkout-4");
        long checkoutRow = CheckoutRowId(app.Opened, "book-3", Ann);
        PublishAsPatron(app, "BookReturned", Ann, BookPatronBranch("book-3", Ann, "branch-1"), "return-3");
        PublishAsPatron(app, "BookCheckedOut", Ann, BookPatronBranch("book-3", Ann, "branch-2"), "checkout-3-again");
        Assert.AreEqual(checkoutRow, CheckoutRowId(app.Opened, "book-3", Ann));

        CollectionAssert.AreEqual(
            new SheetCheckout[]
            {
                new SheetCheckout(BookIdOf("book-3"), PatronIdOf(Ann), BranchOf("branch-2"), CheckoutStatus.CheckedOut),
                new SheetCheckout(BookIdOf("book-4"), PatronIdOf(Ann), BranchOf("branch-1"), CheckoutStatus.CheckedOut),
            },
            new List<SheetCheckout>(app.Lending.SheetCheckouts()));
    }

    // G7: these call members LendingFacade gains when it extends BookQueries and PatronQueries.

    [TestMethod(DisplayName = "W1: the facade answers the three book queries")]
    public void W1TheFacadeAnswersTheThreeBookQueries()
    {
        // Node: index.ts:24-26 and :59-62 spread createBookQueries (books.ts:110-131) into the facade.
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        AddBook(app.Opened, "book-1");
        AddBook(app.Opened, "book-2");
        AddBook(app.Opened, "book-3");
        Assert.IsTrue(
            app.Lending.PlaceOnHold(new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), 7)).IsOk,
            "expected the hold on book-1");
        Assert.IsTrue(
            app.Lending.PlaceOnHold(new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-2"), 7)).IsOk,
            "expected the hold on book-2");
        DispatchAll(app);
        PublishAsPatron(
            app,
            "BookCheckedOut",
            patron.PatronId.Value,
            BookPatronBranch("book-1", patron.PatronId.Value, "branch-1"),
            "checkout-book-1");

        LendingFacade lending = app.Lending;
        BookForHold bookOne = new BookForHold(BookIdOf("book-1"), BookType.Circulating, BranchOf("branch-1"));
        BookForHold bookTwo = new BookForHold(BookIdOf("book-2"), BookType.Circulating, BranchOf("branch-1"));
        BookForHold bookThree = new BookForHold(BookIdOf("book-3"), BookType.Circulating, BranchOf("branch-1"));
        Assert.AreEqual(bookThree, lending.FindAvailableBook(BookIdOf("book-3")));
        Assert.IsNull(lending.FindAvailableBook(BookIdOf("book-2")));
        Assert.IsNull(lending.FindAvailableBook(BookIdOf("missing")));
        Assert.AreEqual(bookTwo, lending.FindBookOnHold(BookIdOf("book-2"), patron.PatronId));
        Assert.IsNull(lending.FindBookOnHold(BookIdOf("book-2"), PatronIdOf("patron-other")));
        Assert.IsNull(lending.FindBookOnHold(BookIdOf("book-1"), patron.PatronId));
        Assert.AreEqual(bookOne, lending.FindCheckedOutBook(BookIdOf("book-1"), patron.PatronId));
        Assert.IsNull(lending.FindCheckedOutBook(BookIdOf("book-1"), PatronIdOf("patron-other")));
        Assert.IsNull(lending.FindCheckedOutBook(BookIdOf("book-2"), patron.PatronId));
    }

    [TestMethod(DisplayName = "W1: the facade answers PatronHolds in book id order")]
    public void W1TheFacadeAnswersPatronHoldsInBookIdOrder()
    {
        // Node: index.ts:26 and :62 spread createPatronQueries (patrons.ts:37-47, holdsOf :22-35) into the facade.
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        HoldBooks(app, patron.PatronId, new string[] { "book-2", "book-1" });

        CollectionAssert.AreEqual(
            new Hold[]
            {
                new Hold(BookIdOf("book-1"), BranchOf("branch-1"), 1000 + 7 * Day),
                new Hold(BookIdOf("book-2"), BranchOf("branch-1"), 1000 + 7 * Day),
            },
            new List<Hold>(app.Lending.PatronHolds(patron.PatronId)));
        CollectionAssert.AreEqual(
            Array.Empty<Hold>(),
            new List<Hold>(app.Lending.PatronHolds(PatronIdOf("patron-missing"))));
    }

    // G8

    [TestMethod(DisplayName = "W5: patronTypeOf accepts exactly Regular and Researcher")]
    public void W5PatronTypeOfAcceptsExactlyRegularAndResearcher()
    {
        // Node: patron.ts:60-70, an exact comparison with no trim, field patronType.
        Result<PatronType, ValidationError> regular = PatronType.Of("Regular");
        Assert.IsTrue(regular.IsOk, "Regular");
        Assert.AreEqual(PatronType.Regular, regular.Value);
        Result<PatronType, ValidationError> researcher = PatronType.Of("Researcher");
        Assert.IsTrue(researcher.IsOk, "Researcher");
        Assert.AreEqual(PatronType.Researcher, researcher.Value);

        foreach (string input in new string[] { " Regular", "Researcher ", "regular", "Student", "" })
        {
            Result<PatronType, ValidationError> rejected = PatronType.Of(input);
            Assert.IsFalse(rejected.IsOk, "expected a rejection of '" + input + "'");
            Assert.AreEqual("patronType", rejected.Error.Field, input);
            Assert.AreEqual("patron type must be Regular or Researcher", rejected.Error.Message, input);
        }
    }

    [TestMethod(DisplayName = "W5: a stored patron type that is not exactly Regular or Researcher fails on read")]
    public void W5AStoredPatronTypeThatIsNotExactlyRegularOrResearcherFailsOnRead()
    {
        // Node: patrons.ts:100, valueOrThrow(patronTypeOf(readText(row, 'patron_type'))).
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        app.Opened.Patron.Sql(
            $"UPDATE patrons SET patron_type = {"Regular "} WHERE patron_id = {patron.PatronId.Value}");

        Patrons patrons = new PatronsAdapter(app.Opened.Patron);
        ValidationError error = Assert.ThrowsExactly<ValidationError>(() => { _ = patrons.Find(patron.PatronId); });
        Assert.AreEqual("patronType", error.Field);
        Assert.AreEqual("patron type must be Regular or Researcher", error.Message);
    }

    // G9

    [TestMethod(DisplayName = "W14: an unknown stored book state is a RowShapeError on the state column")]
    public void W14AnUnknownStoredBookStateIsARowShapeErrorOnTheStateColumn()
    {
        // Node: books.ts:58 throws on an unknown state; the C# form of a bad stored value is sheets.ts:30's RowShapeError.
        App app = CreateApp();
        AddBook(app.Opened, "book-1");
        app.Opened.Book.Sql($"UPDATE books SET state = {"Lost"} WHERE book_id = {"book-1"}");

        Books books = new BooksAdapter(app.Opened.Book);
        RowShapeError error = Assert.ThrowsExactly<RowShapeError>(() => { _ = books.Find(BookIdOf("book-1")); });
        Assert.AreEqual("state", error.Column);
        Assert.AreEqual("column state: expected a book state, found string Lost", error.Message);
    }

    [TestMethod(DisplayName = "S22/G9: a stored hold or checkout status outside its set is a RowShapeError")]
    public void S22G9AStoredHoldOrCheckoutStatusOutsideItsSetIsARowShapeError()
    {
        // Node: sheets.ts:20-43, holdStatusOf and checkoutStatusOf.
        App app = CreateApp();
        app.Opened.Dailysheet.Sql(
            $"INSERT INTO dailysheet_holds (book_id, patron_id, library_branch_id, till, status) VALUES ({"book-1"}, {Ann}, {"branch-1"}, {5000L}, {"Lost"})");
        app.Opened.Dailysheet.Sql(
            $"INSERT INTO dailysheet_checkouts (book_id, patron_id, library_branch_id, status) VALUES ({"book-1"}, {Ann}, {"branch-1"}, {"Lost"})");

        RowShapeError hold = Assert.ThrowsExactly<RowShapeError>(() => { _ = app.Lending.SheetHolds(); });
        Assert.AreEqual("status", hold.Column);
        Assert.AreEqual("column status: expected a hold status, found string Lost", hold.Message);
        RowShapeError checkout = Assert.ThrowsExactly<RowShapeError>(() => { _ = app.Lending.SheetCheckouts(); });
        Assert.AreEqual("status", checkout.Column);
        Assert.AreEqual("column status: expected a checkout status, found string Lost", checkout.Message);
    }

    // G10

    [TestMethod(DisplayName = "S19/G10: a duplicate hold naming an unknown second patron publishes and saves nothing")]
    public void S19G10ADuplicateHoldNamingAnUnknownSecondPatronPublishesAndSavesNothing()
    {
        // Node: patron/application/handlers.ts:12-13, no patron means no change.
        App app = CreateApp();
        DeliverToPatron(
            app.Bus,
            DuplicatePayload("book-1", "patron-first", "patron-missing", "branch-1"),
            "duplicate-unknown");

        Assert.AreEqual(0, EventsOf(app).Count);
        Assert.IsNull(new PatronsAdapter(app.Opened.Patron).Find(PatronIdOf("patron-missing")));
    }

    [TestMethod(DisplayName = "S19/G10: a duplicate hold naming a second patron without that hold publishes and saves nothing")]
    public void S19G10ADuplicateHoldNamingASecondPatronWithoutThatHoldPublishesAndSavesNothing()
    {
        // Node: patron/application/handlers.ts:15-16, cancelHold returns null and nothing is saved.
        App app = CreateApp();
        PatronCreated second = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        HoldBooks(app, second.PatronId, new string[] { "book-2" });
        Assert.AreEqual(2, EventsOf(app).Count);

        DeliverToPatron(
            app.Bus,
            DuplicatePayload("book-1", "patron-first", second.PatronId.Value, "branch-1"),
            "duplicate-not-held");

        Assert.AreEqual(2, EventsOf(app).Count);
        LendingPatron? stored = new PatronsAdapter(app.Opened.Patron).Find(second.PatronId);
        Assert.IsNotNull(stored);
        Assert.AreEqual(1, stored.Version);
        Assert.AreEqual(1, stored.Holds.Count);
        Assert.AreEqual(BookIdOf("book-2"), stored.Holds[0].BookId);
    }

    // G11

    [TestMethod(DisplayName = "S11/R6: a holdDays whose till would leave the safe-integer range is a ValidationError on holdDays")]
    public void S11R6AHoldDaysWhoseTillWouldLeaveTheSafeIntegerRangeIsAValidationError()
    {
        // Both ports now refuse these values for one reason, the 365-day bound (D49); this C#-only test
        // keeps the values that once reached the safe-integer edge.
        App app = CreateApp();
        PatronCreated patron = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        AddBook(app.Opened, "book-1");
        AddBook(app.Opened, "book-2");

        // J07-3 review R1: the longest hold is 365 days (MaximumHoldDays), far inside 2^53 - 1; every
        // longer one is refused, up to the old safe-integer bound and past it. The clock starts at 1000.
        const long largest = 365;
        Result<BookPlacedOnHold, PlaceOnHoldRejection> longest = app.Lending.PlaceOnHold(
            new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-1"), largest));
        Assert.IsTrue(longest.IsOk, "expected the longest hold to be placed");
        Assert.AreEqual(1000 + largest * Day, longest.Value.Till);

        long safeIntegerBound = (Events.MaxSafeInteger - 1000) / Day;
        foreach (double holdDays in new double[] { largest + 1, safeIntegerBound, safeIntegerBound + 1, 1e15, Events.MaxSafeInteger })
        {
            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = app.Lending.PlaceOnHold(
                new PlaceOnHoldInput(patron.PatronId, BookIdOf("book-2"), holdDays));
            Assert.IsFalse(result.IsOk, "expected a validation error for " + holdDays.ToString(System.Globalization.CultureInfo.InvariantCulture));
            RejectedHoldInput? rejected = result.Error as RejectedHoldInput;
            Assert.IsNotNull(rejected);
            Assert.AreEqual("holdDays", rejected.Error.Field);
        }

        Assert.AreEqual(1, EventsOfType(app, "BookPlacedOnHold").Count);
        Assert.AreEqual(0, EventsOfType(app, "BookHoldFailed").Count);
        LendingPatron? stored = new PatronsAdapter(app.Opened.Patron).Find(patron.PatronId);
        Assert.IsNotNull(stored);
        Assert.AreEqual(1, stored.Holds.Count);
    }

    // G12

    [TestMethod(DisplayName = "S19/G12: the compensation saves the second patron one version up")]
    public void S19G12TheCompensationSavesTheSecondPatronOneVersionUp()
    {
        // Node: patron.ts:183-187 (version + 1) saved by patron/application/handlers.ts:17.
        App app = CreateApp();
        (PatronCreated first, PatronCreated second) = RunDuplicateHolds(app);

        Patrons patrons = new PatronsAdapter(app.Opened.Patron);
        LendingPatron? firstStored = patrons.Find(first.PatronId);
        Assert.IsNotNull(firstStored);
        Assert.AreEqual(1, firstStored.Version);
        Assert.AreEqual(1, firstStored.Holds.Count);
        LendingPatron? secondStored = patrons.Find(second.PatronId);
        Assert.IsNotNull(secondStored);
        Assert.AreEqual(2, secondStored.Version);
        Assert.AreEqual(0, secondStored.Holds.Count);
    }

    // Helpers.

    private App CreateApp()
    {
        LendingDatabase opened = LendingDatabase.OpenLending(":memory:");
        _opened.Add(opened);
        FakeClock clock = new FakeClock(1000);
        List<DomainEvent> recorded = new List<DomainEvent>();
        // The bus sees the database's ports with an outbox that also keeps every append, so a test can read
        // events a dispatch has already marked sent (Due lists only unsent rows).
        ModulePorts busPorts = new ModulePortSet(
            opened.Ports.Manifest,
            new RecordingOutbox(opened.Ports.Outbox, recorded),
            opened.Ports.Receipts,
            opened.Ports.Transaction);
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = busPorts }));
        LendingFacade lending = LendingModule.CreateLending(
            new LendingDependencies(opened, bus, clock, new CountingIds()));
        bus.Seal();
        return new App(opened, bus, clock, lending, recorded);
    }

    // patron.test.ts's S19 setup: two patrons hold the same copy, then the dispatcher runs until idle.
    private static (PatronCreated First, PatronCreated Second) RunDuplicateHolds(App app)
    {
        AddBook(app.Opened, "book-1");
        PatronCreated first = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        PatronCreated second = app.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular));
        Assert.IsTrue(
            app.Lending.PlaceOnHold(new PlaceOnHoldInput(first.PatronId, BookIdOf("book-1"), 7)).IsOk,
            "expected the first hold");
        Assert.IsTrue(
            app.Lending.PlaceOnHold(new PlaceOnHoldInput(second.PatronId, BookIdOf("book-1"), 7)).IsOk,
            "expected the second hold");
        DispatchAll(app);
        return (first, second);
    }

    private static void DispatchAll(App app)
    {
        Dispatcher dispatcher = Dispatchers.CreateDispatcher(new DispatcherOptions(app.Bus, app.Clock, 5));
        while (dispatcher.DispatchOnce() > 0)
        {
        }

        // Review S-1: a handler that throws leaves its row unsent; "nothing changed" must not pass then.
        Assert.AreEqual(0, app.Opened.Ports.Outbox.Due(Events.MaxSafeInteger).Count);
    }

    // Publishes as the patron component, as LendingDailySheetTests does for events no command makes yet.
    private static void PublishAsPatron(
        App app,
        string type,
        string patronId,
        Dictionary<string, object?> payload,
        string eventId)
    {
        Publisher publisher = app.Bus.PublisherFor("lending", "patron");
        app.Opened.Ports.Transaction.Run(() => publisher(Events.NewEvent(
            type,
            patronId,
            payload,
            eventId,
            app.Clock.Now(),
            "correlation-" + eventId,
            null)));
        DispatchAll(app);
    }

    private static void DeliverToPatron(Bus bus, Dictionary<string, object?> payload, string eventId)
    {
        RegisteredHandler? handler = null;
        foreach (RegisteredHandler candidate in bus.HandlersFor("BookDuplicateHoldFound"))
        {
            if (handler is null && candidate.Module == "lending" && candidate.Component == "patron") handler = candidate;
        }

        Assert.IsNotNull(handler);
        handler.Handler(Events.NewEvent(
            "BookDuplicateHoldFound",
            "book-1",
            payload,
            eventId,
            1000,
            "correlation-" + eventId,
            null));
    }

    private static Dictionary<string, object?> BookPatronBranch(string bookId, string patronId, string branchId)
    {
        return new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["bookId"] = bookId,
            ["patronId"] = patronId,
            ["libraryBranchId"] = branchId,
        };
    }

    private static Dictionary<string, object?> HoldPayload(string bookId, string patronId, string branchId, long till)
    {
        Dictionary<string, object?> payload = BookPatronBranch(bookId, patronId, branchId);
        payload["till"] = till;
        return payload;
    }

    private static Dictionary<string, object?> CancelPayload(string bookId, string patronId, string branchId)
    {
        Dictionary<string, object?> payload = BookPatronBranch(bookId, patronId, branchId);
        payload["reason"] = "patron";
        return payload;
    }

    private static Dictionary<string, object?> DuplicatePayload(
        string bookId,
        string firstPatronId,
        string secondPatronId,
        string branchId)
    {
        return new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["bookId"] = bookId,
            ["firstPatronId"] = firstPatronId,
            ["secondPatronId"] = secondPatronId,
            ["libraryBranchId"] = branchId,
        };
    }

    private static long HoldRowId(LendingDatabase opened, string bookId, string patronId)
    {
        IReadOnlyList<IReadOnlyDictionary<string, object?>> rows = opened.Dailysheet.Sql(
            $"SELECT rowid AS row_id FROM dailysheet_holds WHERE book_id = {bookId} AND patron_id = {patronId}").Rows;
        Assert.AreEqual(1, rows.Count);
        return Rows.ReadInteger(rows[0], "row_id");
    }

    private static long CheckoutRowId(LendingDatabase opened, string bookId, string patronId)
    {
        IReadOnlyList<IReadOnlyDictionary<string, object?>> rows = opened.Dailysheet.Sql(
            $"SELECT rowid AS row_id FROM dailysheet_checkouts WHERE book_id = {bookId} AND patron_id = {patronId}").Rows;
        Assert.AreEqual(1, rows.Count);
        return Rows.ReadInteger(rows[0], "row_id");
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

    private static void HoldBooks(App app, PatronId patron, string[] books)
    {
        foreach (string id in books)
        {
            AddBook(app.Opened, id);
            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = app.Lending.PlaceOnHold(
                new PlaceOnHoldInput(patron, BookIdOf(id), 7));
            Assert.IsTrue(result.IsOk, "expected a hold for " + id);
        }
    }

    private static void AddOverdue(LendingDatabase opened, PatronId patron, int count, string branchId)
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

        patrons.Save(
            stored with { OverdueCheckouts = overdueCheckouts, Version = stored.Version + 1 },
            stored.Version);
    }

    // The stored, unsent events in outbox order: no test that reads these has dispatched.
    private static List<DomainEvent> EventsOf(App app)
    {
        List<DomainEvent> events = new List<DomainEvent>();
        foreach (OutboxRow row in app.Opened.Ports.Outbox.Due(0)) events.Add(row.Event);
        return events;
    }

    private static List<DomainEvent> EventsOfType(App app, string type)
    {
        List<DomainEvent> events = new List<DomainEvent>();
        foreach (DomainEvent @event in EventsOf(app))
        {
            if (@event.Type == type) events.Add(@event);
        }

        return events;
    }

    // One line per event: its type and the four ids W9 is about, in a form a failed assert prints whole.
    private static List<string> Trace(IEnumerable<DomainEvent> events)
    {
        List<string> lines = new List<string>();
        foreach (DomainEvent @event in events)
        {
            lines.Add(@event.Type
                + " event=" + @event.EventId
                + " aggregate=" + @event.AggregateId
                + " correlation=" + @event.CorrelationId
                + " causation=" + (@event.CausationId ?? "null"));
        }

        return lines;
    }

    private sealed record App(
        LendingDatabase Opened,
        Bus Bus,
        FakeClock Clock,
        LendingFacade Lending,
        List<DomainEvent> Recorded);

    private sealed class RecordingOutbox : OutboxStore
    {
        private readonly OutboxStore _inner;
        private readonly List<DomainEvent> _recorded;

        public RecordingOutbox(OutboxStore inner, List<DomainEvent> recorded)
        {
            _inner = inner;
            _recorded = recorded;
        }

        public OutboxRow Append(OutboxEntry row)
        {
            OutboxRow appended = _inner.Append(row);
            _recorded.Add(row.Event);
            return appended;
        }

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
