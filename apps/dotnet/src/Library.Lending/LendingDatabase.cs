using Library.Commons;

namespace Library.Lending;

// database.ts: the module's one factory opens its SQLite file, creates its nine tables, prepares the
// outbox and receipt statements and builds the ports. Only this file touches the database handle.
public sealed class LendingDatabase : IDisposable
{
    private readonly SqliteDatabase _database;

    private LendingDatabase(
        SqliteDatabase database,
        OwnerSql patron,
        OwnerSql book,
        OwnerSql dailysheet,
        ModulePorts ports)
    {
        _database = database;
        Patron = patron;
        Book = book;
        Dailysheet = dailysheet;
        Ports = ports;
    }

    internal OwnerSql Patron { get; }

    internal OwnerSql Book { get; }

    internal OwnerSql Dailysheet { get; }

    public ModulePorts Ports { get; }

    // Named OpenLending, not Open: the repository gate allows a member call named Open only in this file,
    // and the module's face (LendingModule.cs) calls it.
    internal static LendingDatabase OpenLending(string path, Manifest manifest)
    {
        SqliteDatabase database = SqliteDatabase.Open(path);

        // An Exec or Prepare that throws must not leak the open file.
        try
        {
            database.Exec("CREATE TABLE IF NOT EXISTS patrons (patron_id TEXT PRIMARY KEY, patron_type TEXT NOT NULL, version INTEGER NOT NULL)");
            database.Exec("CREATE TABLE IF NOT EXISTS patron_holds (patron_id TEXT NOT NULL, book_id TEXT NOT NULL, library_branch_id TEXT NOT NULL, till INTEGER NULL, PRIMARY KEY (patron_id, book_id))");
            database.Exec("CREATE TABLE IF NOT EXISTS patron_overdue_checkouts (patron_id TEXT NOT NULL, book_id TEXT NOT NULL, library_branch_id TEXT NOT NULL, PRIMARY KEY (patron_id, book_id))");
            database.Exec("CREATE TABLE IF NOT EXISTS books (book_id TEXT PRIMARY KEY, book_type TEXT NOT NULL, library_branch_id TEXT NOT NULL, state TEXT NOT NULL, by_patron TEXT NULL, till INTEGER NULL, version INTEGER NOT NULL)");
            database.Exec("CREATE TABLE IF NOT EXISTS dailysheet_holds (book_id TEXT NOT NULL, patron_id TEXT NOT NULL, library_branch_id TEXT NOT NULL, till INTEGER NULL, status TEXT NOT NULL, PRIMARY KEY (book_id, patron_id))");
            database.Exec("CREATE TABLE IF NOT EXISTS dailysheet_checkouts (book_id TEXT NOT NULL, patron_id TEXT NOT NULL, library_branch_id TEXT NOT NULL, status TEXT NOT NULL, PRIMARY KEY (book_id, patron_id))");
            database.Exec("CREATE TABLE IF NOT EXISTS lending_outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, aggregate_id TEXT NOT NULL, publisher_module TEXT NOT NULL, publisher_component TEXT NOT NULL, event_json TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, attempts_json TEXT NOT NULL DEFAULT '{}', next_json TEXT NOT NULL DEFAULT '{}', dead_json TEXT NOT NULL DEFAULT '{}')");
            database.Exec("CREATE TABLE IF NOT EXISTS lending_receipts (event_id TEXT NOT NULL, handler_id TEXT NOT NULL, PRIMARY KEY (event_id, handler_id))");
            database.Exec("CREATE TABLE IF NOT EXISTS lending_dead_letters (event_id TEXT NOT NULL, handler_id TEXT NOT NULL, error TEXT NOT NULL, PRIMARY KEY (event_id, handler_id))");

            OwnerSql patron = database.CreateOwnerSql(
                "patron",
                new string[] { "patrons", "patron_holds", "patron_overdue_checkouts" },
                Tables.All);
            OwnerSql book = database.CreateOwnerSql(
                "book",
                new string[] { "books" },
                Tables.All);
            OwnerSql dailysheet = database.CreateOwnerSql(
                "dailysheet",
                new string[] { "dailysheet_holds", "dailysheet_checkouts" },
                Tables.All);

            OutboxStore outbox = StatementStores.CreateStatementOutbox(
                new OutboxStatements(
                    Insert: database.Prepare("INSERT INTO lending_outbox (event_id, aggregate_id, publisher_module, publisher_component, event_json) VALUES (?1, ?2, ?3, ?4, ?5)"),
                    Unsent: database.Prepare("SELECT * FROM lending_outbox WHERE sent = 0 ORDER BY seq ASC"),
                    ByEventId: database.Prepare("SELECT * FROM lending_outbox WHERE event_id = ?1"),
                    MarkSent: database.Prepare("UPDATE lending_outbox SET sent = 1 WHERE event_id = ?1"),
                    SetDelivery: database.Prepare("UPDATE lending_outbox SET attempts_json = ?1, next_json = ?2, dead_json = ?3 WHERE event_id = ?4")),
                SqliteDatabase.IsConstraintError);

            ReceiptStore receipts = StatementStores.CreateStatementReceiptStore(
                new ReceiptStatements(
                    Has: database.Prepare("SELECT 1 FROM lending_receipts WHERE event_id = ?1 AND handler_id = ?2"),
                    Insert: database.Prepare("INSERT INTO lending_receipts (event_id, handler_id) VALUES (?1, ?2)")),
                SqliteDatabase.IsConstraintError);

            Transaction transaction = StatementStores.CreateControlledTransaction(database.Controls);

            ModulePorts ports = new ModulePortSet(manifest, outbox, receipts, transaction);
            return new LendingDatabase(database, patron, book, dailysheet, ports);
        }
        catch
        {
            database.Dispose();
            throw;
        }
    }

    public void Dispose()
    {
        _database.Dispose();
    }
}
