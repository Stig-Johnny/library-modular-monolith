using Library.Commons;
using Library.Lending;
using Library.Lending.DailySheet;
using Library.Lending.Patron;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static Library.Tests.Support.Payloads;
using static Library.Tests.Support.TestIds;
using BookId = Library.Catalogue.BookId;

namespace Library.Tests.Scenarios;

// The lead's tests for P9-4 (D35), ported from apps/node/test/lending/dailysheet.test.ts and
// dailysheet-transitions.test.ts with the same names, inputs and values. S22: the daily sheet follows the
// patron events. Events no command produces yet (checkout, return, expiry, overdue: P4 and P5) are
// published here directly, as the patron component will publish them.
[TestClass]
public sealed class LendingDailySheetTests
{
    private static readonly BookId Copy = BookIdOf("copy-1");
    private static readonly PatronId Ann = PatronIdOf("patron-ann");
    private static readonly PatronId Bob = PatronIdOf("patron-bob");
    private static readonly LibraryBranchId Branch = BranchOf("branch-1");

    private readonly List<OpenedSheet> _opened = new List<OpenedSheet>();

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (OpenedSheet opened in _opened) opened.Dispose();
    }

    // dailysheet.test.ts

    [TestMethod(DisplayName = "S22: a placed hold is an active row with its end")]
    public void S22APlacedHoldIsAnActiveRowWithItsEnd()
    {
        OpenedSheet sheet = OpenSheet("sheet-test");
        sheet.Publish("BookPlacedOnHold", HoldPayload(Ann, "till", 5_000_000L));
        CollectionAssert.AreEqual(
            new SheetHold[] { new SheetHold(Copy, Ann, Branch, 5_000_000, HoldStatus.Active) },
            new List<SheetHold>(sheet.Lending.SheetHolds()));
    }

    [TestMethod(DisplayName = "S22: a canceled hold is canceled, and only that patron's row changes")]
    public void S22ACanceledHoldIsCanceledAndOnlyThatPatronsRowChanges()
    {
        OpenedSheet sheet = OpenSheet("sheet-test");
        sheet.Publish("BookPlacedOnHold", HoldPayload(Ann, "till", 5_000_000L));
        sheet.Publish("BookPlacedOnHold", HoldPayload(Bob, "till", 5_000_000L));
        sheet.Publish("BookHoldCanceled", HoldPayload(Bob, "reason", "duplicate"));
        CollectionAssert.AreEqual(
            new SheetHold[]
            {
                new SheetHold(Copy, Ann, Branch, 5_000_000, HoldStatus.Active),
                new SheetHold(Copy, Bob, Branch, 5_000_000, HoldStatus.Canceled),
            },
            new List<SheetHold>(sheet.Lending.SheetHolds()));
    }

    [TestMethod(DisplayName = "S22: an expired hold is expired")]
    public void S22AnExpiredHoldIsExpired()
    {
        OpenedSheet sheet = OpenSheet("sheet-test");
        sheet.Publish("BookPlacedOnHold", HoldPayload(Ann, "till", 5_000_000L));
        sheet.Publish("BookHoldExpired", HoldPayload(Ann));
        CollectionAssert.AreEqual(
            new SheetHold[] { new SheetHold(Copy, Ann, Branch, 5_000_000, HoldStatus.Expired) },
            new List<SheetHold>(sheet.Lending.SheetHolds()));
    }

    [TestMethod(DisplayName = "S22: a checkout closes the hold as checked out and opens a checkout row")]
    public void S22ACheckoutClosesTheHoldAsCheckedOutAndOpensACheckoutRow()
    {
        OpenedSheet sheet = OpenSheet("sheet-test");
        sheet.Publish("BookPlacedOnHold", HoldPayload(Ann, "till", 5_000_000L));
        sheet.Publish("BookCheckedOut", HoldPayload(Ann));
        CollectionAssert.AreEqual(
            new SheetHold[] { new SheetHold(Copy, Ann, Branch, 5_000_000, HoldStatus.CheckedOut) },
            new List<SheetHold>(sheet.Lending.SheetHolds()));
        CollectionAssert.AreEqual(
            new SheetCheckout[] { new SheetCheckout(Copy, Ann, Branch, CheckoutStatus.CheckedOut) },
            new List<SheetCheckout>(sheet.Lending.SheetCheckouts()));
    }

    [TestMethod(DisplayName = "S22: a returned checkout is returned")]
    public void S22AReturnedCheckoutIsReturned()
    {
        OpenedSheet sheet = OpenSheet("sheet-test");
        sheet.Publish("BookCheckedOut", HoldPayload(Ann));
        sheet.Publish("BookReturned", HoldPayload(Ann));
        CollectionAssert.AreEqual(
            new SheetCheckout[] { new SheetCheckout(Copy, Ann, Branch, CheckoutStatus.Returned) },
            new List<SheetCheckout>(sheet.Lending.SheetCheckouts()));
    }

    [TestMethod(DisplayName = "S22/F5: an overdue checkout is marked once; a second registration changes nothing")]
    public void S22F5AnOverdueCheckoutIsMarkedOnceASecondRegistrationChangesNothing()
    {
        OpenedSheet sheet = OpenSheet("sheet-test");
        sheet.Publish("BookCheckedOut", HoldPayload(Ann));
        sheet.Publish("OverdueCheckoutRegistered", HoldPayload(Ann));
        sheet.Publish("OverdueCheckoutRegistered", HoldPayload(Ann));
        CollectionAssert.AreEqual(
            new SheetCheckout[] { new SheetCheckout(Copy, Ann, Branch, CheckoutStatus.Overdue) },
            new List<SheetCheckout>(sheet.Lending.SheetCheckouts()));
    }

    [TestMethod(DisplayName = "S22/F4: an event for a hold the sheet does not have changes nothing")]
    public void S22F4AnEventForAHoldTheSheetDoesNotHaveChangesNothing()
    {
        OpenedSheet sheet = OpenSheet("sheet-test");
        sheet.Publish("BookHoldCanceled", HoldPayload(Ann, "reason", "patron"));
        sheet.Publish("BookReturned", HoldPayload(Ann));
        CollectionAssert.AreEqual(Array.Empty<SheetHold>(), new List<SheetHold>(sheet.Lending.SheetHolds()));
        CollectionAssert.AreEqual(
            Array.Empty<SheetCheckout>(),
            new List<SheetCheckout>(sheet.Lending.SheetCheckouts()));
    }

    // dailysheet-transitions.test.ts. S22/N4: the daily sheet's transitions are one-way. A late event must
    // not reopen a row that a later state has already closed.

    [TestMethod(DisplayName = "S22/N4: a late expiry does not reopen a checked-out hold")]
    public void S22N4ALateExpiryDoesNotReopenACheckedOutHold()
    {
        OpenedSheet sheet = OpenSheet("sheet-transitions-test");
        sheet.Publish("BookPlacedOnHold", HoldPayload(Ann, "till", 5_000_000L));
        sheet.Publish("BookCheckedOut", HoldPayload(Ann));
        sheet.Publish("BookHoldExpired", HoldPayload(Ann));

        CollectionAssert.AreEqual(
            new SheetHold[] { new SheetHold(Copy, Ann, Branch, 5_000_000, HoldStatus.CheckedOut) },
            new List<SheetHold>(sheet.Lending.SheetHolds()));
    }

    [TestMethod(DisplayName = "S22/N4: an overdue registration after a return changes nothing")]
    public void S22N4AnOverdueRegistrationAfterAReturnChangesNothing()
    {
        OpenedSheet sheet = OpenSheet("sheet-transitions-test");
        sheet.Publish("BookCheckedOut", HoldPayload(Ann));
        sheet.Publish("BookReturned", HoldPayload(Ann));
        sheet.Publish("OverdueCheckoutRegistered", HoldPayload(Ann));

        CollectionAssert.AreEqual(
            new SheetCheckout[] { new SheetCheckout(Copy, Ann, Branch, CheckoutStatus.Returned) },
            new List<SheetCheckout>(sheet.Lending.SheetCheckouts()));
    }

    // The two Node files differ only in the correlation id their openSheet gives its events.
    private OpenedSheet OpenSheet(string correlationId)
    {
        OpenedSheet sheet = new OpenedSheet(correlationId);
        _opened.Add(sheet);
        return sheet;
    }

    // Node's HOLD spread with the patron, { ...HOLD, patronId }, and with one more field of the event.
    private static Dictionary<string, object?> HoldPayload(PatronId patron)
    {
        return new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["bookId"] = Copy.Value,
            ["libraryBranchId"] = "branch-1",
            ["patronId"] = patron.Value,
        };
    }

    private static Dictionary<string, object?> HoldPayload(PatronId patron, string field, object? value)
    {
        Dictionary<string, object?> payload = HoldPayload(patron);
        payload[field] = value;
        return payload;
    }

    // Node's openSheet: the lending app over a fresh database, publishing as the patron component and
    // dispatching until nothing is due.
    private sealed class OpenedSheet : IDisposable
    {
        private readonly LendingDatabase _opened;
        private readonly FakeClock _clock = new FakeClock(1_000_000);
        private readonly CountingIds _ids = new CountingIds();
        private readonly Dispatcher _dispatcher;
        private readonly Publisher _publishAsPatron;
        private readonly string _correlationId;

        public OpenedSheet(string correlationId)
        {
            _correlationId = correlationId;
            _opened = LendingDatabase.OpenLending(":memory:");
            Bus bus = Buses.CreateBus(new BusOptions(
                new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = _opened.Ports }));
            Lending = LendingModule.CreateLending(new LendingDependencies(_opened, bus, _clock, _ids));
            bus.Seal();
            _dispatcher = Dispatchers.CreateDispatcher(new DispatcherOptions(bus, _clock, 5));
            _publishAsPatron = bus.PublisherFor("lending", "patron");
        }

        public LendingFacade Lending { get; }

        public void Publish(string type, Dictionary<string, object?> payload)
        {
            // Node's String(payload['patronId']): every event these tests publish names its patron.
            string aggregateId = (string)payload["patronId"]!;
            _opened.Ports.Transaction.Run(() => _publishAsPatron(Events.NewEvent(
                type,
                aggregateId,
                payload,
                _ids.Next(),
                _clock.Now(),
                _correlationId,
                null)));
            while (_dispatcher.DispatchOnce() > 0)
            {
            }

            // Review S-1: a handler that throws leaves its row unsent; "nothing changed" must not pass then.
            Assert.AreEqual(0, _opened.Ports.Outbox.Due(9007199254740991).Count);
        }

        public void Dispose()
        {
            _opened.Dispose();
        }
    }
}
