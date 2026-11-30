using Library.Lending.DailySheet;
using Library.Lending.Patron;
using Library.Tests.Support;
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
        BookId copy = AddCopy(library, "0321125215", "Circulating", "branch-1");
        library.Drain();
        PatronId first = library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;
        PatronId second = library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;

        library.RecordFlow("duplicate-hold");
        Assert.IsTrue(library.Lending.PlaceOnHold(new PlaceOnHoldInput(first, copy, 3)).IsOk, "first hold");
        Assert.IsTrue(library.Lending.PlaceOnHold(new PlaceOnHoldInput(second, copy, 3)).IsOk, "second hold");
        library.Drain();

        // The log has no patron identity, so B's whole publication before A's records the same as A's
        // before B's; this assertion (A holds the book) is what catches that swap (review F6).
        Assert.IsNotNull(library.Lending.FindBookOnHold(copy, first));

        long till = clock.Now() + 3 * Day;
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
