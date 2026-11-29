using Library.Catalogue;
using Library.Commons;

namespace Library.Lending.Patron;

// The values the facade returns: the fact a command produced, not the stored row.
public sealed record PatronCreated(PatronId PatronId, PatronType PatronType);

public sealed record BookPlacedOnHold(
    PatronId PatronId,
    BookId BookId,
    LibraryBranchId LibraryBranchId,
    long? Till);
