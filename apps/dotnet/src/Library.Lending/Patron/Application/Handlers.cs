using Library.Catalogue;
using Library.Commons;

namespace Library.Lending.Patron;

// handlers.ts: the patron's one subscription. A duplicate-hold notice makes the second patron's hold
// fail in compensation, so the second patron is notified with BookHoldCanceled.
internal static class PatronHandlers
{
    public static void Register(ApplicationPorts ports, Bus bus)
    {
        bus.Subscribe(
            new HandlerRegistration(
                "patron.on-duplicate-hold-found",
                "lending",
                "patron",
                "BookDuplicateHoldFound"),
            @event => OnBookDuplicateHoldFound(@event, ports));
    }

    private static void OnBookDuplicateHoldFound(DomainEvent @event, ApplicationPorts ports)
    {
        PatronId secondPatronId = Events.EventField(@event, "secondPatronId", PatronId.Of);
        BookId bookId = Events.EventField(@event, "bookId", BookId.Of);
        LendingPatron? patron = ports.Patrons.Find(secondPatronId);
        if (patron is null) return;

        CancelledHold? cancelled = LendingPatron.CancelHold(patron, bookId);
        if (cancelled is null) return;

        ports.Patrons.Save(cancelled.Patron, patron.Version);
        ports.Publish(PatronPublish.BookHoldCanceled(ports, cancelled, @event));
    }
}
