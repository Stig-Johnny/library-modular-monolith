using Library.Commons;
using Library.Lending.DailySheet;
using Library.Lending.Patron;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static Library.Tests.Support.TestIds;
using static Library.Tests.Support.TestTime;
using BookId = Library.Catalogue.BookId;

namespace Library.Tests.Flows;

// Flow: docs/architecture/flows/place-on-hold.md. The lead's tests for P9-5 (D35), ported from
// apps/node/test/flows/place-on-hold.test.ts with the same names and values. Final state only (J06).
[TestClass]
public sealed class PlaceOnHoldTests : LibraryFlowTest
{
    [TestMethod(DisplayName = "S5/S16: a hold leaves the patron holding it, the book on hold by that patron, and the sheet showing it active")]
    public void S5S16AHoldLeavesThePatronHoldingItTheBookOnHoldByThatPatronAndTheSheetShowingItActive()
    {
        (LibraryApp library, FakeClock clock) = OpenTestLibrary();
        BookId copy = AddCopy(library, "0321125215", "Circulating", "branch-1");
        library.Drain();
        PatronId patronId = library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;

        Result<BookPlacedOnHold, PlaceOnHoldRejection> placed =
            library.Lending.PlaceOnHold(new PlaceOnHoldInput(patronId, copy, 3));
        Assert.IsTrue(placed.IsOk, "expected the hold to be placed");
        library.Drain();

        long till = clock.Now() + 3 * Day;
        CollectionAssert.AreEqual(
            new Hold[] { new Hold(copy, BranchOf("branch-1"), till) },
            library.Lending.PatronHolds(patronId).ToArray());
        Assert.IsNotNull(library.Lending.FindBookOnHold(copy, patronId));
        Assert.IsNull(library.Lending.FindAvailableBook(copy));
        CollectionAssert.AreEqual(
            new SheetHold[] { new SheetHold(copy, patronId, BranchOf("branch-1"), till, HoldStatus.Active) },
            library.Lending.SheetHolds().ToArray());
    }

    [TestMethod(DisplayName = "S4/F1: a rejected hold changes no state anywhere")]
    public void S4F1ARejectedHoldChangesNoStateAnywhere()
    {
        (LibraryApp library, _) = OpenTestLibrary();
        BookId copy = AddCopy(library, "0321125215", "Restricted", "branch-1");
        library.Drain();
        PatronId patronId = library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;

        Result<BookPlacedOnHold, PlaceOnHoldRejection> placed =
            library.Lending.PlaceOnHold(new PlaceOnHoldInput(patronId, copy, 3));
        Assert.IsFalse(placed.IsOk, "expected a rejection");
        library.Drain();

        Assert.AreEqual(0, library.Lending.PatronHolds(patronId).Count);
        Assert.IsNotNull(library.Lending.FindAvailableBook(copy));
        Assert.AreEqual(0, library.Lending.SheetHolds().Count);
    }
}
