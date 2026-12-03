using BookId = Library.Catalogue.BookId;
using BookType = Library.Catalogue.BookType;
using Library.Commons;
using BookForHold = Library.Lending.Patron.BookForHold;
using PatronId = Library.Lending.Patron.PatronId;

namespace Library.Lending.Book;

internal static class BookRows
{
    public static LendingBook FromRow(IReadOnlyDictionary<string, object?> row)
    {
        BookId bookId = Results.ValueOrThrow(BookId.Of(Rows.ReadText(row, "book_id")));
        BookType bookType = Results.ValueOrThrow(BookType.Of(Rows.ReadText(row, "book_type")));
        LibraryBranchId libraryBranchId = Results.ValueOrThrow(
            LibraryBranchId.Of(Rows.ReadText(row, "library_branch_id")));
        long version = Rows.ReadInteger(row, "version");
        string state = Rows.ReadText(row, "state");
        if (state == "OnHold")
        {
            PatronId byPatron = Results.ValueOrThrow(PatronId.Of(Rows.ReadText(row, "by_patron")));
            return new BookOnHold(
                bookId,
                bookType,
                libraryBranchId,
                version,
                byPatron,
                Rows.ReadNullableInteger(row, "till"));
        }

        if (state == "CheckedOut")
        {
            PatronId byPatron = Results.ValueOrThrow(PatronId.Of(Rows.ReadText(row, "by_patron")));
            return new CheckedOutBook(bookId, bookType, libraryBranchId, version, byPatron);
        }

        if (state != "Available") throw new RowShapeError("state", "a book state", state, false);
        return new AvailableBook(bookId, bookType, libraryBranchId, version);
    }

    public static string? ByPatronOf(LendingBook book)
    {
        if (book is BookOnHold onHold) return onHold.ByPatron.Value;
        if (book is CheckedOutBook checkedOut) return checkedOut.ByPatron.Value;
        return null;
    }

    public static long? TillOf(LendingBook book)
    {
        return book is BookOnHold onHold ? onHold.Till : null;
    }
}

// books.ts: reads and writes only the book owner's table through the capability.
internal sealed class BooksAdapter : Books
{
    private readonly OwnerSql _db;

    public BooksAdapter(OwnerSql db)
    {
        _db = db;
    }

    public LendingBook? Find(BookId bookId)
    {
        IReadOnlyList<IReadOnlyDictionary<string, object?>> rows = _db.Sql(
            $"SELECT book_id, book_type, library_branch_id, state, by_patron, till, version FROM books WHERE book_id = {bookId.Value}").Rows;
        if (rows.Count == 0) return null;
        return BookRows.FromRow(rows[0]);
    }

    public void Insert(LendingBook book)
    {
        _db.Sql(
            $"INSERT INTO books (book_id, book_type, library_branch_id, state, by_patron, till, version) VALUES ({book.BookId.Value}, {book.BookType.Value}, {book.LibraryBranchId.Value}, {book.State}, {BookRows.ByPatronOf(book)}, {BookRows.TillOf(book)}, {book.Version})");
    }

    // S20/F10: the old version is the write guard; no matching row means another writer won.
    public void Save(LendingBook book, long expectedVersion)
    {
        SqlResult result = _db.Sql(
            $"UPDATE books SET state = {book.State}, by_patron = {BookRows.ByPatronOf(book)}, till = {BookRows.TillOf(book)}, version = {book.Version} WHERE book_id = {book.BookId.Value} AND version = {expectedVersion}");
        if (result.Changes == 0)
        {
            throw new AggregateRootIsStale("Book", book.BookId.Value);
        }
    }
}

public interface BookQueries
{
    BookForHold? FindAvailableBook(BookId bookId);

    BookForHold? FindBookOnHold(BookId bookId, PatronId patronId);

    BookForHold? FindCheckedOutBook(BookId bookId, PatronId patronId);
}

internal sealed class BookQueriesAdapter : BookQueries
{
    private readonly BooksAdapter _books;

    public BookQueriesAdapter(OwnerSql db)
    {
        _books = new BooksAdapter(db);
    }

    public BookForHold? FindAvailableBook(BookId bookId)
    {
        LendingBook? book = _books.Find(bookId);
        return book is AvailableBook ? ViewOf(book) : null;
    }

    public BookForHold? FindBookOnHold(BookId bookId, PatronId patronId)
    {
        LendingBook? book = _books.Find(bookId);
        return book is BookOnHold onHold && onHold.ByPatron == patronId ? ViewOf(book) : null;
    }

    public BookForHold? FindCheckedOutBook(BookId bookId, PatronId patronId)
    {
        LendingBook? book = _books.Find(bookId);
        return book is CheckedOutBook checkedOut && checkedOut.ByPatron == patronId ? ViewOf(book) : null;
    }

    private static BookForHold ViewOf(LendingBook book)
    {
        return new BookForHold(book.BookId, book.BookType, book.LibraryBranchId);
    }
}
