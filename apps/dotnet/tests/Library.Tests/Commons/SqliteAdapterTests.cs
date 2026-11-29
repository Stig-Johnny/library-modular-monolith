using Library.Commons;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Commons;

[TestClass]
public sealed class SqliteAdapterTests
{
    [TestMethod(DisplayName = "createRefusingReceiptStore refuses has and record")]
    public void CreateRefusingReceiptStoreRefusesHasAndRecord()
    {
        ReceiptStore receipts = StatementStores.CreateRefusingReceiptStore("catalogue");

        InvalidOperationException has = Assert.ThrowsExactly<InvalidOperationException>(
            () => receipts.Has("event-1", "handler-1"));
        StringAssert.Contains(has.Message, "module catalogue handles no events");
        InvalidOperationException record = Assert.ThrowsExactly<InvalidOperationException>(
            () => receipts.Record("event-1", "handler-1"));
        StringAssert.Contains(record.Message, "module catalogue handles no events");
    }

    [TestMethod(DisplayName = "SQLite outbox: a duplicate append names the event")]
    public void SqliteOutboxADuplicateAppendNamesTheEvent()
    {
        using SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        runtime.Outbox.Append(ContractFixtures.MakeEntry("duplicate", "aggregate"));

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => runtime.Outbox.Append(ContractFixtures.MakeEntry("duplicate", "aggregate")));
        StringAssert.Contains(error.Message, "duplicate event: duplicate");
    }

    [TestMethod(DisplayName = "SQLite outbox: a later dead letter holds an earlier row of its aggregate")]
    public void SqliteOutboxALaterDeadLetterHoldsAnEarlierRowOfItsAggregate()
    {
        using SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        runtime.Outbox.Append(ContractFixtures.MakeEntry("earlier", "aggregate-held"));
        runtime.Outbox.Append(ContractFixtures.MakeEntry("later", "aggregate-held"));
        runtime.Outbox.Append(ContractFixtures.MakeEntry("other", "aggregate-other"));

        runtime.Outbox.DeadLetter("later", "handler", new InvalidOperationException("permanent"), 1);

        CollectionAssert.AreEqual(new string[] { "other" }, ContractFixtures.Ids(runtime.Outbox.Due(0)));
    }

    // Second security review (J06): a transaction ended inside its work is not committed as if it held.
    // In C# the factory's statements cannot be ROLLBACK (security review S3), so the work ends it the way
    // careless code could: an INSERT OR ROLLBACK conflict whose error it swallows.
    [TestMethod(DisplayName = "a transaction refuses to commit when its work ended the transaction")]
    public void ATransactionRefusesToCommitWhenItsWorkEndedTheTransaction()
    {
        using SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        bool swallowed = false;

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => runtime.Transaction.Run(() =>
            {
                runtime.Outbox.Append(ContractFixtures.MakeEntry("rolled-back"));
                swallowed = SwallowRollbackConflict(runtime);
            }));
        Assert.IsTrue(swallowed);
        StringAssert.Contains(error.Message, "transaction ended inside its work");
        Assert.AreEqual(0, runtime.Outbox.Due(0).Count);
        // No transaction is left open: a new one begins (BEGIN IMMEDIATE fails inside another) and commits.
        Assert.AreEqual(7L, runtime.Transaction.Run(() => 7L));
    }

    [TestMethod(DisplayName = "a transaction refuses asynchronous work and rolls it back")]
    public void ATransactionRefusesAsynchronousWorkAndRollsItBack()
    {
        using SqliteTestDatabase runtime = SqliteTestDatabase.Create();

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => runtime.Transaction.Run<object>(() =>
            {
                runtime.Outbox.Append(ContractFixtures.MakeEntry("rolled-back"));
                // A lazy sequence is the C# form of a promise here: its SQL would run after COMMIT.
                return Enumerable.Range(0, 1).Where(_ => runtime.Outbox.Due(0).Count > 0);
            }));
        StringAssert.Contains(error.Message, "transaction work must be synchronous");
        Assert.AreEqual(0, runtime.Outbox.Due(0).Count);
        Assert.AreEqual(7L, runtime.Transaction.Run(() => 7L));
    }

    // Design review D7: after SQL rolled the transaction back, the driver refuses every later
    // statement, so nothing the work does next can autocommit.
    [TestMethod(DisplayName = "after a rollback inside the work, a later write fails and nothing is stored")]
    public void AfterARollbackInsideTheWorkALaterWriteFailsAndNothingIsStored()
    {
        using SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        bool swallowed = false;

        Assert.ThrowsExactly<InvalidOperationException>(() => runtime.Transaction.Run(() =>
        {
            runtime.Outbox.Append(ContractFixtures.MakeEntry("before"));
            swallowed = SwallowRollbackConflict(runtime);
            runtime.Outbox.Append(ContractFixtures.MakeEntry("after"));
        }));

        Assert.IsTrue(swallowed);
        Assert.AreEqual(0, runtime.Outbox.Due(0).Count);
    }

    // Security review S3: the factory's text is one statement, never transaction control, and Exec
    // (the schema) never runs inside a transaction.
    [TestMethod(DisplayName = "the factory's Exec and Prepare refuse transaction control and a second statement")]
    public void TheFactorysExecAndPrepareRefuseTransactionControlAndASecondStatement()
    {
        using SqliteTestDatabase runtime = SqliteTestDatabase.Create();

        foreach (string control in new string[] { "COMMIT", " rollback", "BEGIN IMMEDIATE", "END", "SAVEPOINT s", "RELEASE s" })
        {
            ArgumentException refused = Assert.ThrowsExactly<ArgumentException>(() => runtime.Database.Prepare(control));
            StringAssert.Contains(refused.Message, "only the transaction controls may run");
        }

        // Security review S19: a comment or a control character cannot hide the first word.
        Assert.ThrowsExactly<ArgumentException>(() => runtime.Database.Prepare("/**/COMMIT"));
        Assert.ThrowsExactly<ArgumentException>(() => runtime.Database.Prepare("-- c\nCOMMIT"));
        Assert.ThrowsExactly<ArgumentException>(() => runtime.Database.Prepare("\fCOMMIT"));
        Assert.ThrowsExactly<ArgumentException>(() => runtime.Database.Exec("\u000bCOMMIT"));

        ArgumentException twice = Assert.ThrowsExactly<ArgumentException>(
            () => runtime.Database.Exec("CREATE TABLE a (x TEXT); CREATE TABLE b (y TEXT)"));
        StringAssert.Contains(twice.Message, "no semicolon");
        InvalidOperationException inside = Assert.ThrowsExactly<InvalidOperationException>(
            () => runtime.Transaction.Run(() => runtime.Database.Exec("CREATE TABLE c (z TEXT)")));
        StringAssert.Contains(inside.Message, "never inside a transaction");
    }

    // Design review D6 and security review S12: a delegate is deferred work; a materialized collection
    // is a value.
    [TestMethod(DisplayName = "a transaction refuses a delegate and returns a materialized collection")]
    public void ATransactionRefusesADelegateAndReturnsAMaterializedCollection()
    {
        using SqliteTestDatabase runtime = SqliteTestDatabase.Create();

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => runtime.Transaction.Run<Func<int>>(() => () => runtime.Outbox.Due(0).Count));
        StringAssert.Contains(error.Message, "transaction work must be synchronous");

        List<string> ids = runtime.Transaction.Run(() =>
        {
            runtime.Outbox.Append(ContractFixtures.MakeEntry("kept"));
            return new List<string> { "kept" };
        });
        CollectionAssert.AreEqual(new string[] { "kept" }, ids);
        CollectionAssert.AreEqual(new string[] { "kept" }, ContractFixtures.Ids(runtime.Outbox.Due(0)));
    }

    // Security review S11: the outbox applies the one payload rule itself, so a direct append cannot
    // store a row that the outbox would then fail to read back.
    [TestMethod(DisplayName = "a direct append refuses a payload value past the safe range and stores nothing")]
    public void ADirectAppendRefusesAPayloadValuePastTheSafeRangeAndStoresNothing()
    {
        using SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        DomainEvent unsafeEvent = ContractFixtures.MakeEvent("unsafe") with
        {
            Payload = new Dictionary<string, object?>(StringComparer.Ordinal) { ["copies"] = 9007199254740992L },
        };

        Assert.ThrowsExactly<ArgumentException>(
            () => runtime.Outbox.Append(new OutboxEntry(unsafeEvent, new PublisherIdentity("contract", "publisher"))));
        Assert.AreEqual(0, runtime.Outbox.Due(0).Count);
    }

    [TestMethod(DisplayName = "the outbox stores and restores the event and its payload")]
    public void TheOutboxStoresAndRestoresTheEventAndItsPayload()
    {
        using SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        Dictionary<string, object?> payload = new Dictionary<string, object?>(StringComparer.Ordinal)
        {
            ["title"] = "Dune é \"quoted\" <b>",
            ["copies"] = 9007199254740991L,
            ["till"] = null,
        };
        DomainEvent original = new DomainEvent(
            "event-1", "BookPlacedOnHold", 1, 1700000000000L, "aggregate-1", "cause-1", "correlation-1", payload);

        runtime.Outbox.Append(new OutboxEntry(original, new PublisherIdentity("lending", "patron")));
        runtime.Outbox.Failed("event-1", "handler", new InvalidOperationException("later"), 2, 0);

        OutboxRow row = runtime.Outbox.Due(0)[0];
        Assert.AreEqual(1L, row.Seq);
        Assert.AreEqual("event-1", row.Event.EventId);
        Assert.AreEqual("BookPlacedOnHold", row.Event.Type);
        Assert.AreEqual(1, row.Event.SchemaVersion);
        Assert.AreEqual(1700000000000L, row.Event.OccurredAt);
        Assert.AreEqual("aggregate-1", row.Event.AggregateId);
        Assert.AreEqual("cause-1", row.Event.CausationId);
        Assert.AreEqual("correlation-1", row.Event.CorrelationId);
        Assert.AreEqual(3, row.Event.Payload.Count);
        Assert.AreEqual("Dune é \"quoted\" <b>", row.Event.Payload["title"]);
        Assert.AreEqual(9007199254740991L, row.Event.Payload["copies"]);
        Assert.IsNull(row.Event.Payload["till"]);
        Assert.AreEqual("lending", row.Publisher.Module);
        Assert.AreEqual("patron", row.Publisher.Component);
        Assert.AreEqual(1, row.Attempts.Count);
        Assert.AreEqual(2, row.Attempts["handler"]);
    }

    // Ends the transaction in SQL and swallows the error, as careless work could; true once swallowed.
    private static bool SwallowRollbackConflict(SqliteTestDatabase runtime)
    {
        Statement conflicting = runtime.Database.Prepare(
            "INSERT OR ROLLBACK INTO test_receipts (event_id, handler_id) VALUES ('conflict', 'handler')");
        conflicting.Run();
        try
        {
            conflicting.Run();
        }
        catch (Exception error) when (SqliteDatabase.IsConstraintError(error))
        {
            return true;
        }

        return false;
    }
}

