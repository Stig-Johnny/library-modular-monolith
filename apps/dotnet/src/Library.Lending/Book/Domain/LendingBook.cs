using BookId = Library.Catalogue.BookId;
using BookType = Library.Catalogue.BookType;
using Library.Commons;
using PatronId = Library.Lending.Patron.PatronId;

namespace Library.Lending.Book;

// book.ts: the book union. An unchanged transition returns the same instance, so the handler knows
// there is nothing to save.
internal abstract record LendingBook(
    BookId BookId,
    BookType BookType,
    LibraryBranchId LibraryBranchId,
    long Version)
{
    public abstract string State { get; }

    public static AvailableBook NewAvailableBook(
        BookId bookId,
        BookType bookType,
        LibraryBranchId libraryBranchId)
    {
        return new AvailableBook(bookId, bookType, libraryBranchId, 0);
    }

    public static LendingBook PlaceOnHold(LendingBook book, PatronId patronId, long? till)
    {
        if (book is not AvailableBook) return book;
        return new BookOnHold(
            book.BookId,
            book.BookType,
            book.LibraryBranchId,
            book.Version + 1,
            patronId,
            till);
    }

    // F2: cancel and expiry release a hold only for the patron who actually holds the book.
    public static LendingBook ReleaseHold(LendingBook book, PatronId patronId)
    {
        if (book is not BookOnHold onHold || onHold.ByPatron != patronId) return book;
        return AvailableAtNextVersion(book);
    }

    // S17: only the patron holding the copy may check it out.
    public static LendingBook CheckOut(LendingBook book, PatronId patronId)
    {
        if (book is not BookOnHold onHold || onHold.ByPatron != patronId) return book;
        return new CheckedOutBook(
            book.BookId,
            book.BookType,
            book.LibraryBranchId,
            book.Version + 1,
            patronId);
    }

    // S17/F2: only the patron holding the copy may return it.
    public static LendingBook ReturnBook(LendingBook book, PatronId patronId)
    {
        if (book is not CheckedOutBook checkedOut || checkedOut.ByPatron != patronId) return book;
        return AvailableAtNextVersion(book);
    }

    public static bool IsOnHoldByAnotherPatron(LendingBook book, PatronId patronId)
    {
        return book is BookOnHold onHold && onHold.ByPatron != patronId;
    }

    private static AvailableBook AvailableAtNextVersion(LendingBook book)
    {
        return new AvailableBook(
            book.BookId,
            book.BookType,
            book.LibraryBranchId,
            book.Version + 1);
    }
}

internal sealed record AvailableBook(
    BookId BookId,
    BookType BookType,
    LibraryBranchId LibraryBranchId,
    long Version) : LendingBook(BookId, BookType, LibraryBranchId, Version)
{
    public override string State => "Available";
}

internal sealed record BookOnHold(
    BookId BookId,
    BookType BookType,
    LibraryBranchId LibraryBranchId,
    long Version,
    PatronId ByPatron,
    long? Till) : LendingBook(BookId, BookType, LibraryBranchId, Version)
{
    public override string State => "OnHold";
}

internal sealed record CheckedOutBook(
    BookId BookId,
    BookType BookType,
    LibraryBranchId LibraryBranchId,
    long Version,
    PatronId ByPatron) : LendingBook(BookId, BookType, LibraryBranchId, Version)
{
    public override string State => "CheckedOut";
}
