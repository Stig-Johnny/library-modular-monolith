using BookId = Library.Catalogue.BookId;
using Library.Commons;

namespace Library.Lending.Book;

internal interface Books
{
    LendingBook? Find(BookId bookId);

    void Insert(LendingBook book);

    void Save(LendingBook book, long expectedVersion);
}

internal sealed record ApplicationPorts(
    Books Books,
    Publisher Publish,
    Clock Clock,
    IdGenerator Ids);
