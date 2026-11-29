using Library.Commons;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Support;

public sealed record TransactionPorts(
    Transaction Transaction,
    OutboxStore Outbox,
    ReceiptStore Receipts);

internal static class ContractFixtures
{
    public static DomainEvent MakeEvent(string eventId, string? aggregateId = null)
    {
        return new DomainEvent(
            eventId,
            "ContractEvent",
            1,
            0,
            aggregateId ?? eventId,
            null,
            "contract",
            new Dictionary<string, object?>());
    }

    public static OutboxEntry MakeEntry(string eventId, string? aggregateId = null)
    {
        return new OutboxEntry(
            MakeEvent(eventId, aggregateId),
            new PublisherIdentity("contract", "publisher"));
    }

    public static string[] Ids(IReadOnlyList<OutboxRow> rows)
    {
        string[] ids = new string[rows.Count];
        for (int index = 0; index < rows.Count; index += 1)
        {
            ids[index] = rows[index].Event.EventId;
        }

        return ids;
    }

    public static void AssertThrows(Action action)
    {
        try
        {
            action();
        }
        catch (Exception)
        {
            return;
        }

        Assert.Fail("expected an exception");
    }
}

public abstract class OutboxContract
{
    protected abstract OutboxStore CreateOutbox();

    [TestMethod(DisplayName = "append order is due() order")]
    public void AppendOrderIsDueOrder()
    {
        OutboxStore outbox = CreateOutbox();
        foreach (string eventId in new string[] { "first", "second", "third" })
        {
            outbox.Append(ContractFixtures.MakeEntry(eventId));
        }

        IReadOnlyList<OutboxRow> rows = outbox.Due(0);
        CollectionAssert.AreEqual(
            new string[] { "first", "second", "third" },
            ContractFixtures.Ids(rows));
        for (int index = 1; index < rows.Count; index += 1)
        {
            Assert.IsTrue(rows[index].Seq > rows[index - 1].Seq);
        }
    }

    [TestMethod(DisplayName = "due() skips a sent row")]
    public void DueSkipsASentRow()
    {
        OutboxStore outbox = CreateOutbox();
        outbox.Append(ContractFixtures.MakeEntry("sent-row"));
        outbox.Append(ContractFixtures.MakeEntry("pending-row"));

        outbox.MarkSent("sent-row");

        CollectionAssert.AreEqual(
            new string[] { "pending-row" },
            ContractFixtures.Ids(outbox.Due(0)));
    }

    [TestMethod(DisplayName = "due() skips a dead-lettered row")]
    public void DueSkipsADeadLetteredRow()
    {
        OutboxStore outbox = CreateOutbox();
        outbox.Append(ContractFixtures.MakeEntry("dead-row", "aggregate-dead"));
        outbox.Append(ContractFixtures.MakeEntry("live-row", "aggregate-live"));

        outbox.DeadLetter("dead-row", "handler", new InvalidOperationException("permanent"), 1);

        CollectionAssert.AreEqual(
            new string[] { "live-row" },
            ContractFixtures.Ids(outbox.Due(0)));
    }

    [TestMethod(DisplayName = "due() skips every row of a held aggregate")]
    public void DueSkipsEveryRowOfAHeldAggregate()
    {
        OutboxStore outbox = CreateOutbox();
        outbox.Append(ContractFixtures.MakeEntry("held-1", "aggregate-held"));
        outbox.Append(ContractFixtures.MakeEntry("held-2", "aggregate-held"));
        outbox.Append(ContractFixtures.MakeEntry("other-1", "aggregate-other"));

        outbox.DeadLetter("held-1", "handler", new InvalidOperationException("permanent"), 1);

        CollectionAssert.AreEqual(
            new string[] { "other-1" },
            ContractFixtures.Ids(outbox.Due(0)));

        outbox.Append(ContractFixtures.MakeEntry("held-3", "aggregate-held"));
        CollectionAssert.AreEqual(
            new string[] { "other-1" },
            ContractFixtures.Ids(outbox.Due(0)));
    }

