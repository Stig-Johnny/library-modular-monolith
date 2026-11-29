using Library.Catalogue;
using Library.Commons;
using Library.Lending.Book;

namespace Library.Lending.Patron;

// patron.ts: the patron aggregate. A changed policy result is a new record; an unchanged one is the
// same instance, so the adapter's caller knows there is nothing to save.
public sealed record PatronType
{
    private PatronType(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static PatronType Regular { get; } = new PatronType("Regular");

    public static PatronType Researcher { get; } = new PatronType("Researcher");

    public static Result<PatronType, ValidationError> Of(string input)
    {
        string trimmed = input.Trim();
        if (trimmed == Regular.Value) return Result<PatronType, ValidationError>.Ok(Regular);
        if (trimmed == Researcher.Value) return Result<PatronType, ValidationError>.Ok(Researcher);
        return Result<PatronType, ValidationError>.Err(
            new ValidationError("patronType", "patronType must be Regular or Researcher"));
    }

    public override string ToString() => Value;
}

// The two fields a hold and an overdue checkout share with the daily sheet's rows.
public sealed record Hold(BookId BookId, LibraryBranchId LibraryBranchId, long? Till);

public sealed record OverdueCheckout(BookId BookId, LibraryBranchId LibraryBranchId);

public sealed record HoldPlacement(LendingPatron Patron, bool ReachedMaximumHolds);

public sealed record CancelledHold(LendingPatron Patron, Hold Hold);

public sealed record LendingPatron(
    PatronId PatronId,
    PatronType PatronType,
    IReadOnlyList<Hold> Holds,
    IReadOnlyList<OverdueCheckout> OverdueCheckouts,
    long Version)
{
    public const int MaximumHolds = 5;

    public static LendingPatron Create(PatronId patronId, PatronType patronType)
    {
        return new LendingPatron(
            patronId,
            patronType,
            Array.Empty<Hold>(),
            Array.Empty<OverdueCheckout>(),
            0);
    }

    // The policies run in the Node port's order: restricted, overdue, maximum, duplicate, open ended.
    public static Result<HoldPlacement, HoldRejection> PlaceOnHold(
        LendingPatron patron,
        BookForHold book,
        long? till)
    {
        if (patron.PatronType == PatronType.Regular && book.BookType == BookType.Restricted)
        {
            return Result<HoldPlacement, HoldRejection>.Err(
                new HoldRejection("Regular patrons cannot hold restricted books"));
        }

        int overdueAtBranch = 0;
        foreach (OverdueCheckout overdue in patron.OverdueCheckouts)
        {
            if (overdue.LibraryBranchId == book.LibraryBranchId) overdueAtBranch += 1;
        }

        if (overdueAtBranch >= 2)
        {
            return Result<HoldPlacement, HoldRejection>.Err(
                new HoldRejection("cannot place on hold when there are overdue checkouts"));
        }

        if (patron.Holds.Count >= MaximumHolds)
        {
            return Result<HoldPlacement, HoldRejection>.Err(
                new HoldRejection("patron cannot hold more books"));
        }

        foreach (Hold hold in patron.Holds)
        {
            if (hold.BookId == book.BookId)
            {
                return Result<HoldPlacement, HoldRejection>.Err(
                    new HoldRejection("patron already holds this book"));
            }
        }

        if (till is null && patron.PatronType == PatronType.Regular)
        {
            return Result<HoldPlacement, HoldRejection>.Err(
                new HoldRejection("regular patron cannot place open ended holds"));
        }

        List<Hold> holds = new List<Hold>(patron.Holds);
        holds.Add(new Hold(book.BookId, book.LibraryBranchId, till));
        LendingPatron updated = patron with { Holds = holds, Version = patron.Version + 1 };
        bool reached = updated.PatronType == PatronType.Regular && holds.Count == MaximumHolds;
        return Result<HoldPlacement, HoldRejection>.Ok(new HoldPlacement(updated, reached));
    }

    // S19: the duplicate-hold compensation removes only the second patron's hold, and only if present.
    public static CancelledHold? CancelHold(LendingPatron patron, BookId bookId)
    {
        List<Hold> holds = new List<Hold>();
        Hold? removed = null;
        foreach (Hold hold in patron.Holds)
        {
            if (removed is null && hold.BookId == bookId)
            {
                removed = hold;
            }
            else
            {
                holds.Add(hold);
            }
        }

        if (removed is null) return null;
        LendingPatron updated = patron with { Holds = holds, Version = patron.Version + 1 };
        return new CancelledHold(updated, removed);
    }
}
