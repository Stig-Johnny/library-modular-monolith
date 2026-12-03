using BookId = Library.Catalogue.BookId;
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

internal sealed record ApplicationPorts(
    Patrons Patrons,
    FindAvailableBook FindAvailableBook,
    Publisher Publish,
    Clock Clock,
    IdGenerator Ids,
    FlowRecorder Recorder);

public sealed record CreatePatronInput(PatronType PatronType);

public sealed record PlaceOnHoldInput(PatronId PatronId, BookId BookId, double? HoldDays);

public sealed record RejectedHoldInput(ValidationError Error) : PlaceOnHoldRejection;
