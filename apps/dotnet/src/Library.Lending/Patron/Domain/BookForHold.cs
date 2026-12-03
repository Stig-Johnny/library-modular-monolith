using BookId = Library.Catalogue.BookId;
using BookType = Library.Catalogue.BookType;
using Library.Commons;

namespace Library.Lending.Patron;

// patron.ts: the part of a book the patron's hold policy needs. The book component's queries
// hand this value back; it is the patron component's own view, not the lending book aggregate.
public sealed record BookForHold(
    BookId BookId,
    BookType BookType,
    LibraryBranchId LibraryBranchId);
