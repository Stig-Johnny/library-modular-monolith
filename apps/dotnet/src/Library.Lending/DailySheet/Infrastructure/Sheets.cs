using Library.Catalogue;
using Library.Commons;
using Library.Lending.Patron;

namespace Library.Lending.DailySheet;

// sheets.ts: the daily sheet's queries and the adapter that writes its two tables. The write's WHERE
// clause is the one-way rule: only an active hold or an open checkout may move.
public interface DailysheetQueries
{
    IReadOnlyList<SheetHold> SheetHolds();

    IReadOnlyList<SheetCheckout> SheetCheckouts();
}

public sealed class SheetQueriesAdapter : DailysheetQueries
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
            $"SELECT book_id, patron_id, library_branch_id, till, status FROM dailysheet_holds").Rows)
        {
            holds.Add(new SheetHold(
                Results.ValueOrThrow(BookId.Of(Rows.ReadText(row, "book_id"))),
                Results.ValueOrThrow(PatronId.Of(Rows.ReadText(row, "patron_id"))),
                Results.ValueOrThrow(LibraryBranchId.Of(Rows.ReadText(row, "library_branch_id"))),
                Rows.ReadNullableInteger(row, "till"),
                HoldStatus.Parse(Rows.ReadText(row, "status"))));
        }

        return holds;
    }

    public IReadOnlyList<SheetCheckout> SheetCheckouts()
    {
        List<SheetCheckout> checkouts = new List<SheetCheckout>();
        foreach (IReadOnlyDictionary<string, object?> row in _db.Sql(
            $"SELECT book_id, patron_id, library_branch_id, status FROM dailysheet_checkouts").Rows)
        {
            checkouts.Add(new SheetCheckout(
                Results.ValueOrThrow(BookId.Of(Rows.ReadText(row, "book_id"))),
                Results.ValueOrThrow(PatronId.Of(Rows.ReadText(row, "patron_id"))),
                Results.ValueOrThrow(LibraryBranchId.Of(Rows.ReadText(row, "library_branch_id"))),
                CheckoutStatus.Parse(Rows.ReadText(row, "status"))));
        }

        return checkouts;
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
            $"INSERT OR REPLACE INTO dailysheet_holds (book_id, patron_id, library_branch_id, till, status) VALUES ({hold.BookId.Value}, {hold.PatronId.Value}, {hold.LibraryBranchId.Value}, {hold.Till}, {hold.Status.Value})");
    }

    public void ChangeHoldStatus(BookId bookId, PatronId patronId, HoldStatus status)
    {
        if (status != HoldStatus.Canceled
            && status != HoldStatus.Expired
            && status != HoldStatus.CheckedOut)
        {
            throw new InvalidOperationException("a hold moves only to Canceled, Expired or CheckedOut");
        }

        _db.Sql(
            $"UPDATE dailysheet_holds SET status = {status.Value} WHERE book_id = {bookId.Value} AND patron_id = {patronId.Value} AND status = {HoldStatus.Active.Value}");
    }

    public void SaveCheckout(SheetCheckout checkout)
    {
        _db.Sql(
            $"INSERT OR REPLACE INTO dailysheet_checkouts (book_id, patron_id, library_branch_id, status) VALUES ({checkout.BookId.Value}, {checkout.PatronId.Value}, {checkout.LibraryBranchId.Value}, {checkout.Status.Value})");
    }

    public void ChangeCheckoutStatus(BookId bookId, PatronId patronId, CheckoutStatus status)
    {
        if (status == CheckoutStatus.Overdue)
        {
            _db.Sql(
                $"UPDATE dailysheet_checkouts SET status = {status.Value} WHERE book_id = {bookId.Value} AND patron_id = {patronId.Value} AND status = {CheckoutStatus.CheckedOut.Value}");
            return;
        }

        if (status != CheckoutStatus.Returned)
        {
            throw new InvalidOperationException("a checkout moves only to Returned or Overdue");
        }

        _db.Sql(
            $"UPDATE dailysheet_checkouts SET status = {status.Value} WHERE book_id = {bookId.Value} AND patron_id = {patronId.Value} AND (status = {CheckoutStatus.CheckedOut.Value} OR status = {CheckoutStatus.Overdue.Value})");
    }
}
