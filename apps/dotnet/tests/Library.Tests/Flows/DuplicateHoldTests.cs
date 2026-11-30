using Library.Lending.DailySheet;
using Library.Lending.Patron;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static Library.Tests.Support.TestIds;
using static Library.Tests.Support.TestTime;
using BookId = Library.Catalogue.BookId;

namespace Library.Tests.Flows;

// Flow: docs/architecture/flows/duplicate-hold.md. The lead's tests for P9-5 (D35), ported from
// apps/node/test/flows/duplicate-hold.test.ts with the same names and values. Final state only (J06).
// Two patrons place a hold while nothing is delivered, so both decisions see the copy as available: a
// duplicate without a race (verification README, "Concurrency: two different tests", test 1).
[TestClass]
public sealed class DuplicateHoldTests : LibraryFlowTest
{
    [TestMethod(DisplayName = "S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled")]
    public void S18S19F2AfterAStaleViewDuplicateAHoldsTheBookBHoldsNothingAndTheSheetShowsAActiveAndBCanceled()
    {
        (LibraryApp library, FakeClock clock) = OpenTestLibrary();
        BookId copy = AddCopy(library, "0321125215", "Circulating", "branch-1");
        library.Drain();
        PatronId first = library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;
        PatronId second = library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;

        Assert.IsTrue(library.Lending.PlaceOnHold(new PlaceOnHoldInput(first, copy, 3)).IsOk, "first hold");
        Assert.IsTrue(library.Lending.PlaceOnHold(new PlaceOnHoldInput(second, copy, 3)).IsOk, "second hold");
        library.Drain();

        long till = clock.Now() + 3 * Day;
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
