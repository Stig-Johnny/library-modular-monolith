using Library.Commons;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Commons;

[TestClass]
public sealed class MemoryOutboxContractTests : OutboxContract
{
    protected override OutboxStore CreateOutbox()
    {
        return new MemoryOutbox();
    }
}

[TestClass]
public sealed class MemoryReceiptStoreContractTests : ReceiptContract
{
    protected override ReceiptStore CreateReceipts()
    {
        return new MemoryReceiptStore();
    }
}

[TestClass]
public sealed class MemoryTransactionContractTests : TransactionContract
{
    protected override TransactionPorts CreateTransaction()
    {
        MemoryOutbox outbox = new MemoryOutbox();
        MemoryReceiptStore receipts = new MemoryReceiptStore();
        return new TransactionPorts(
            Memory.CreateTransaction(outbox, receipts),
            outbox,
            receipts);
    }
}
