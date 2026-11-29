using Library.Commons;

namespace Library.Catalogue;

// books.ts: the adapter reads and writes only catalogue's own tables through the owner's capability.
// Stored values pass their own domain checks on the way out, so corrupt data throws rather than leaks.
internal sealed class BooksAdapter : Books
{
    private readonly OwnerSql _db;

    public BooksAdapter(OwnerSql db)
    {
        _db = db;
    }

    public Book? FindByIsbn(Isbn isbn)
    {
        IReadOnlyList<IReadOnlyDictionary<string, object?>> rows = _db.Sql(
            $"SELECT id, isbn, title, author FROM catalogue_book WHERE isbn = {isbn.Value}").Rows;
        if (rows.Count == 0) return null;

        IReadOnlyDictionary<string, object?> row = rows[0];
        return new Book(
            Results.ValueOrThrow(BookId.Of(Rows.ReadText(row, "id"))),
            Results.ValueOrThrow(Isbn.Of(Rows.ReadText(row, "isbn"))),
            Results.ValueOrThrow(Results.TrimmedNonEmpty("title", Rows.ReadText(row, "title"))),
            Results.ValueOrThrow(Results.TrimmedNonEmpty("author", Rows.ReadText(row, "author"))));
    }

    public void AddBook(Book book)
    {
        _db.Sql(
            $"INSERT INTO catalogue_book (id, isbn, title, author) VALUES ({book.Id.Value}, {book.Isbn.Value}, {book.Title}, {book.Author})");
    }

    public void AddInstance(BookInstance instance)
    {
        _db.Sql(
            $"INSERT INTO catalogue_book_instance (id, isbn, book_type, library_branch_id) VALUES ({instance.Id.Value}, {instance.Isbn.Value}, {instance.BookType.Value}, {instance.LibraryBranchId.Value})");
    }
}