[TestClass]
public sealed class SqliteOutboxContractTests : OutboxContract
{
    private readonly List<SqliteTestDatabase> _opened = new List<SqliteTestDatabase>();

    protected override OutboxStore CreateOutbox()
    {
        SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        _opened.Add(runtime);
        return runtime.Outbox;
    }

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (SqliteTestDatabase runtime in _opened) runtime.Dispose();
    }
}

[TestClass]
public sealed class SqliteReceiptStoreContractTests : ReceiptContract
{
    private readonly List<SqliteTestDatabase> _opened = new List<SqliteTestDatabase>();

    protected override ReceiptStore CreateReceipts()
    {
        SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        _opened.Add(runtime);
        return runtime.Receipts;
    }

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (SqliteTestDatabase runtime in _opened) runtime.Dispose();
    }
}

[TestClass]
public sealed class SqliteTransactionContractTests : TransactionContract
{
    private readonly List<SqliteTestDatabase> _opened = new List<SqliteTestDatabase>();

    protected override TransactionPorts CreateTransaction()
    {
        SqliteTestDatabase runtime = SqliteTestDatabase.Create();
        _opened.Add(runtime);
        return new TransactionPorts(runtime.Transaction, runtime.Outbox, runtime.Receipts);
    }

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (SqliteTestDatabase runtime in _opened) runtime.Dispose();
    }
}
