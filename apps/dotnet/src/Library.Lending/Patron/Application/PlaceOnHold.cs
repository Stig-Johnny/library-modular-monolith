using System.Globalization;
using Library.Commons;

namespace Library.Lending.Patron;

// place-on-hold.ts: take the correlation id, validate the end, find the patron and an available copy,
// apply the patron's policies, then store and announce. A rejection that names the copy publishes
// BookHoldFailed.
internal static class PlaceOnHoldUseCase
{
    private const long Day = 86_400_000;

    // Node's MAXIMUM_HOLD_DAYS: without a bound a request for millions of days makes Till an unsafe
    // integer that every later read of the patron refuses (J07-3 review R1).
    private const int MaximumHoldDays = 365;

    public static Result<BookPlacedOnHold, PlaceOnHoldRejection> Run(
        PlaceOnHoldInput input,
        ApplicationPorts ports)
    {
        // Node takes the command's correlation id before it validates anything (place-on-hold.ts:47).
        string correlationId = ports.Ids.Next();
        if (input.HoldDays is double holdDays && !IsWholeNumberOfDays(holdDays))
        {
            return Rejected();
        }

        LendingPatron? patron = ports.Patrons.Find(input.PatronId);
        if (patron is null)
        {
            return Result<BookPlacedOnHold, PlaceOnHoldRejection>.Err(
                new HoldRejection("patron not found"));
        }

        BookForHold? book = ports.FindAvailableBook(input.BookId);
        if (book is null)
        {
            PatronPublish.BookHoldFailed(
                ports,
                new BookHoldFailed(
                    patron.PatronId,
                    input.BookId,
                    null,
                    "book is not available"),
                correlationId);
            return Result<BookPlacedOnHold, PlaceOnHoldRejection>.Err(
                new HoldRejection("book is not available"));
        }

        // Node computes the end after the book check (place-on-hold.ts:81-84).
        long? till = null;
        if (input.HoldDays is double days)
        {
            long now = ports.Clock.Now();
            if (days > (Events.MaxSafeInteger - now) / Day)
            {
                return Rejected();
            }

            till = now + (long)days * Day;
        }

        Result<HoldPlacement, HoldRejection> placed = LendingPatron.PlaceOnHold(patron, book, till);
        if (!placed.IsOk)
        {
            PatronPublish.BookHoldFailed(
                ports,
                new BookHoldFailed(
                    patron.PatronId,
                    book.BookId,
                    book.LibraryBranchId,
                    placed.Error.Reason),
                correlationId);
            return Result<BookPlacedOnHold, PlaceOnHoldRejection>.Err(placed.Error);
        }

        HoldPlacement placement = placed.Value;
        ports.Patrons.Save(placement.Patron, patron.Version);
        PatronPublish.BookPlacedOnHold(ports, placement.BookPlacedOnHold, correlationId);
        if (placement.MaximumNumberOfHoldsReached is MaximumNumberOfHoldsReached maximum)
        {
            PatronPublish.MaximumNumberOfHoldsReached(ports, maximum, correlationId);
        }

        return Result<BookPlacedOnHold, PlaceOnHoldRejection>.Ok(placement.BookPlacedOnHold);
    }

    private static Result<BookPlacedOnHold, PlaceOnHoldRejection> Rejected()
    {
        return Result<BookPlacedOnHold, PlaceOnHoldRejection>.Err(
            new RejectedHoldInput(new ValidationError(
                "holdDays",
                "holdDays must be a whole number from 1 to " + MaximumHoldDays.ToString(CultureInfo.InvariantCulture))));
    }

    private static bool IsWholeNumberOfDays(double value)
    {
        if (double.IsNaN(value) || double.IsInfinity(value)) return false;
        if (value < 1) return false;
        if (value > MaximumHoldDays) return false;
        return Math.Floor(value) == value;
    }
}
