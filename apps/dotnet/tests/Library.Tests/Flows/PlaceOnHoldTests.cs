using Library.Commons;
using Library.Lending.DailySheet;
using Library.Lending.Patron;
using Library.Lending.PatronProfile;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static Library.Tests.Support.TestIds;
using static Library.Tests.Support.TestTime;
using BookId = Library.Catalogue.BookId;

namespace Library.Tests.Flows;

// The HTTP handler records the first two arrows in place-on-hold.md. G5 checks the whole flow.
[TestClass]
public sealed class PlaceOnHoldTests : LibraryFlowTest
{
    [TestMethod(DisplayName = "S5/S16: a hold leaves the patron holding it, the book on hold by that patron, and the sheet showing it active")]
    public void S5S16AHoldLeavesThePatronHoldingItTheBookOnHoldByThatPatronAndTheSheetShowingItActive()
    {
        (LibraryApp library, FakeClock clock, _) = OpenTestLibrary(sharedFlowLogs: true);
        BookId copy = AddCopy(library, "0321125215", "Circulating", "branch-1");
        library.Drain();
        PatronId patronId = library.Lending.CreatePatron(new CreatePatronInput(PatronType.Regular)).PatronId;

        library.RecordFlow("place-on-hold");
        string body = "{\"bookId\":\"" + copy.Value + "\",\"libraryBranchId\":\"branch-1\",\"numberOfDays\":3}";
        HoldHttpResult placed = library.Lending.PlaceHttpHold(patronId.Value, body);
        Assert.AreEqual(200, placed.Status);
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
        (LibraryApp library, _, _) = OpenTestLibrary();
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
