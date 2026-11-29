using Library.Catalogue;
using Library.Commons;
using Library.Lending.Patron;

namespace Library.Lending.DailySheet;

// sheet.ts: the two status vocabularies and the rows the daily sheet stores. A branded status is a
// record so the value equals another one with the same text, without an enum (the port has none).
public sealed record HoldStatus
{
    private HoldStatus(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static HoldStatus Active { get; } = new HoldStatus("Active");

    public static HoldStatus Canceled { get; } = new HoldStatus("Canceled");

    public static HoldStatus Expired { get; } = new HoldStatus("Expired");

    public static HoldStatus CheckedOut { get; } = new HoldStatus("CheckedOut");

    public static HoldStatus Parse(string status)
    {
        if (status == Active.Value) return Active;
        if (status == Canceled.Value) return Canceled;
        if (status == Expired.Value) return Expired;
        if (status == CheckedOut.Value) return CheckedOut;
        throw new RowShapeError("status", "a hold status", status, false);
    }

    public override string ToString() => Value;
}

public sealed record CheckoutStatus
{
    private CheckoutStatus(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static CheckoutStatus CheckedOut { get; } = new CheckoutStatus("CheckedOut");

    public static CheckoutStatus Returned { get; } = new CheckoutStatus("Returned");

    public static CheckoutStatus Overdue { get; } = new CheckoutStatus("Overdue");

    public static CheckoutStatus Parse(string status)
    {
        if (status == CheckedOut.Value) return CheckedOut;
        if (status == Returned.Value) return Returned;
        if (status == Overdue.Value) return Overdue;
        throw new RowShapeError("status", "a checkout status", status, false);
    }

    public override string ToString() => Value;
}

public sealed record SheetHold(
    BookId BookId,
    PatronId PatronId,
    LibraryBranchId LibraryBranchId,
    long? Till,
    HoldStatus Status);

public sealed record SheetCheckout(
    BookId BookId,
    PatronId PatronId,
    LibraryBranchId LibraryBranchId,
    CheckoutStatus Status);
