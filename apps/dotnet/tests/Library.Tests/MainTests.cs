using Library.Commons;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests;

// The lead's tests for P9-5 (D35), ported from apps/node/test/main.test.ts with the same names and values; the
// two RecordFlow tests are J07-4's (G5, D50).
[TestClass]
public sealed class MainTests : LibraryFlowTest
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

    [TestMethod(DisplayName = "G5/F5: recordFlow creates its flow's log empty at once, and empties it again when the flow is recorded again")]
    public void G5F5RecordFlowCreatesItsFlowsLogEmptyAtOnceAndEmptiesItAgainWhenTheFlowIsRecordedAgain()
    {
        (LibraryApp library, _, string flowLogDirectory) = OpenTestLibrary();
        string file = FlowLogFile(flowLogDirectory, "add-book-instance");

        library.RecordFlow("add-book-instance");
        Assert.IsTrue(File.Exists(file), "the log exists as soon as the flow is recorded");
        Assert.AreEqual("", File.ReadAllText(file));

        // A recorded command is one line in exactly the format flows.ts reads.
        AddBook(library, "0321125215");
        Assert.AreEqual(
            "{\"flow\":\"add-book-instance\",\"seq\":1,\"sender\":\"actor\",\"receiver\":\"catalogue\",\"kind\":\"call\",\"name\":\"AddBook\",\"publication\":null}\n",
            File.ReadAllText(file));

        library.RecordFlow("add-book-instance");
        Assert.AreEqual("", File.ReadAllText(file));
    }

    [TestMethod(DisplayName = "G5: recordFlow throws without a flowLog, and for a name that is not a flow name")]
    public void G5RecordFlowThrowsWithoutAFlowLogAndForANameThatIsNotAFlowName()
    {
        using (LibraryApp unlogged = LibraryMain.CreateLibrary(
                   new LibraryDependencies(":memory:", ":memory:", new FakeClock(), new CountingIds())))
        {
            InvalidOperationException missing = Assert.ThrowsExactly<InvalidOperationException>(
                () => unlogged.RecordFlow("add-book-instance"));
            Assert.AreEqual("RecordFlow needs a flow log directory", missing.Message);
        }

        (LibraryApp library, _, _) = OpenTestLibrary();
        ArgumentException invalid = Assert.ThrowsExactly<ArgumentException>(
            () => library.RecordFlow("../add-book-instance"));
        Assert.AreEqual("not a flow name: ../add-book-instance", invalid.Message);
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
