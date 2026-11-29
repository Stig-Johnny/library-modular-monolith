using Library.Catalogue;
using Library.Commons;

namespace Library.Lending.Patron;

// patrons.ts: the adapter reads and writes only the patron owner's three tables through the
// capability. A stored value passes its own domain check on the way out.
public sealed class PatronsAdapter : Patrons
{
    private readonly OwnerSql _db;

    public PatronsAdapter(OwnerSql db)
    {
        _db = db;
    }

    public LendingPatron? Find(PatronId patronId)
    {
        IReadOnlyList<IReadOnlyDictionary<string, object?>> rows = _db.Sql(
            $"SELECT patron_id, patron_type, version FROM patrons WHERE patron_id = {patronId.Value}").Rows;
        if (rows.Count == 0) return null;

        IReadOnlyDictionary<string, object?> row = rows[0];
        List<Hold> holds = new List<Hold>();
        foreach (IReadOnlyDictionary<string, object?> holdRow in _db.Sql(
            $"SELECT book_id, library_branch_id, till FROM patron_holds WHERE patron_id = {patronId.Value}").Rows)
        {
            holds.Add(new Hold(
                Results.ValueOrThrow(BookId.Of(Rows.ReadText(holdRow, "book_id"))),
                Results.ValueOrThrow(LibraryBranchId.Of(Rows.ReadText(holdRow, "library_branch_id"))),
                Rows.ReadNullableInteger(holdRow, "till")));
        }

        List<OverdueCheckout> overdueCheckouts = new List<OverdueCheckout>();
        foreach (IReadOnlyDictionary<string, object?> overdueRow in _db.Sql(
            $"SELECT book_id, library_branch_id FROM patron_overdue_checkouts WHERE patron_id = {patronId.Value}").Rows)
        {
            overdueCheckouts.Add(new OverdueCheckout(
                Results.ValueOrThrow(BookId.Of(Rows.ReadText(overdueRow, "book_id"))),
                Results.ValueOrThrow(LibraryBranchId.Of(Rows.ReadText(overdueRow, "library_branch_id")))));
        }

        return new LendingPatron(
            Results.ValueOrThrow(PatronId.Of(Rows.ReadText(row, "patron_id"))),
            Results.ValueOrThrow(PatronType.Of(Rows.ReadText(row, "patron_type"))),
            holds,
            overdueCheckouts,
            Rows.ReadInteger(row, "version"));
    }

    public void Insert(LendingPatron patron)
    {
        _db.Sql(
            $"INSERT INTO patrons (patron_id, patron_type, version) VALUES ({patron.PatronId.Value}, {patron.PatronType.Value}, {patron.Version})");
        foreach (Hold hold in patron.Holds) InsertHold(patron.PatronId, hold);
        foreach (OverdueCheckout overdue in patron.OverdueCheckouts) InsertOverdue(patron.PatronId, overdue);
    }

    // S20/F10: the version the caller read is the write guard; no matching row means another writer won.
    public void Save(LendingPatron patron, long expectedVersion)
    {
        SqlResult result = _db.Sql(
            $"UPDATE patrons SET patron_type = {patron.PatronType.Value}, version = {patron.Version} WHERE patron_id = {patron.PatronId.Value} AND version = {expectedVersion}");
        if (result.Changes == 0)
        {
            throw new AggregateRootIsStale("Patron", patron.PatronId.Value);
        }

        _db.Sql($"DELETE FROM patron_holds WHERE patron_id = {patron.PatronId.Value}");
        _db.Sql($"DELETE FROM patron_overdue_checkouts WHERE patron_id = {patron.PatronId.Value}");
        foreach (Hold hold in patron.Holds) InsertHold(patron.PatronId, hold);
        foreach (OverdueCheckout overdue in patron.OverdueCheckouts) InsertOverdue(patron.PatronId, overdue);
    }

    private void InsertHold(PatronId patronId, Hold hold)
    {
        _db.Sql(
            $"INSERT INTO patron_holds (patron_id, book_id, library_branch_id, till) VALUES ({patronId.Value}, {hold.BookId.Value}, {hold.LibraryBranchId.Value}, {hold.Till})");
    }

    private void InsertOverdue(PatronId patronId, OverdueCheckout overdue)
    {
        _db.Sql(
            $"INSERT INTO patron_overdue_checkouts (patron_id, book_id, library_branch_id) VALUES ({patronId.Value}, {overdue.BookId.Value}, {overdue.LibraryBranchId.Value})");
    }
}
