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
        DuplicateHoldFound found = PatronEventFields.ParseBookDuplicateHoldFound(@event);
        // G5: the policy issues CancelDuplicateHold to patron itself (duplicate-hold.md), even when it
        // then finds nothing to cancel; the dispatcher logged the delivery before this handler ran.
        ports.Recorder.Record(new FlowMessage("patron", "patron", "call", "CancelDuplicateHold", null));
        LendingPatron? patron = ports.Patrons.Find(found.SecondPatronId);
        if (patron is null) return;

        CancelledHold? cancelled = LendingPatron.CancelHold(patron, found.BookId);
        if (cancelled is null) return;

        ports.Patrons.Save(cancelled.Patron, patron.Version);
        PatronPublish.BookHoldCanceled(ports, cancelled, @event);
    }
}
