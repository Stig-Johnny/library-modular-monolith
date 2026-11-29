using Library.Commons;
using Library.Lending.Book;

namespace Library.Lending.Patron;

// place-on-hold.ts: validate the end, find the patron and an available copy, apply the patron's
// policies, then store and announce. A rejection that names the copy publishes BookHoldFailed.
internal static class PlaceOnHoldUseCase
{
    private const long Day = 86_400_000;
    private const double MaxSafeInteger = 9007199254740991;

    public static Result<BookPlacedOnHold, PlaceOnHoldRejection> Run(
        PlaceOnHoldInput input,
        ApplicationPorts ports)
    {
        long? till = null;
        if (input.HoldDays is double holdDays)
        {
            if (!IsWholeNumberOfDays(holdDays))
            {
                return Result<BookPlacedOnHold, PlaceOnHoldRejection>.Err(
                    new RejectedHoldInput(new ValidationError(
                        "holdDays",
                        "holdDays must be a whole number of at least 1")));
            }

            till = ports.Clock.Now() + (long)holdDays * Day;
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
            ports.Publish(PatronPublish.BookHoldFailed(
                ports,
                patron.PatronId,
                input.BookId,
                null,
                "book is not available"));
            return Result<BookPlacedOnHold, PlaceOnHoldRejection>.Err(
                new HoldRejection("book is not available"));
        }

        Result<HoldPlacement, HoldRejection> placed = LendingPatron.PlaceOnHold(patron, book, till);
        if (!placed.IsOk)
        {
            ports.Publish(PatronPublish.BookHoldFailed(
                ports,
                patron.PatronId,
                book.BookId,
                book.LibraryBranchId.Value,
                placed.Error.Reason));
            return Result<BookPlacedOnHold, PlaceOnHoldRejection>.Err(placed.Error);
        }

        HoldPlacement placement = placed.Value;
        ports.Patrons.Save(placement.Patron, patron.Version);
        Hold hold = placement.Patron.Holds[placement.Patron.Holds.Count - 1];
        ports.Publish(PatronPublish.BookPlacedOnHold(ports, patron.PatronId, hold));
        if (placement.ReachedMaximumHolds)
        {
            ports.Publish(PatronPublish.MaximumNumberOfHoldsReached(
                ports,
                patron.PatronId,
                placement.Patron.Holds.Count));
        }

        return Result<BookPlacedOnHold, PlaceOnHoldRejection>.Ok(
            new BookPlacedOnHold(patron.PatronId, book.BookId, book.LibraryBranchId, till));
    }

    private static bool IsWholeNumberOfDays(double value)
    {
        if (double.IsNaN(value) || double.IsInfinity(value)) return false;
        if (value < 1) return false;
        if (value > MaxSafeInteger) return false;
        return Math.Floor(value) == value;
    }
}
