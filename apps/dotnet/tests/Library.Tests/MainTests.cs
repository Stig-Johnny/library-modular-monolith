using Library.Commons;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests;

// The lead's tests for P9-5 (D35), ported from apps/node/test/main.test.ts with the same names and values.
[TestClass]
public sealed class MainTests
{
    [TestMethod(DisplayName = "S-2: drain throws when deliveries never settle")]
    public void S2DrainThrowsWhenDeliveriesNeverSettle()
    {
        CountingDispatcher dispatcher = new CountingDispatcher(1);

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => LibraryMain.DrainUntilSettled(dispatcher, new OutboxStore[0], 3));
        Assert.AreEqual("drain did not settle after 3 passes", error.Message);
        Assert.AreEqual(3, dispatcher.Calls);
    }

    [TestMethod(DisplayName = "S-2: drain throws naming an event that is still due")]
    public void S2DrainThrowsNamingAnEventThatIsStillDue()
    {
        CountingDispatcher dispatcher = new CountingDispatcher(0);
        FixedOutbox outbox = new FixedOutbox(new OutboxRow[] { DueRow("BookPlacedOnHold", "event-1") });

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => LibraryMain.DrainUntilSettled(dispatcher, new OutboxStore[] { outbox }, 3));
        Assert.AreEqual("drain left undelivered events: BookPlacedOnHold event-1", error.Message);
    }

    [TestMethod(DisplayName = "S-2: drain returns when nothing is due")]
    public void S2DrainReturnsWhenNothingIsDue()
    {
        CountingDispatcher dispatcher = new CountingDispatcher(0);
        FixedOutbox outbox = new FixedOutbox(new OutboxRow[0]);

        LibraryMain.DrainUntilSettled(dispatcher, new OutboxStore[] { outbox }, 3);
        Assert.AreEqual(1, dispatcher.Calls);
    }

    private static OutboxRow DueRow(string type, string eventId)
    {
        return new OutboxRow(
            1,
            Events.NewEvent(
                type,
                "aggregate-1",
                new Dictionary<string, object?>(StringComparer.Ordinal),
                eventId,
                0,
                "drain-test",
                null),
            new PublisherIdentity("test", "test"),
            new Dictionary<string, int>(StringComparer.Ordinal));
    }

    // Every pass reports the same number of deliveries, and counts the passes.
    private sealed class CountingDispatcher : Dispatcher
    {
        private readonly int _delivered;

        public CountingDispatcher(int delivered) => _delivered = delivered;

        public int Calls { get; private set; }

        public int DispatchOnce()
        {
            Calls += 1;
            return _delivered;
        }
    }

    // An outbox whose due rows are fixed: drain only reads Due.
    private sealed class FixedOutbox : OutboxStore
    {
        private readonly IReadOnlyList<OutboxRow> _rows;

        public FixedOutbox(IReadOnlyList<OutboxRow> rows) => _rows = rows;

        public OutboxRow Append(OutboxEntry row) => throw new InvalidOperationException("append is not used");

        public IReadOnlyList<OutboxRow> Due(long now) => _rows;

        public void MarkSent(string eventId)
        {
        }

        public void Failed(string eventId, string handlerId, Exception error, int attempt, long nextAttemptAt)
        {
        }

        public void DeadLetter(string eventId, string handlerId, Exception error, int attempt)
        {
        }
    }
}