    [TestMethod(DisplayName = "due() skips a backoff row and the later rows of its aggregate")]
    public void DueSkipsABackoffRowAndTheLaterRowsOfItsAggregate()
    {
        OutboxStore outbox = CreateOutbox();
        outbox.Append(ContractFixtures.MakeEntry("retry-1", "aggregate-a"));
        outbox.Append(ContractFixtures.MakeEntry("retry-2", "aggregate-a"));
        outbox.Append(ContractFixtures.MakeEntry("other-1", "aggregate-b"));

        outbox.Failed("retry-1", "handler", new InvalidOperationException("temporary"), 1, 100);

        CollectionAssert.AreEqual(
            new string[] { "other-1" },
            ContractFixtures.Ids(outbox.Due(0)));
        CollectionAssert.AreEqual(
            new string[] { "other-1" },
            ContractFixtures.Ids(outbox.Due(99)));
        CollectionAssert.AreEqual(
            new string[] { "retry-1", "retry-2", "other-1" },
            ContractFixtures.Ids(outbox.Due(100)));
    }

    [TestMethod(DisplayName = "a row is due again at exactly nextAttemptAt")]
    public void ARowIsDueAgainAtExactlyNextAttemptAt()
    {
        OutboxStore outbox = CreateOutbox();
        outbox.Append(ContractFixtures.MakeEntry("retry", "aggregate-a"));

        outbox.Failed("retry", "handler", new InvalidOperationException("temporary"), 1, 50);

        CollectionAssert.AreEqual(
            Array.Empty<string>(),
            ContractFixtures.Ids(outbox.Due(49)));
        CollectionAssert.AreEqual(
            new string[] { "retry" },
            ContractFixtures.Ids(outbox.Due(50)));
    }

    [TestMethod(DisplayName = "failed() attempts appear in the due row's attempts")]
    public void FailedAttemptsAppearInTheDueRowsAttempts()
    {
        OutboxStore outbox = CreateOutbox();
        outbox.Append(ContractFixtures.MakeEntry("retry", "aggregate-a"));

        outbox.Failed("retry", "handler-1", new InvalidOperationException("temporary"), 1, 0);
        outbox.Failed("retry", "handler-2", new InvalidOperationException("temporary"), 3, 0);

        OutboxRow row = outbox.Due(0)[0];
        Assert.AreEqual(1, row.Attempts["handler-1"]);
        Assert.AreEqual(3, row.Attempts["handler-2"]);
    }

    [TestMethod(DisplayName = "deadLetter() stops the row and holds only its aggregate")]
    public void DeadLetterStopsTheRowAndHoldsOnlyItsAggregate()
    {
        OutboxStore outbox = CreateOutbox();
        outbox.Append(ContractFixtures.MakeEntry("dead-row", "aggregate-dead"));
        outbox.Append(ContractFixtures.MakeEntry("later-row", "aggregate-dead"));
        outbox.Append(ContractFixtures.MakeEntry("other-row", "aggregate-other"));

        outbox.DeadLetter("dead-row", "handler", new InvalidOperationException("permanent"), 2);

        CollectionAssert.AreEqual(
            new string[] { "other-row" },
            ContractFixtures.Ids(outbox.Due(0)));
    }

    [TestMethod(DisplayName = "append of a duplicate eventId throws")]
    public void AppendOfADuplicateEventIdThrows()
    {
        OutboxStore outbox = CreateOutbox();
        outbox.Append(ContractFixtures.MakeEntry("duplicate"));

        ContractFixtures.AssertThrows(
            () => outbox.Append(ContractFixtures.MakeEntry("duplicate")));
    }

    [TestMethod(DisplayName = "unknown eventIds throw in markSent, failed and deadLetter")]
    public void UnknownEventIdsThrowInMarkSentFailedAndDeadLetter()
    {
        OutboxStore outbox = CreateOutbox();
        outbox.Append(ContractFixtures.MakeEntry("known"));
        InvalidOperationException error = new InvalidOperationException("x");

        ContractFixtures.AssertThrows(() => outbox.MarkSent("missing"));
        ContractFixtures.AssertThrows(() => outbox.Failed("missing", "handler", error, 1, 0));
        ContractFixtures.AssertThrows(() => outbox.DeadLetter("missing", "handler", error, 1));
    }

