using Library.Catalogue;
using Library.Commons;
using Library.Lending.Patron;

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
