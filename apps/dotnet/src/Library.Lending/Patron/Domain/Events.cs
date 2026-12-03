using BookId = Library.Catalogue.BookId;
using Library.Commons;

namespace Library.Lending.Patron;

// The values the facade returns: the fact a command produced, not the stored row.
public sealed record PatronCreated(PatronId PatronId, PatronType PatronType);

public sealed record BookPlacedOnHold(
    PatronId PatronId,
    BookId BookId,
    LibraryBranchId LibraryBranchId,
    long? Till);

internal sealed record MaximumNumberOfHoldsReached(PatronId PatronId, int NumberOfHolds);

// A missing book has no branch, so the failure carries the branch only when one is known.
internal sealed record BookHoldFailed(
    PatronId PatronId,
    BookId BookId,
    LibraryBranchId? LibraryBranchId,
    string Reason);
