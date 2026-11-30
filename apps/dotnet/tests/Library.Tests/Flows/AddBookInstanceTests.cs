using Library.Lending.Patron;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static Library.Tests.Support.TestIds;
using BookId = Library.Catalogue.BookId;
using BookType = Library.Catalogue.BookType;

namespace Library.Tests.Flows;

// Flow: docs/architecture/flows/add-book-instance.md. The lead's tests for P9-5 (D35), ported from
// apps/node/test/flows/add-book-instance.test.ts with the same names and values. J07-4: the recorder logs
// the flow (G5) to the shared directory, and the flows step compares it with the diagram after all tests
// (D45; C# does not compare inline); the final state is asserted as well.
[TestClass]
public sealed class AddBookInstanceTests : LibraryFlowTest
{
    [TestMethod(DisplayName = "S3/F6: a copy added to the catalogue becomes available in lending at the branch it was added to")]
    public void S3F6ACopyAddedToTheCatalogueBecomesAvailableInLendingAtTheBranchItWasAddedTo()
    {
        (LibraryApp library, _, _) = OpenTestLibrary(sharedFlowLogs: true);
        // AddBook is setup: the diagram starts at AddBookInstance.
        AddBook(library, "0321125215");

        library.RecordFlow("add-book-instance");
        BookId copy = AddInstance(library, "0321125215", "Restricted", "branch-7");
        library.Drain();

        Assert.AreEqual(
            new BookForHold(copy, BookType.Restricted, BranchOf("branch-7")),
            library.Lending.FindAvailableBook(copy));
    }

    [TestMethod(DisplayName = "Event delivery: a copy is not available in lending before its event is delivered")]
    public void EventDeliveryACopyIsNotAvailableInLendingBeforeItsEventIsDelivered()
    {
        (LibraryApp library, _, _) = OpenTestLibrary();
        BookId copy = AddCopy(library, "0321125215", "Circulating", "branch-1");

        Assert.IsNull(library.Lending.FindAvailableBook(copy));
    }
}
