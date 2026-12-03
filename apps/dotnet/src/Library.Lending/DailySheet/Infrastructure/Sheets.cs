using BookId = Library.Catalogue.BookId;
using Library.Commons;
using PatronId = Library.Lending.Patron.PatronId;

namespace Library.Lending.DailySheet;

// sheets.ts: the daily sheet's queries and the adapter that writes its two tables. The write's WHERE
// clause is the one-way rule: only an active hold or an open checkout may move.
public interface DailysheetQueries
{
    IReadOnlyList<SheetHold> SheetHolds();

    IReadOnlyList<SheetCheckout> SheetCheckouts();
}

internal sealed class SheetQueriesAdapter : DailysheetQueries
{
    private readonly OwnerSql _db;

    public SheetQueriesAdapter(OwnerSql db)
    {
        _db = db;
    }

    public IReadOnlyList<SheetHold> SheetHolds()
    {
        List<SheetHold> holds = new List<SheetHold>();
        foreach (IReadOnlyDictionary<string, object?> row in _db.Sql(
            $"SELECT book_id, patron_id, library_branch_id, till, status FROM dailysheet_holds ORDER BY book_id, patron_id").Rows)
        {
            (BookId bookId, PatronId patronId, LibraryBranchId libraryBranchId) = IdentityOf(row);
            holds.Add(new SheetHold(
                bookId,
                patronId,
                libraryBranchId,
                Rows.ReadNullableInteger(row, "till"),
                HoldStatusOf(row)));
        }

        return holds;
    }

    public IReadOnlyList<SheetCheckout> SheetCheckouts()
    {
        List<SheetCheckout> checkouts = new List<SheetCheckout>();
        foreach (IReadOnlyDictionary<string, object?> row in _db.Sql(
            $"SELECT book_id, patron_id, library_branch_id, status FROM dailysheet_checkouts ORDER BY book_id, patron_id").Rows)
        {
            (BookId bookId, PatronId patronId, LibraryBranchId libraryBranchId) = IdentityOf(row);
            checkouts.Add(new SheetCheckout(
                bookId,
                patronId,
                libraryBranchId,
                CheckoutStatusOf(row)));
        }

        return checkouts;
    }

    private static (BookId BookId, PatronId PatronId, LibraryBranchId LibraryBranchId) IdentityOf(
        IReadOnlyDictionary<string, object?> row)
    {
        return (
            Results.ValueOrThrow(BookId.Of(Rows.ReadText(row, "book_id"))),
            Results.ValueOrThrow(PatronId.Of(Rows.ReadText(row, "patron_id"))),
            Results.ValueOrThrow(LibraryBranchId.Of(Rows.ReadText(row, "library_branch_id"))));
    }

    private static HoldStatus HoldStatusOf(IReadOnlyDictionary<string, object?> row)
    {
        string status = Rows.ReadText(row, "status");
        if (status == HoldStatus.Active.Value) return HoldStatus.Active;
        if (status == HoldStatus.Canceled.Value) return HoldStatus.Canceled;
        if (status == HoldStatus.Expired.Value) return HoldStatus.Expired;
        if (status == HoldStatus.CheckedOut.Value) return HoldStatus.CheckedOut;
        throw new RowShapeError("status", "a hold status", status, false);
    }

    private static CheckoutStatus CheckoutStatusOf(IReadOnlyDictionary<string, object?> row)
    {
        string status = Rows.ReadText(row, "status");
        if (status == CheckoutStatus.CheckedOut.Value) return CheckoutStatus.CheckedOut;
        if (status == CheckoutStatus.Returned.Value) return CheckoutStatus.Returned;
        if (status == CheckoutStatus.Overdue.Value) return CheckoutStatus.Overdue;
        throw new RowShapeError("status", "a checkout status", status, false);
    }
}

internal sealed class SheetsAdapter : Sheet
{
    private readonly OwnerSql _db;

    public SheetsAdapter(OwnerSql db)
    {
        _db = db;
    }

    public void SaveHold(SheetHold hold)
    {
        _db.Sql(
            $"INSERT INTO dailysheet_holds (book_id, patron_id, library_branch_id, till, status) VALUES ({hold.BookId.Value}, {hold.PatronId.Value}, {hold.LibraryBranchId.Value}, {hold.Till}, {hold.Status.Value}) ON CONFLICT (book_id, patron_id) DO UPDATE SET library_branch_id = excluded.library_branch_id, till = excluded.till, status = excluded.status");
    }

    public void ChangeHoldStatus(BookId bookId, PatronId patronId, HoldStatus status)
    {
        _db.Sql(
            $"UPDATE dailysheet_holds SET status = {status.Value} WHERE book_id = {bookId.Value} AND patron_id = {patronId.Value} AND status = {HoldStatus.Active.Value}");
    }

    public void SaveCheckout(SheetCheckout checkout)
    {
        _db.Sql(
            $"INSERT INTO dailysheet_checkouts (book_id, patron_id, library_branch_id, status) VALUES ({checkout.BookId.Value}, {checkout.PatronId.Value}, {checkout.LibraryBranchId.Value}, {checkout.Status.Value}) ON CONFLICT (book_id, patron_id) DO UPDATE SET library_branch_id = excluded.library_branch_id, status = excluded.status");
    }

    public void ChangeCheckoutStatus(BookId bookId, PatronId patronId, CheckoutStatus status)
    {
        if (status == CheckoutStatus.Overdue)
        {
            _db.Sql(
                $"UPDATE dailysheet_checkouts SET status = {status.Value} WHERE book_id = {bookId.Value} AND patron_id = {patronId.Value} AND status = {CheckoutStatus.CheckedOut.Value}");
            return;
        }

        _db.Sql(
            $"UPDATE dailysheet_checkouts SET status = {status.Value} WHERE book_id = {bookId.Value} AND patron_id = {patronId.Value} AND status IN ({CheckoutStatus.CheckedOut.Value}, {CheckoutStatus.Overdue.Value})");
    }
}