    [TestMethod(DisplayName = "mutating the appended event or a due() row does not change the store")]
    public void MutatingTheAppendedEventOrADueRowDoesNotChangeTheStore()
    {
        OutboxStore outbox = CreateOutbox();
        Dictionary<string, object?> payload = new Dictionary<string, object?>();
        DomainEvent original = new DomainEvent(
            "original",
            "ContractEvent",
            1,
            0,
            "aggregate-original",
            null,
            "contract",
            payload);
        OutboxEntry entry = new OutboxEntry(
            original,
            new PublisherIdentity("contract", "publisher"));

        outbox.Append(entry);
        payload["mutated"] = "mutated-after-append";

        OutboxRow firstRow = outbox.Due(0)[0];
        Assert.AreNotSame(entry.Event, firstRow.Event);
        Assert.AreNotSame(entry.Event.Payload, firstRow.Event.Payload);
        Assert.IsFalse(firstRow.Event.Payload.ContainsKey("mutated"));

        IDictionary<string, object?> firstRowPayload =
            (IDictionary<string, object?>)firstRow.Event.Payload;
        firstRowPayload["mutated-after-due"] = "mutated-after-due";

        OutboxRow secondRow = outbox.Due(0)[0];
        Assert.AreNotSame(firstRow.Event.Payload, secondRow.Event.Payload);
        Assert.IsFalse(secondRow.Event.Payload.ContainsKey("mutated-after-due"));
        Assert.AreEqual("original", secondRow.Event.EventId);
        Assert.AreEqual("aggregate-original", secondRow.Event.AggregateId);
        Assert.AreEqual("contract", secondRow.Publisher.Module);
    }
}

public abstract class ReceiptContract
{
    protected abstract ReceiptStore CreateReceipts();

    [TestMethod(DisplayName = "has() is false then true after record")]
    public void HasIsFalseThenTrueAfterRecord()
    {
        ReceiptStore receipts = CreateReceipts();

        Assert.IsFalse(receipts.Has("event-1", "handler-1"));
        receipts.Record("event-1", "handler-1");
        Assert.IsTrue(receipts.Has("event-1", "handler-1"));
    }

    [TestMethod(DisplayName = "a second record of the same pair throws DuplicateReceiptError")]
    public void ASecondRecordOfTheSamePairThrowsDuplicateReceiptError()
    {
        ReceiptStore receipts = CreateReceipts();
        receipts.Record("event-1", "handler-1");

        Assert.ThrowsExactly<DuplicateReceiptError>(
            () => receipts.Record("event-1", "handler-1"));
        Assert.IsTrue(receipts.Has("event-1", "handler-1"));
    }

    [TestMethod(DisplayName = "the same eventId with another handlerId is a separate receipt")]
    public void TheSameEventIdWithAnotherHandlerIdIsASeparateReceipt()
    {
        ReceiptStore receipts = CreateReceipts();
        receipts.Record("event-1", "handler-1");
        receipts.Record("event-1", "handler-2");

        Assert.IsTrue(receipts.Has("event-1", "handler-1"));
        Assert.IsTrue(receipts.Has("event-1", "handler-2"));
    }
}

public abstract class TransactionContract
{
    protected abstract TransactionPorts CreateTransaction();

    [TestMethod(DisplayName = "a throw inside rolls back an append and a record")]
    public void AThrowInsideRollsBackAnAppendAndARecord()
    {
        TransactionPorts ports = CreateTransaction();

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => ports.Transaction.Run(() =>
            {
                ports.Outbox.Append(ContractFixtures.MakeEntry("rolled-back"));
                ports.Receipts.Record("rolled-back", "handler-1");
                throw new InvalidOperationException("abort");
            }));

        Assert.AreEqual("abort", error.Message);
        CollectionAssert.AreEqual(
            Array.Empty<string>(),
            ContractFixtures.Ids(ports.Outbox.Due(0)));
        Assert.IsFalse(ports.Receipts.Has("rolled-back", "handler-1"));
    }

    [TestMethod(DisplayName = "a value returned from work is returned")]
    public void AValueReturnedFromWorkIsReturned()
    {
        TransactionPorts ports = CreateTransaction();

        Assert.AreEqual(42, ports.Transaction.Run(() => 42));
        object value = new object();
        Assert.AreSame(value, ports.Transaction.Run(() => value));
    }

    [TestMethod(DisplayName = "a nested call throws NestedTransactionError and the outer commits")]
    public void ANestedCallThrowsNestedTransactionErrorAndTheOuterCommits()
    {
        TransactionPorts ports = CreateTransaction();

        ports.Transaction.Run(() =>
        {
            Assert.ThrowsExactly<NestedTransactionError>(
                () => ports.Transaction.Run(() => { }));
            ports.Outbox.Append(ContractFixtures.MakeEntry("committed"));
            ports.Receipts.Record("committed", "handler-1");
        });

        CollectionAssert.AreEqual(
            new string[] { "committed" },
            ContractFixtures.Ids(ports.Outbox.Due(0)));
        Assert.IsTrue(ports.Receipts.Has("committed", "handler-1"));
    }
}
