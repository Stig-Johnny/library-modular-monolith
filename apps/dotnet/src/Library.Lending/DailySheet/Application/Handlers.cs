using Library.Commons;
using BookAndPatron = Library.Lending.Patron.BookAndPatron;
using BookPatronAndBranch = Library.Lending.Patron.BookPatronAndBranch;
using BookPlacedOnHold = Library.Lending.Patron.BookPlacedOnHold;
using PatronEventFields = Library.Lending.Patron.PatronEventFields;

namespace Library.Lending.DailySheet;

// handlers.ts: the daily sheet follows the patron's events. Each transition is one-way, so a late event
// updates nothing; the adapter's SQL carries that rule.
internal static class DailysheetHandlers
{
    // The application layer names only its port; the lending root wires the adapter, as Node's
    // dailysheet/index.ts does.
    public static void Register(Sheet sheet, Bus bus)
    {
        ApplicationPorts ports = new ApplicationPorts(sheet);
        bus.Subscribe(
            new HandlerRegistration("dailysheet.on-placed-on-hold", "lending", "dailysheet", "BookPlacedOnHold"),
            @event => OnBookPlacedOnHold(@event, ports));
        bus.Subscribe(
            new HandlerRegistration("dailysheet.on-hold-canceled", "lending", "dailysheet", "BookHoldCanceled"),
            @event => ChangeHold(@event, ports, HoldStatus.Canceled));
        bus.Subscribe(
            new HandlerRegistration("dailysheet.on-hold-expired", "lending", "dailysheet", "BookHoldExpired"),
            @event => ChangeHold(@event, ports, HoldStatus.Expired));
        bus.Subscribe(
            new HandlerRegistration("dailysheet.on-checked-out", "lending", "dailysheet", "BookCheckedOut"),
            @event => OnBookCheckedOut(@event, ports));
        bus.Subscribe(
            new HandlerRegistration("dailysheet.on-returned", "lending", "dailysheet", "BookReturned"),
            @event => OnBookReturned(@event, ports));
        bus.Subscribe(
            new HandlerRegistration(
                "dailysheet.on-overdue-registered",
                "lending",
                "dailysheet",
                "OverdueCheckoutRegistered"),
            @event => OnOverdueCheckoutRegistered(@event, ports));
    }

    private static void OnBookPlacedOnHold(DomainEvent @event, ApplicationPorts ports)
    {
        BookPlacedOnHold placed = PatronEventFields.ParseBookPlacedOnHold(@event);
        ports.Sheet.SaveHold(new SheetHold(
            placed.BookId,
            placed.PatronId,
            placed.LibraryBranchId,
            placed.Till,
            HoldStatus.Active));
    }

    private static void ChangeHold(DomainEvent @event, ApplicationPorts ports, HoldStatus status)
    {
        BookAndPatron parsed = PatronEventFields.ParseBookAndPatron(@event);
        ports.Sheet.ChangeHoldStatus(parsed.BookId, parsed.PatronId, status);
    }

    private static void OnBookCheckedOut(DomainEvent @event, ApplicationPorts ports)
    {
        BookPatronAndBranch parsed = PatronEventFields.ParseBookPatronAndBranch(@event);
        ports.Sheet.ChangeHoldStatus(parsed.BookId, parsed.PatronId, HoldStatus.CheckedOut);
        ports.Sheet.SaveCheckout(new SheetCheckout(
            parsed.BookId,
            parsed.PatronId,
            parsed.LibraryBranchId,
            CheckoutStatus.CheckedOut));
    }

    private static void OnBookReturned(DomainEvent @event, ApplicationPorts ports)
    {
        BookAndPatron parsed = PatronEventFields.ParseBookAndPatron(@event);
        ports.Sheet.ChangeCheckoutStatus(parsed.BookId, parsed.PatronId, CheckoutStatus.Returned);
    }

    private static void OnOverdueCheckoutRegistered(DomainEvent @event, ApplicationPorts ports)
    {
        BookAndPatron parsed = PatronEventFields.ParseBookAndPatron(@event);
        ports.Sheet.ChangeCheckoutStatus(parsed.BookId, parsed.PatronId, CheckoutStatus.Overdue);
    }
}
