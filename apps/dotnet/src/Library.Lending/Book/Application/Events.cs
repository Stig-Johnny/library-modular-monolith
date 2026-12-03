using BookId = Library.Catalogue.BookId;
using BookType = Library.Catalogue.BookType;
using Library.Commons;

namespace Library.Lending.Book;

internal sealed record BookInstanceAdded(
    BookId BookId,
    BookType BookType,
    LibraryBranchId LibraryBranchId);

internal static class BookEventFields
{
    public static BookInstanceAdded ParseBookInstanceAdded(DomainEvent @event)
    {
        return new BookInstanceAdded(
            Events.EventField(@event, "bookId", BookId.Of),
            Events.EventField(@event, "bookType", BookType.Of),
            Events.EventField(@event, "libraryBranchId", LibraryBranchId.Of));
    }
}
