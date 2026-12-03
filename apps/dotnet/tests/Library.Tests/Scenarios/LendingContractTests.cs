using Library.Commons;
using Library.Lending;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Scenarios;

// Node's sqlite-adapters.test.ts: the SQLite lending database's outbox, receipts and transaction pass the
// port contracts.
[TestClass]
public sealed class LendingOutboxContractTests : OutboxContract
{
    private readonly List<LendingDatabase> _opened = new List<LendingDatabase>();

    protected override OutboxStore CreateOutbox()
    {
        LendingDatabase opened = LendingDatabase.OpenLending(":memory:");
        _opened.Add(opened);
        return opened.Ports.Outbox;
    }

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (LendingDatabase opened in _opened) opened.Dispose();
    }
}

[TestClass]
public sealed class LendingReceiptContractTests : ReceiptContract
{
    private readonly List<LendingDatabase> _opened = new List<LendingDatabase>();

    protected override ReceiptStore CreateReceipts()
    {
        LendingDatabase opened = LendingDatabase.OpenLending(":memory:");
        _opened.Add(opened);
        return opened.Ports.Receipts;
    }

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (LendingDatabase opened in _opened) opened.Dispose();
    }
}

[TestClass]
public sealed class LendingTransactionContractTests : TransactionContract
{
    private readonly List<LendingDatabase> _opened = new List<LendingDatabase>();

    protected override TransactionPorts CreateTransaction()
    {
        LendingDatabase opened = LendingDatabase.OpenLending(":memory:");
        _opened.Add(opened);
        return new TransactionPorts(opened.Ports.Transaction, opened.Ports.Outbox, opened.Ports.Receipts);
    }

    [TestCleanup]
    public void CloseDatabases()
    {
        foreach (LendingDatabase opened in _opened) opened.Dispose();
    }
}
