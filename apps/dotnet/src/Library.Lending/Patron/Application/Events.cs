using Library.Catalogue;
using Library.Commons;

namespace Library.Lending.Patron;

// The payload slices the book and daily-sheet components read. A missing field or a bad id is a
// MalformedEvent from the shared Event helper, not a silent default.
internal sealed record BookAndPatron(BookId BookId, PatronId PatronId);

internal sealed record BookPatronAndBranch(
    BookId BookId,
    PatronId PatronId,
    LibraryBranchId LibraryBranchId);

internal sealed record BookPlacedOnHoldFields(
    BookId BookId,
    PatronId PatronId,
    LibraryBranchId LibraryBranchId,
    long? Till);

internal static class PatronEventFields
{
    public static BookAndPatron ParseBookAndPatron(DomainEvent @event)
    {
        return new BookAndPatron(
            Events.EventField(@event, "bookId", BookId.Of),
            Events.EventField(@event, "patronId", PatronId.Of));
    }

    public static BookPatronAndBranch ParseBookPatronAndBranch(DomainEvent @event)
    {
        return new BookPatronAndBranch(
            Events.EventField(@event, "bookId", BookId.Of),
            Events.EventField(@event, "patronId", PatronId.Of),
            Events.EventField(@event, "libraryBranchId", LibraryBranchId.Of));
    }

    public static BookPlacedOnHoldFields ParseBookPlacedOnHold(DomainEvent @event)
    {
        return new BookPlacedOnHoldFields(
            Events.EventField(@event, "bookId", BookId.Of),
            Events.EventField(@event, "patronId", PatronId.Of),
            Events.EventField(@event, "libraryBranchId", LibraryBranchId.Of),
            Events.NullableIntegerField(@event, "till"));
    }
}
