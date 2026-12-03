using Library.Commons;

namespace Library.Catalogue;

// database.ts: the module's one factory opens its SQLite file, creates its three tables, prepares the
// outbox statements and builds the ports. Only this file touches the database handle.
public sealed class CatalogueDatabase : IDisposable
{
    private readonly SqliteDatabase _database;

    private CatalogueDatabase(SqliteDatabase database, OwnerSql capability, ModulePorts ports)
    {
        _database = database;
        Capability = capability;
        Ports = ports;
    }

    internal OwnerSql Capability { get; }

    public ModulePorts Ports { get; }

    // Named OpenCatalogue, not Open: the repository gate allows a member call named Open only in this file,
    // and the module's face (CatalogueModule.cs) calls it.
    internal static CatalogueDatabase OpenCatalogue(string path, Manifest manifest)
    {
        SqliteDatabase database = SqliteDatabase.Open(path);

        // An Exec or Prepare that throws must not leak the open file.
        try
        {
            database.Exec("CREATE TABLE IF NOT EXISTS catalogue_book (id TEXT PRIMARY KEY, isbn TEXT NOT NULL UNIQUE, title TEXT NOT NULL, author TEXT NOT NULL)");
            database.Exec("CREATE TABLE IF NOT EXISTS catalogue_book_instance (id TEXT PRIMARY KEY, isbn TEXT NOT NULL, book_type TEXT NOT NULL, library_branch_id TEXT NOT NULL)");
            database.Exec("CREATE TABLE IF NOT EXISTS catalogue_outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, aggregate_id TEXT NOT NULL, publisher_module TEXT NOT NULL, publisher_component TEXT NOT NULL, event_json TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0, attempts_json TEXT NOT NULL DEFAULT '{}', next_json TEXT NOT NULL DEFAULT '{}', dead_json TEXT NOT NULL DEFAULT '{}')");

            OwnerSql capability = database.CreateOwnerSql(
                "catalogue",
                new string[] { "catalogue_book", "catalogue_book_instance", "catalogue_outbox" },
                Tables.All);

            OutboxStore outbox = StatementStores.CreateStatementOutbox(
                new OutboxStatements(
                    Insert: database.Prepare("INSERT INTO catalogue_outbox (event_id, aggregate_id, publisher_module, publisher_component, event_json) VALUES (?1, ?2, ?3, ?4, ?5)"),
                    Unsent: database.Prepare("SELECT * FROM catalogue_outbox WHERE sent = 0 ORDER BY seq ASC"),
                    ByEventId: database.Prepare("SELECT * FROM catalogue_outbox WHERE event_id = ?1"),
                    MarkSent: database.Prepare("UPDATE catalogue_outbox SET sent = 1 WHERE event_id = ?1"),
                    SetDelivery: database.Prepare("UPDATE catalogue_outbox SET attempts_json = ?1, next_json = ?2, dead_json = ?3 WHERE event_id = ?4")),
                SqliteDatabase.IsConstraintError);

            ReceiptStore receipts = StatementStores.CreateRefusingReceiptStore("catalogue");
            Transaction transaction = StatementStores.CreateControlledTransaction(database.Controls);

            ModulePorts ports = new CataloguePorts(manifest, outbox, receipts, transaction);
            return new CatalogueDatabase(database, capability, ports);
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

    private sealed class CataloguePorts : ModulePorts
    {
        public CataloguePorts(
            Manifest manifest,
            OutboxStore outbox,
            ReceiptStore receipts,
            Transaction transaction)
        {
            Manifest = manifest;
            Outbox = outbox;
            Receipts = receipts;
            Transaction = transaction;
        }

        public Manifest Manifest { get; }

        public OutboxStore Outbox { get; }

        public ReceiptStore Receipts { get; }

        public Transaction Transaction { get; }
    }
}
