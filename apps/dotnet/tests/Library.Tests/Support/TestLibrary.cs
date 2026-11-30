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
// modules wired by the composition root, in memory, with a fake clock and predictable ids. Node's type
// Library is LibraryApp in C#: the name Library already means the namespace.
public abstract class LibraryFlowTest
{
    private readonly List<LibraryApp> _opened = new List<LibraryApp>();

    // Node closes the library at the end of each test; here every opened library is closed even when
    // the test fails.
    [TestCleanup]
    public void CloseLibraries()
    {
        foreach (LibraryApp opened in _opened) opened.Dispose();
    }

    protected (LibraryApp Library, FakeClock Clock) OpenTestLibrary()
    {
        FakeClock clock = new FakeClock(1_000_000);
        LibraryApp library = LibraryMain.CreateLibrary(
            new LibraryDependencies(":memory:", ":memory:", clock, new CountingIds()));
        _opened.Add(library);
        return (library, clock);
    }

    // Catalogue a book and one copy of it; returns the copy's id.
    protected static BookId AddCopy(LibraryApp library, string isbn, string bookType, string libraryBranchId)
    {
        Result<CatalogueBook, ValidationError> book = library.Catalogue.AddBook(
            new AddBookInput(isbn, "Domain-Driven Design", "Eric Evans"));
        Assert.IsTrue(book.IsOk, "the book must be added");
        Result<BookInstance, AddBookInstanceRejection> instance = library.Catalogue.AddBookInstance(
            new AddBookInstanceInput(isbn, bookType, libraryBranchId));
        Assert.IsTrue(instance.IsOk, "the copy must be added");
        return instance.Value.Id;
    }
}
