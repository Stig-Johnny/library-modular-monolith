using Library.Commons;
using Library.Lending;
using Library.Lending.DailySheet;
using Library.Lending.Patron;
using Library.Tests.Support;
using Microsoft.Data.Sqlite;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static Library.Tests.Support.TestIds;
using static Library.Tests.Support.TestTime;
using BookId = Library.Catalogue.BookId;

namespace Library.Tests.Flows;

// Flow: docs/architecture/flows/duplicate-hold.md. The lead's tests for P9-5 (D35), ported from
// apps/node/test/flows/duplicate-hold.test.ts with the same names and values. J07-4: the recorder logs the
// flow (G5) to the shared directory, and the flows step compares it with the diagram after all tests (D45;
// C# does not compare inline); the final state is asserted as well.
// Two patrons place a hold while nothing is delivered, so both decisions see the copy as available: a
// duplicate without a race (verification README, "Concurrency: two different tests", test 1).
[TestClass]
public sealed class DuplicateHoldTests : LibraryFlowTest
{
    [TestMethod(DisplayName = "S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled")]
    public void S18S19F2AfterAStaleViewDuplicateAHoldsTheBookBHoldsNothingAndTheSheetShowsAActiveAndBCanceled()
    {
        (LibraryApp library, FakeClock clock, _) = OpenTestLibrary(sharedFlowLogs: true);
        (BookId copy, PatronId first, PatronId second) = PrepareDuplicate(library);

        library.RecordFlow("duplicate-hold");
        PlaceBothHolds(library, copy, first, second);
        library.Drain();

        AssertCompensated(library, copy, first, second, clock.Now() + 3 * Day);
    }

    [TestMethod(DisplayName = "S25: a competing SQLite dispatcher gets busy and completes duplicate-hold compensation on retry")]
    public void CompetingDispatcherCompletesCompensationOnRetry()
    {
        (LibraryApp library, FakeClock clock, string dir) = OpenTestLibrary(fileBackedLending: true);
        (BookId copy, PatronId first, PatronId second) = PrepareDuplicate(library);
        PlaceBothHolds(library, copy, first, second);
        library.RecordFlow("competing-dispatch");

        using LendingDatabase lending = LendingDatabase.OpenLending(Path.Combine(dir, "lending.db"));
        Bus bus = Buses.CreateBus(new BusOptions(new Dictionary<string, ModulePorts> { ["lending"] = lending.Ports }));
        CompetingIds ids = new CompetingIds(library);
        LendingModule.CreateLending(new LendingDependencies(lending, bus, clock, ids));
        bus.Seal();
        Dispatcher winner = Dispatchers.CreateDispatcher(new DispatcherOptions(bus, clock, 5));
        Assert.AreEqual(4, winner.DispatchOnce());
        Assert.AreEqual(5, ids.BusyCode);
        Assert.AreEqual(string.Empty, File.ReadAllText(FlowLogFile(dir, "competing-dispatch")));
        IReadOnlyList<OutboxRow> pending = lending.Ports.Outbox.Due(clock.Now());
        Assert.AreEqual(1, pending.Count);
        Assert.AreEqual("BookDuplicateHoldFound", pending[0].Event.Type);
        Assert.AreEqual(1, library.Lending.PatronHolds(second).Count);

        library.Drain();
        StringAssert.Contains(File.ReadAllText(FlowLogFile(dir, "competing-dispatch")), "BookDuplicateHoldFound");
        Assert.AreEqual(0, lending.Ports.Outbox.Due(clock.Now()).Count);
        AssertCompensated(library, copy, first, second, clock.Now() + 3 * Day);
    }

    // The book requests an event id inside the second hold's handler, while it owns the writer.
    private sealed class CompetingIds : IdGenerator
    {
        private readonly LibraryApp _contender;

        public CompetingIds(LibraryApp contender) => _contender = contender;

        public int? BusyCode { get; private set; }

        public string Next()
        {
            try { _contender.Drain(); }
            catch (SqliteException error) { BusyCode = error.SqliteErrorCode; }
            return "duplicate-publication";
        }
    }

    private static (BookId, PatronId, PatronId) PrepareDuplicate(LibraryApp library)
    {
        BookId copy = AddCopy(library, "0321125215", "Circulating", "branch-1");
        library.Drain();
        PatronId first = library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;
        PatronId second = library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;
        library.Drain();
        return (copy, first, second);
    }

    private static void PlaceBothHolds(LibraryApp library, BookId copy, PatronId first, PatronId second)
    {
        Assert.IsTrue(library.Lending.PlaceOnHold(new PlaceOnHoldInput(first, copy, 3)).IsOk, "first hold");
        Assert.IsTrue(library.Lending.PlaceOnHold(new PlaceOnHoldInput(second, copy, 3)).IsOk, "second hold");
    }

    private static void AssertCompensated(LibraryApp library, BookId copy, PatronId first, PatronId second, long till)
    {
        // The log has no patron identity, so B's whole publication before A's records the same as A's
        // before B's; this assertion (A holds the book) is what catches that swap (review F6).
        Assert.IsNotNull(library.Lending.FindBookOnHold(copy, first));

        Assert.IsNull(library.Lending.FindBookOnHold(copy, second));
        CollectionAssert.AreEqual(
            new Hold[] { new Hold(copy, BranchOf("branch-1"), till) },
            library.Lending.PatronHolds(first).ToArray());
        Assert.AreEqual(0, library.Lending.PatronHolds(second).Count);

        // Node sorts the expected rows by patron id, as the sheet's query orders them.
        List<SheetHold> expected = new List<SheetHold>
        {
            new SheetHold(copy, first, BranchOf("branch-1"), till, HoldStatus.Active),
            new SheetHold(copy, second, BranchOf("branch-1"), till, HoldStatus.Canceled),
        };
        expected.Sort((a, b) => string.CompareOrdinal(a.PatronId.Value, b.PatronId.Value));
        CollectionAssert.AreEqual(expected.ToArray(), library.Lending.SheetHolds().ToArray());
    }
}
