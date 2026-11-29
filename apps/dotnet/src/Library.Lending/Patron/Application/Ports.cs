using Library.Catalogue;
using Library.Commons;

namespace Library.Lending.Patron;

// ports.ts: the patron component talks to the outside only through these ports.
internal interface Patrons
{
    LendingPatron? Find(PatronId patronId);

    void Insert(LendingPatron patron);

    void Save(LendingPatron patron, long expectedVersion);
}

internal delegate BookForHold? FindAvailableBook(BookId bookId);

internal delegate BookForHold? FindBookOnHold(BookId bookId, PatronId patronId);

internal delegate BookForHold? FindCheckedOutBook(BookId bookId, PatronId patronId);

internal sealed record ApplicationPorts(
    Patrons Patrons,
    FindAvailableBook FindAvailableBook,
    Publisher Publish,
    Clock Clock,
    IdGenerator Ids);

public sealed record CreatePatronInput(PatronType PatronType);

public sealed record PlaceOnHoldInput(PatronId PatronId, BookId BookId, double? HoldDays);

public abstract record PlaceOnHoldRejection
{
    private protected PlaceOnHoldRejection()
    {
    }
}

public sealed record HoldRejection(string Reason) : PlaceOnHoldRejection;

public sealed record RejectedHoldInput(ValidationError Error) : PlaceOnHoldRejection;
