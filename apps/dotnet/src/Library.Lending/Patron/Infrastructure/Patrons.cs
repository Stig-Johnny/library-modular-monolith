using BookId = Library.Catalogue.BookId;
using Library.Commons;

namespace Library.Lending.Patron;

// patrons.ts: the shared row helpers read and write the patron owner's two child tables. Both the
// aggregate adapter and the query adapter use them, so the ORDER BY book_id is in one place.
internal static class PatronRows
{
    public static List<Hold> HoldsOf(OwnerSql db, PatronId patronId)
    {
        List<Hold> holds = new List<Hold>();
        foreach (IReadOnlyDictionary<string, object?> row in db.Sql(
            $"SELECT book_id, library_branch_id, till FROM patron_holds WHERE patron_id = {patronId.Value} ORDER BY book_id").Rows)
        {
            holds.Add(new Hold(
                Results.ValueOrThrow(BookId.Of(Rows.ReadText(row, "book_id"))),
                Results.ValueOrThrow(LibraryBranchId.Of(Rows.ReadText(row, "library_branch_id"))),
                Rows.ReadNullableInteger(row, "till")));
        }

        return holds;
    }

    public static List<OverdueCheckout> OverdueCheckoutsOf(OwnerSql db, PatronId patronId)
    {
        List<OverdueCheckout> checkouts = new List<OverdueCheckout>();
        foreach (IReadOnlyDictionary<string, object?> row in db.Sql(
            $"SELECT book_id, library_branch_id FROM patron_overdue_checkouts WHERE patron_id = {patronId.Value} ORDER BY book_id").Rows)
        {
            checkouts.Add(new OverdueCheckout(
                Results.ValueOrThrow(BookId.Of(Rows.ReadText(row, "book_id"))),
                Results.ValueOrThrow(LibraryBranchId.Of(Rows.ReadText(row, "library_branch_id")))));
        }

        return checkouts;
    }

    public static void WriteHolds(OwnerSql db, PatronId patronId, IReadOnlyList<Hold> holds)
    {
        db.Sql($"DELETE FROM patron_holds WHERE patron_id = {patronId.Value}");
        foreach (Hold hold in holds)
        {
            db.Sql(
                $"INSERT INTO patron_holds (patron_id, book_id, library_branch_id, till) VALUES ({patronId.Value}, {hold.BookId.Value}, {hold.LibraryBranchId.Value}, {hold.Till})");
        }
    }

    public static void WriteOverdueCheckouts(
        OwnerSql db,
        PatronId patronId,
        IReadOnlyList<OverdueCheckout> checkouts)
    {
        db.Sql($"DELETE FROM patron_overdue_checkouts WHERE patron_id = {patronId.Value}");
        foreach (OverdueCheckout checkout in checkouts)
        {
            db.Sql(
                $"INSERT INTO patron_overdue_checkouts (patron_id, book_id, library_branch_id) VALUES ({patronId.Value}, {checkout.BookId.Value}, {checkout.LibraryBranchId.Value})");
        }
    }
}

// patrons.ts: the adapter reads and writes only the patron owner's three tables through the
// capability. A stored value passes its own domain check on the way out.
internal sealed class PatronsAdapter : Patrons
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
        return new LendingPatron(
            Results.ValueOrThrow(PatronId.Of(Rows.ReadText(row, "patron_id"))),
            Results.ValueOrThrow(PatronType.Of(Rows.ReadText(row, "patron_type"))),
            PatronRows.HoldsOf(_db, patronId),
            PatronRows.OverdueCheckoutsOf(_db, patronId),
            Rows.ReadInteger(row, "version"));
    }

    public void Insert(LendingPatron patron)
    {
        _db.Sql(
            $"INSERT INTO patrons (patron_id, patron_type, version) VALUES ({patron.PatronId.Value}, {patron.PatronType.Value}, {patron.Version})");
        PatronRows.WriteHolds(_db, patron.PatronId, patron.Holds);
        PatronRows.WriteOverdueCheckouts(_db, patron.PatronId, patron.OverdueCheckouts);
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

        PatronRows.WriteHolds(_db, patron.PatronId, patron.Holds);
        PatronRows.WriteOverdueCheckouts(_db, patron.PatronId, patron.OverdueCheckouts);
    }
}

public interface PatronQueries
{
    IReadOnlyList<Hold> PatronHolds(PatronId patronId);
}

internal sealed class PatronQueriesAdapter : PatronQueries
{
    private readonly OwnerSql _db;

    public PatronQueriesAdapter(OwnerSql db)
    {
        _db = db;
    }

    public IReadOnlyList<Hold> PatronHolds(PatronId patronId)
    {
        return PatronRows.HoldsOf(_db, patronId);
    }
}
