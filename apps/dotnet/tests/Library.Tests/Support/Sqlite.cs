using Library.Commons;

namespace Library.Tests.Support;

// The C# form of the Node port's test/support/sqlite.ts: an in-memory database with an outbox (and,
// for the receipt contract, a receipt table) behind the commons adapters. The lending and catalogue
// databases inherit the same contracts in P9-3 and P9-4.
public sealed class SqliteTestDatabase : IDisposable
{
    private SqliteTestDatabase(SqliteDatabase database)
    {
        Database = database;
        Outbox = StatementStores.CreateStatementOutbox(
            new OutboxStatements(
                Insert: database.Prepare(
                    "INSERT INTO test_outbox (event_id, aggregate_id, publisher_module, publisher_component, event_json) " +
                    "VALUES (?1, ?2, ?3, ?4, ?5)"),
                Unsent: database.Prepare("SELECT * FROM test_outbox WHERE sent = 0 ORDER BY seq ASC"),
                ByEventId: database.Prepare("SELECT * FROM test_outbox WHERE event_id = ?1"),
                MarkSent: database.Prepare("UPDATE test_outbox SET sent = 1 WHERE event_id = ?1"),
                SetDelivery: database.Prepare(
                    "UPDATE test_outbox SET attempts_json = ?1, next_json = ?2, dead_json = ?3 WHERE event_id = ?4")),
            SqliteDatabase.IsConstraintError);
        Receipts = StatementStores.CreateStatementReceiptStore(
            new ReceiptStatements(
                Has: database.Prepare("SELECT 1 AS found FROM test_receipts WHERE event_id = ?1 AND handler_id = ?2"),
                Insert: database.Prepare("INSERT INTO test_receipts (event_id, handler_id) VALUES (?1, ?2)")),
            SqliteDatabase.IsConstraintError);
        Transaction = StatementStores.CreateControlledTransaction(database.Controls);
    }

    public SqliteDatabase Database { get; }

    public OutboxStore Outbox { get; }

    public ReceiptStore Receipts { get; }

    public Transaction Transaction { get; }

    public static SqliteTestDatabase Create()
    {
        SqliteDatabase database = SqliteDatabase.Open(":memory:");
        database.Exec(
            "CREATE TABLE test_outbox (" +
            "seq INTEGER PRIMARY KEY AUTOINCREMENT, " +
            "event_id TEXT NOT NULL UNIQUE, " +
            "aggregate_id TEXT NOT NULL, " +
            "publisher_module TEXT NOT NULL, " +
            "publisher_component TEXT NOT NULL, " +
            "event_json TEXT NOT NULL, " +
            "sent INTEGER NOT NULL DEFAULT 0, " +
            "attempts_json TEXT NOT NULL DEFAULT '{}', " +
            "next_json TEXT NOT NULL DEFAULT '{}', " +
            "dead_json TEXT NOT NULL DEFAULT '{}')");
        database.Exec(
            "CREATE TABLE test_receipts (event_id TEXT NOT NULL, handler_id TEXT NOT NULL, " +
            "PRIMARY KEY (event_id, handler_id))");
        return new SqliteTestDatabase(database);
    }

    public void Dispose()
    {
        Database.Dispose();
    }
}
