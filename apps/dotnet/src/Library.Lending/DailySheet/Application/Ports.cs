using BookId = Library.Catalogue.BookId;
using PatronId = Library.Lending.Patron.PatronId;

namespace Library.Lending.DailySheet;

// ports.ts: the daily sheet only stores rows; it has no clock and publishes nothing.
internal interface Sheet
{
    void SaveHold(SheetHold hold);

    void ChangeHoldStatus(BookId bookId, PatronId patronId, HoldStatus status);

    void SaveCheckout(SheetCheckout checkout);

    void ChangeCheckoutStatus(BookId bookId, PatronId patronId, CheckoutStatus status);
}

internal sealed record ApplicationPorts(Sheet Sheet);
