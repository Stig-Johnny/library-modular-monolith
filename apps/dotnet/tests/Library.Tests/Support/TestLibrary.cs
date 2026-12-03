using Library.Commons;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using AddBookInput = Library.Catalogue.AddBookInput;
using AddBookInstanceInput = Library.Catalogue.AddBookInstanceInput;
using AddBookInstanceRejection = Library.Catalogue.AddBookInstanceRejection;
using BookId = Library.Catalogue.BookId;
using BookInstance = Library.Catalogue.BookInstance;
using CatalogueBook = Library.Catalogue.Book;

namespace Library.Tests.Support;

// The application half of the Node port's test/support/library.ts (its ids half is Library.cs): the whole
// application for the flow tests, both
// modules wired by the composition root, in memory, with a fake clock, predictable ids and a flow log
// directory. Node's type Library is LibraryApp in C#: the name Library already means the namespace.
// G5 (J07-4, D50): the app writes the flow logs through Library/Main.cs; a test only reads them, and this
// file alone may make and remove its private log directories (tools/verify/dotnet-tests.ts).
public abstract class LibraryFlowTest
{
    // Where the flow tests' logs go (J07-5, D45): one directory the runner and CI compare with the diagrams
    // after all tests (tools/verify/flows.ts --logs <it> --app dotnet=from-use-case), as Node's
    // SHARED_FLOW_LOGS. The app writes dotnet/<flow>.jsonl there; no test writes a file.
    private static readonly string SharedFlowLogs = Path.Combine(Path.GetTempPath(), "library-flow-logs");

    private readonly List<LibraryApp> _opened = new List<LibraryApp>();
    private readonly List<string> _privateFlowLogs = new List<string>();

    // Node closes the library at the end of each test; here every opened library is closed even when the
    // test fails, and then each private log directory is removed, as Node's test close() removes it.
    [TestCleanup]
    public void CloseLibraries()
    {
        try
        {
            foreach (LibraryApp opened in _opened) opened.Dispose();
        }
        finally
        {
            foreach (string directory in _privateFlowLogs) Directory.Delete(directory, true);
        }
    }

    // A flow test passes sharedFlowLogs: true so its log is kept for the compare step; every other test gets
    // a fresh directory of its own, removed at cleanup, so no test can read another test's log and no stray
    // recording reaches the compare step.
    protected (LibraryApp Library, FakeClock Clock, string FlowLogDirectory) OpenTestLibrary(
        bool sharedFlowLogs = false, bool fileBackedLending = false)
    {
        FakeClock clock = new FakeClock(1_000_000);
        string flowLogDirectory = SharedFlowLogs;
        if (!sharedFlowLogs)
        {
            flowLogDirectory = Directory.CreateTempSubdirectory("flow-log-").FullName;
            _privateFlowLogs.Add(flowLogDirectory);
        }

        string lendingDatabase = fileBackedLending ? Path.Combine(flowLogDirectory, "lending.db") : ":memory:";
        LibraryApp library = LibraryMain.CreateLibrary(
            new LibraryDependencies(":memory:", lendingDatabase, clock, new CountingIds(), flowLogDirectory));
        _opened.Add(library);
        return (library, clock, flowLogDirectory);
    }

    // Where RecordFlow writes a flow's C# log (docs/verification/README.md, G5).
    protected static string FlowLogFile(string flowLogDirectory, string flow)
    {
        return Path.Combine(flowLogDirectory, "dotnet", flow + ".jsonl");
    }

    // AddBook: catalogue a book, the setup before a copy of it can be added.
    protected static void AddBook(LibraryApp library, string isbn)
    {
        Result<CatalogueBook, ValidationError> book = library.Catalogue.AddBook(
            new AddBookInput(isbn, "Domain-Driven Design", "Eric Evans"));
        Assert.IsTrue(book.IsOk, "the book must be added");
    }

    // AddBookInstance: add one copy of a catalogued book; returns the copy's id.
    protected static BookId AddInstance(LibraryApp library, string isbn, string bookType, string libraryBranchId)
    {
        Result<BookInstance, AddBookInstanceRejection> instance = library.Catalogue.AddBookInstance(
            new AddBookInstanceInput(isbn, bookType, libraryBranchId));
        Assert.IsTrue(instance.IsOk, "the copy must be added");
        return instance.Value.Id;
    }

    // Catalogue a book and one copy of it; returns the copy's id.
    protected static BookId AddCopy(LibraryApp library, string isbn, string bookType, string libraryBranchId)
    {
        AddBook(library, isbn);
        return AddInstance(library, isbn, bookType, libraryBranchId);
    }
}
