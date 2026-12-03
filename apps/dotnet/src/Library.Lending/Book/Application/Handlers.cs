using BookId = Library.Catalogue.BookId;
using Library.Commons;
using BookAndPatron = Library.Lending.Patron.BookAndPatron;
using BookPlacedOnHold = Library.Lending.Patron.BookPlacedOnHold;
using PatronEventFields = Library.Lending.Patron.PatronEventFields;
using PatronId = Library.Lending.Patron.PatronId;

namespace Library.Lending.Book;

// handlers.ts: the book follows the patron's events; a transition that changes nothing is not saved.
internal static class BookHandlers
{
    // The application layer names only its port; the lending root wires the adapter, as Node's
    // book/index.ts does.
    public static void Register(Books books, Bus bus, Clock clock, IdGenerator ids)
    {
        ApplicationPorts ports = new ApplicationPorts(
            books,
            bus.PublisherFor("lending", "book"),
            clock,
            ids);

        bus.Subscribe(
            new HandlerRegistration("book.on-instance-added", "lending", "book", "BookInstanceAddedToCatalogue"),
            @event => OnBookInstanceAdded(@event, ports));
        bus.Subscribe(
            new HandlerRegistration("book.on-placed-on-hold", "lending", "book", "BookPlacedOnHold"),
            @event => OnBookPlacedOnHold(@event, ports));
        bus.Subscribe(
            new HandlerRegistration("book.on-hold-canceled", "lending", "book", "BookHoldCanceled"),
            @event => OnBookHoldCanceled(@event, ports));
        bus.Subscribe(
            new HandlerRegistration("book.on-checked-out", "lending", "book", "BookCheckedOut"),
            @event => OnBookCheckedOut(@event, ports));
        bus.Subscribe(
            new HandlerRegistration("book.on-returned", "lending", "book", "BookReturned"),
            @event => OnBookReturned(@event, ports));
        bus.Subscribe(
            new HandlerRegistration("book.on-hold-expired", "lending", "book", "BookHoldExpired"),
            @event => OnBookHoldExpired(@event, ports));
    }

    private static void ApplyToBook(
        ApplicationPorts ports,
        BookId bookId,
        Func<LendingBook, LendingBook> change)
    {
        LendingBook? book = ports.Books.Find(bookId);
        if (book is null) return;
        LendingBook changed = change(book);
        if (!ReferenceEquals(changed, book)) ports.Books.Save(changed, book.Version);
    }

    private static void OnBookInstanceAdded(DomainEvent @event, ApplicationPorts ports)
    {
        BookInstanceAdded added = BookEventFields.ParseBookInstanceAdded(@event);
        ports.Books.Insert(LendingBook.NewAvailableBook(
            added.BookId,
            added.BookType,
            added.LibraryBranchId));
    }

    private static void OnBookPlacedOnHold(DomainEvent @event, ApplicationPorts ports)
    {
        BookPlacedOnHold placed = PatronEventFields.ParseBookPlacedOnHold(@event);
        ApplyToBook(ports, placed.BookId, book =>
        {
            // S18: a hold by another patron identifies the first holder; the book stays with them.
            if (LendingBook.IsOnHoldByAnotherPatron(book, placed.PatronId))
            {
                BookOnHold onHold = (BookOnHold)book;
                ports.Publish(Events.NewEvent(
                    "BookDuplicateHoldFound",
                    book.BookId.Value,
                    new Dictionary<string, object?>(StringComparer.Ordinal)
                    {
                        ["bookId"] = book.BookId.Value,
                        ["firstPatronId"] = onHold.ByPatron.Value,
                        ["secondPatronId"] = placed.PatronId.Value,
                        ["libraryBranchId"] = book.LibraryBranchId.Value,
                    },
                    ports.Ids.Next(),
                    ports.Clock.Now(),
                    @event.CorrelationId,
                    @event.EventId));
                return book;
            }

            return LendingBook.PlaceOnHold(book, placed.PatronId, placed.Till);
        });
    }

    private static void ApplyPatronChange(
        DomainEvent @event,
        ApplicationPorts ports,
        Func<LendingBook, PatronId, LendingBook> change)
    {
        BookAndPatron parsed = PatronEventFields.ParseBookAndPatron(@event);
        ApplyToBook(ports, parsed.BookId, book => change(book, parsed.PatronId));
    }

    private static void OnBookHoldCanceled(DomainEvent @event, ApplicationPorts ports)
    {
        ApplyPatronChange(@event, ports, LendingBook.ReleaseHold);
    }

    private static void OnBookHoldExpired(DomainEvent @event, ApplicationPorts ports)
    {
        ApplyPatronChange(@event, ports, LendingBook.ReleaseHold);
    }

    private static void OnBookCheckedOut(DomainEvent @event, ApplicationPorts ports)
    {
        ApplyPatronChange(@event, ports, LendingBook.CheckOut);
    }

    private static void OnBookReturned(DomainEvent @event, ApplicationPorts ports)
    {
        ApplyPatronChange(@event, ports, LendingBook.ReturnBook);
    }
}
