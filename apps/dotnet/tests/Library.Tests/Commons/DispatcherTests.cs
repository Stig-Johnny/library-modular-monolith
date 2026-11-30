using Library.Commons;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Commons;

[TestClass]
public sealed class DispatcherTests
{
    [TestMethod(DisplayName = "dispatches events in append order and handlers in handlerId order")]
    public void DispatchesEventsInAppendOrderAndHandlersInHandlerIdOrder()
    {
        Manifest lendingManifest = ManifestFor("patron", "BookPlacedOnHold");
        Manifest bookManifest = ManifestFor(handleComponent: "book", handleType: "BookPlacedOnHold");
        Manifest dailysheetManifest =
            ManifestFor(handleComponent: "dailysheet", handleType: "BookPlacedOnHold");
        MemoryModule lending = Memory.CreateMemoryModule(lendingManifest);
        MemoryModule book = Memory.CreateMemoryModule(bookManifest);
        MemoryModule dailysheet = Memory.CreateMemoryModule(dailysheetManifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = lending,
                ["book"] = book,
                ["dailysheet"] = dailysheet,
            }));
        List<string> log = new List<string>();

        bus.Subscribe(
            new HandlerRegistration("b-book", "book", "book", "BookPlacedOnHold"),
            @event => log.Add($"{@event.EventId}:b-book"));
        bus.Subscribe(
            new HandlerRegistration("a-sheet", "dailysheet", "dailysheet", "BookPlacedOnHold"),
            @event => log.Add($"{@event.EventId}:a-sheet"));
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);

        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "first", "aggregate-1"));
        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "second", "aggregate-2"));

        Assert.AreEqual(4, dispatcher.DispatchOnce());
        CollectionAssert.AreEqual(
            new string[] { "first:a-sheet", "first:b-book", "second:a-sheet", "second:b-book" },
            log);
        Assert.IsTrue(lending.Outbox.IsSent("first"));
        Assert.IsTrue(lending.Outbox.IsSent("second"));
    }

    [TestMethod(DisplayName = "a repeat after a crash between commit and markSent runs no handler twice")]
    public void ARepeatAfterACrashBetweenCommitAndMarkSentRunsNoHandlerTwice()
    {
        Manifest lendingManifest = ManifestFor("patron", "BookPlacedOnHold");
        Manifest bookManifest = ManifestFor(handleComponent: "book", handleType: "BookPlacedOnHold");
        MemoryModule lending = Memory.CreateMemoryModule(lendingManifest);
        MemoryModule book = Memory.CreateMemoryModule(bookManifest);
        FakeClock clock = new FakeClock();
        CrashOnceOutbox crashing = new CrashOnceOutbox(lending.Outbox);
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = new ModuleWithPorts(
                    lendingManifest, crashing, lending.Receipts, lending.Transaction),
                ["book"] = book,
            }));
        int runs = 0;

        bus.Subscribe(
            new HandlerRegistration("book-handler", "book", "book", "BookPlacedOnHold"),
            _ => { runs += 1; });
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);

        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "event-1", "aggregate-1"));

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => dispatcher.DispatchOnce());
        StringAssert.Contains(error.Message, "crash");
        Assert.AreEqual(1, runs);
        Assert.IsTrue(book.Receipts.Has("event-1", "book-handler"));
        Assert.IsFalse(lending.Outbox.IsSent("event-1"));

        Assert.AreEqual(0, dispatcher.DispatchOnce());
        Assert.AreEqual(1, runs);
        Assert.IsTrue(lending.Outbox.IsSent("event-1"));
    }

    [TestMethod(DisplayName = "a crash in failed() between handlers reruns only the handler without a receipt")]
    public void ACrashInFailedBetweenHandlersRerunsOnlyTheHandlerWithoutAReceipt()
    {
        Manifest m1Manifest = ManifestFor(
            "publisher", "BookPlacedOnHold", "h1", "BookPlacedOnHold");
        Manifest m2Manifest = ManifestFor(handleComponent: "h2", handleType: "BookPlacedOnHold");
        MemoryModule m1 = Memory.CreateMemoryModule(m1Manifest);
        MemoryModule m2 = Memory.CreateMemoryModule(m2Manifest);
        CrashOnFailedOutbox crashing = new CrashOnFailedOutbox(m1.Outbox);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["m1"] = new ModuleWithPorts(
                    m1Manifest, crashing, m1.Receipts, m1.Transaction),
                ["m2"] = m2,
            }));
        int h1Runs = 0;
        int h2Runs = 0;
        int h1Effects = 0;
        int h2Effects = 0;
        bool h2Fails = true;

        bus.Subscribe(
            new HandlerRegistration("h1", "m1", "h1", "BookPlacedOnHold"),
            _ =>
            {
                h1Runs += 1;
                h1Effects += 1;
            });
        bus.Subscribe(
            new HandlerRegistration("h2", "m2", "h2", "BookPlacedOnHold"),
            _ =>
            {
                h2Runs += 1;
                if (h2Fails)
                {
                    h2Fails = false;
                    throw new InvalidOperationException("h2 failed before any effect");
                }

                h2Effects += 1;
            });
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);
        AppendTo(m1.Outbox, MakeEvent("BookPlacedOnHold", "event-1", "aggregate-1"), "m1");

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => dispatcher.DispatchOnce());
        StringAssert.Contains(error.Message, "crash");
        Assert.AreEqual(1, h1Runs);
        Assert.AreEqual(1, h2Runs);
        Assert.AreEqual(1, h1Effects);
        Assert.AreEqual(0, h2Effects);
        Assert.IsTrue(m1.Receipts.Has("event-1", "h1"));
        Assert.IsFalse(m2.Receipts.Has("event-1", "h2"));
        Assert.IsFalse(m1.Outbox.IsSent("event-1"));

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.AreEqual(1, h1Runs);
        Assert.AreEqual(2, h2Runs);
        Assert.AreEqual(1, h1Effects);
        Assert.AreEqual(1, h2Effects);
        Assert.IsTrue(m2.Receipts.Has("event-1", "h2"));
        Assert.IsTrue(m1.Outbox.IsSent("event-1"));
    }

    [TestMethod(DisplayName = "a crash in failed() before a handler commit rolls its effect back")]
    public void ACrashInFailedBeforeAHandlerCommitRollsItsEffectBack()
    {
        CounterStore counter = new CounterStore();
        Manifest m1Manifest = ManifestFor(
            "publisher", "BookPlacedOnHold", "h1", "BookPlacedOnHold");
        Manifest m2Manifest = ManifestFor(handleComponent: "h2", handleType: "BookPlacedOnHold");
        MemoryModule m1 = Memory.CreateMemoryModule(m1Manifest);
        MemoryModule m2 = Memory.CreateMemoryModule(m2Manifest);
        Transaction m2Transaction = Memory.CreateTransaction(counter, m2.Outbox, m2.Receipts);
        CrashOnFailedOutbox crashing = new CrashOnFailedOutbox(m1.Outbox);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["m1"] = new ModuleWithPorts(
                    m1Manifest, crashing, m1.Receipts, m1.Transaction),
                ["m2"] = new ModuleWithPorts(
                    m2Manifest, m2.Outbox, m2.Receipts, m2Transaction),
            }));
        int h1Runs = 0;
        int h2Runs = 0;
        bool h2Fails = true;

        bus.Subscribe(
            new HandlerRegistration("h1", "m1", "h1", "BookPlacedOnHold"),
            _ => { h1Runs += 1; });
        bus.Subscribe(
            new HandlerRegistration("h2", "m2", "h2", "BookPlacedOnHold"),
            _ =>
            {
                h2Runs += 1;
                counter.Increment();
                if (h2Fails)
                {
                    h2Fails = false;
                    throw new InvalidOperationException("h2 failed before commit");
                }
            });
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);
        AppendTo(m1.Outbox, MakeEvent("BookPlacedOnHold", "event-1", "aggregate-1"), "m1");

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => dispatcher.DispatchOnce());
        StringAssert.Contains(error.Message, "crash");
        Assert.AreEqual(1, h1Runs);
        Assert.AreEqual(1, h2Runs);
        Assert.AreEqual(0L, counter.Value());
        Assert.IsTrue(m1.Receipts.Has("event-1", "h1"));
        Assert.IsFalse(m2.Receipts.Has("event-1", "h2"));
        Assert.IsFalse(m1.Outbox.IsSent("event-1"));

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.AreEqual(1, h1Runs);
        Assert.AreEqual(2, h2Runs);
        Assert.AreEqual(1L, counter.Value());
        Assert.IsTrue(m2.Receipts.Has("event-1", "h2"));
        Assert.IsTrue(m1.Outbox.IsSent("event-1"));
    }

    [TestMethod(DisplayName = "a handler that throws twice succeeds on the third due attempt")]
    public void AHandlerThatThrowsTwiceSucceedsOnTheThirdDueAttempt()
    {
        Manifest lendingManifest = ManifestFor("patron", "BookPlacedOnHold");
        Manifest bookManifest = ManifestFor(handleComponent: "book", handleType: "BookPlacedOnHold");
        MemoryModule lending = Memory.CreateMemoryModule(lendingManifest);
        MemoryModule book = Memory.CreateMemoryModule(bookManifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = lending,
                ["book"] = book,
            }));
        int calls = 0;

        bus.Subscribe(
            new HandlerRegistration("flaky", "book", "book", "BookPlacedOnHold"),
            _ =>
            {
                calls += 1;
                if (calls < 3) throw new InvalidOperationException("temporary failure");
            });
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);

        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "event-1", "aggregate-1"));

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.AreEqual(1, calls);
        Assert.AreEqual(1, lending.Outbox.Attempts("event-1", "flaky"));
        Assert.AreEqual(100L, lending.Outbox.NextAttempt("event-1", "flaky"));

        Assert.AreEqual(0, dispatcher.DispatchOnce());
        Assert.AreEqual(1, calls);

        clock.Advance(99);
        Assert.AreEqual(0, dispatcher.DispatchOnce());
        Assert.AreEqual(1, calls);

        clock.Advance(1);
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.AreEqual(2, calls);
        Assert.AreEqual(2, lending.Outbox.Attempts("event-1", "flaky"));
        Assert.AreEqual(300L, lending.Outbox.NextAttempt("event-1", "flaky"));

        Assert.AreEqual(0, dispatcher.DispatchOnce());
        clock.Advance(199);
        Assert.AreEqual(0, dispatcher.DispatchOnce());
        Assert.AreEqual(2, calls);

        clock.Advance(1);
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.AreEqual(3, calls);
        Assert.IsTrue(book.Receipts.Has("event-1", "flaky"));
        Assert.IsTrue(lending.Outbox.IsSent("event-1"));
    }

    [TestMethod(DisplayName = "only the failing handler is retried while the successful handler keeps its receipt")]
    public void OnlyTheFailingHandlerIsRetriedWhileTheSuccessfulHandlerKeepsItsReceipt()
    {
        Manifest m1Manifest = ManifestFor(
            "publisher", "BookPlacedOnHold", "h1", "BookPlacedOnHold");
        Manifest m2Manifest = ManifestFor(handleComponent: "h2", handleType: "BookPlacedOnHold");
        MemoryModule m1 = Memory.CreateMemoryModule(m1Manifest);
        MemoryModule m2 = Memory.CreateMemoryModule(m2Manifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["m1"] = m1,
                ["m2"] = m2,
            }));
        int h1Runs = 0;
        int h2Runs = 0;
        int h2Effects = 0;
        int h2Fails = 2;

        bus.Subscribe(
            new HandlerRegistration("h1", "m1", "h1", "BookPlacedOnHold"),
            _ => { h1Runs += 1; });
        bus.Subscribe(
            new HandlerRegistration("h2", "m2", "h2", "BookPlacedOnHold"),
            _ =>
            {
                h2Runs += 1;
                if (h2Fails > 0)
                {
                    h2Fails -= 1;
                    throw new InvalidOperationException("h2 temporary failure");
                }

                h2Effects += 1;
            });
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);
        AppendTo(m1.Outbox, MakeEvent("BookPlacedOnHold", "event-1", "aggregate-1"), "m1");

        Assert.AreEqual(2, dispatcher.DispatchOnce());
        Assert.AreEqual(1, h1Runs);
        Assert.AreEqual(1, h2Runs);
        Assert.AreEqual(1, m1.Outbox.Attempts("event-1", "h2"));
        OutboxRow afterFirst = m1.Outbox.Stored()[0];
        Assert.AreEqual(1, afterFirst.Attempts.Count);
        Assert.AreEqual(1, afterFirst.Attempts["h2"]);

        clock.Advance(100);
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.AreEqual(1, h1Runs);
        Assert.AreEqual(2, h2Runs);
        Assert.AreEqual(2, m1.Outbox.Attempts("event-1", "h2"));
        OutboxRow afterSecond = m1.Outbox.Stored()[0];
        Assert.AreEqual(1, afterSecond.Attempts.Count);
        Assert.AreEqual(2, afterSecond.Attempts["h2"]);

        clock.Advance(200);
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.AreEqual(1, h1Runs);
        Assert.AreEqual(3, h2Runs);
        Assert.AreEqual(1, h2Effects);
        Assert.IsTrue(m1.Receipts.Has("event-1", "h1"));
        Assert.IsTrue(m2.Receipts.Has("event-1", "h2"));
        Assert.IsTrue(m1.Outbox.IsSent("event-1"));
    }

    [TestMethod(DisplayName = "with maxAttempts 2 the failing handler is dead-lettered and the other receipt stays")]
    public void WithMaxAttempts2TheFailingHandlerIsDeadLetteredAndTheOtherReceiptStays()
    {
        Manifest m1Manifest = ManifestFor(
            "publisher", "BookPlacedOnHold", "h1", "BookPlacedOnHold");
        Manifest m2Manifest = ManifestFor(handleComponent: "h2", handleType: "BookPlacedOnHold");
        MemoryModule m1 = Memory.CreateMemoryModule(m1Manifest);
        MemoryModule m2 = Memory.CreateMemoryModule(m2Manifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["m1"] = m1,
                ["m2"] = m2,
            }));
        int h1Runs = 0;
        int h2Runs = 0;

        bus.Subscribe(
            new HandlerRegistration("h1", "m1", "h1", "BookPlacedOnHold"),
            _ => { h1Runs += 1; });
        bus.Subscribe(
            new HandlerRegistration("h2", "m2", "h2", "BookPlacedOnHold"),
            _ =>
            {
                h2Runs += 1;
                throw new InvalidOperationException("h2 permanent failure");
            });
        bus.Seal();

        Dispatcher dispatcher = Dispatchers.CreateDispatcher(new DispatcherOptions(bus, clock, 2));
        AppendTo(m1.Outbox, MakeEvent("BookPlacedOnHold", "event-1", "aggregate-1"), "m1");

        Assert.AreEqual(2, dispatcher.DispatchOnce());
        Assert.AreEqual(1, h1Runs);
        Assert.AreEqual(1, h2Runs);
        Assert.AreEqual(1, m1.Outbox.Attempts("event-1", "h2"));
        Assert.IsTrue(m1.Receipts.Has("event-1", "h1"));

        clock.Advance(100);
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.AreEqual(1, h1Runs);
        Assert.AreEqual(2, h2Runs);
        Assert.IsTrue(m1.Outbox.IsDeadLettered("event-1", "h2"));
        Assert.AreEqual(2, m1.Outbox.Attempts("event-1", "h2"));
        Assert.IsTrue(m1.Receipts.Has("event-1", "h1"));
        Assert.IsFalse(m2.Receipts.Has("event-1", "h2"));
        Assert.IsFalse(m1.Outbox.IsSent("event-1"));
        Assert.IsTrue(m1.Outbox.IsAggregateHeld("m1", "aggregate-1"));

        clock.Advance(100000);
        Assert.AreEqual(0, dispatcher.DispatchOnce());
    }

    [TestMethod(DisplayName = "dead letters after five attempts, holding the aggregate but not the module")]
    public void DeadLettersAfterFiveAttemptsHoldingTheAggregateButNotTheModule()
    {
        Manifest lendingManifest = ManifestFor("patron", "BookPlacedOnHold");
        Manifest bookManifest = ManifestFor(handleComponent: "book", handleType: "BookPlacedOnHold");
        MemoryModule lending = Memory.CreateMemoryModule(lendingManifest);
        MemoryModule book = Memory.CreateMemoryModule(bookManifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = lending,
                ["book"] = book,
            }));
        List<string> delivered = new List<string>();

        bus.Subscribe(
            new HandlerRegistration("book-handler", "book", "book", "BookPlacedOnHold"),
            @event =>
            {
                if (@event.AggregateId == "aggregate-a")
                {
                    throw new InvalidOperationException("permanent failure");
                }

                delivered.Add(@event.EventId);
            });
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);

        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "a-1", "aggregate-a"));
        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "a-2", "aggregate-a"));
        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "b-1", "aggregate-b"));

        // Review fix: a-2 never runs while a-1 waits (ordering per aggregate), so each pass runs a-1
        // only, plus b-1 in the first. The worker's version expected a-2 to be tried alongside a-1.
        Assert.AreEqual(2, dispatcher.DispatchOnce());
        CollectionAssert.AreEqual(new string[] { "b-1" }, delivered);

        clock.Advance(100);
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        clock.Advance(200);
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        clock.Advance(400);
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        clock.Advance(800);
        Assert.AreEqual(1, dispatcher.DispatchOnce());

        Assert.IsTrue(lending.Outbox.IsDeadLettered("a-1", "book-handler"));
        Assert.IsTrue(lending.Outbox.IsAggregateHeld("lending", "aggregate-a"));
        Assert.AreEqual(5, lending.Outbox.Attempts("a-1", "book-handler"));
        Assert.AreEqual(0, lending.Outbox.Attempts("a-2", "book-handler"));
        Assert.IsFalse(lending.Outbox.IsSent("a-2"));
        Assert.IsTrue(lending.Outbox.IsSent("b-1"));

        clock.Advance(100000);
        Assert.AreEqual(0, dispatcher.DispatchOnce());
        CollectionAssert.AreEqual(new string[] { "b-1" }, delivered);
        Assert.IsFalse(lending.Outbox.IsSent("a-2"));

        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "b-2", "aggregate-b"));
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        CollectionAssert.AreEqual(new string[] { "b-1", "b-2" }, delivered);
        Assert.IsTrue(lending.Outbox.IsSent("b-2"));
        Assert.IsFalse(lending.Outbox.IsSent("a-2"));
        Assert.AreEqual(0, lending.Outbox.Attempts("a-2", "book-handler"));
    }

    [TestMethod(DisplayName = "a handler-published event waits a pass and rolls back with the receipt")]
    public void AHandlerPublishedEventWaitsAPassAndRollsBackWithTheReceipt()
    {
        Manifest lendingManifest = new Manifest(
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["patron"] = new string[] { "BookPlacedOnHold" },
                ["book"] = new string[] { "BookDuplicateHoldFound" },
            },
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["book"] = new string[] { "BookPlacedOnHold" },
                ["patron"] = new string[] { "BookDuplicateHoldFound" },
            });
        MemoryModule lending = Memory.CreateMemoryModule(lendingManifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = lending,
            }));
        Publisher publishFollowed = bus.PublisherFor("lending", "book");
        List<string> log = new List<string>();

        bus.Subscribe(
            new HandlerRegistration("book-handler", "lending", "book", "BookPlacedOnHold"),
            @event =>
            {
                publishFollowed(
                    MakeEvent("BookDuplicateHoldFound", "followed", @event.AggregateId));
                log.Add($"book:{@event.EventId}");
            });
        bus.Subscribe(
            new HandlerRegistration(
                "patron-handler", "lending", "patron", "BookDuplicateHoldFound"),
            @event => log.Add($"patron:{@event.EventId}"));
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);

        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "placed", "aggregate-1"));

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        CollectionAssert.AreEqual(new string[] { "book:placed" }, log);
        Assert.IsTrue(lending.Outbox.IsSent("placed"));
        Assert.IsTrue(lending.Receipts.Has("placed", "book-handler"));
        Assert.AreEqual(2, lending.Outbox.Stored().Count);
        Assert.IsFalse(lending.Outbox.IsSent("followed"));

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        CollectionAssert.AreEqual(new string[] { "book:placed", "patron:followed" }, log);
        Assert.IsTrue(lending.Outbox.IsSent("followed"));
        Assert.IsTrue(lending.Receipts.Has("followed", "patron-handler"));

        MemoryModule rolledBack = Memory.CreateMemoryModule(lendingManifest);
        Bus throwingBus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = rolledBack,
            }));
        Publisher publishLost = throwingBus.PublisherFor("lending", "book");

        throwingBus.Subscribe(
            new HandlerRegistration("book-handler", "lending", "book", "BookPlacedOnHold"),
            _ =>
            {
                publishLost(MakeEvent("BookDuplicateHoldFound", "lost", "aggregate-2"));
                throw new InvalidOperationException("handler failed after publishing");
            });
        throwingBus.Subscribe(
            new HandlerRegistration(
                "patron-handler", "lending", "patron", "BookDuplicateHoldFound"),
            _ => { });
        throwingBus.Seal();

        Dispatcher throwingDispatcher = MakeDispatcher(throwingBus, clock);

        Append(rolledBack.Outbox, MakeEvent("BookPlacedOnHold", "placed-2", "aggregate-2"));

        Assert.AreEqual(1, throwingDispatcher.DispatchOnce());
        Assert.AreEqual(1, rolledBack.Outbox.Stored().Count);
        OutboxRow rolledBackRow = rolledBack.Outbox.Stored()[0];
        Assert.AreEqual("placed-2", rolledBackRow.Event.EventId);
        Assert.IsFalse(rolledBack.Receipts.Has("placed-2", "book-handler"));
        Assert.AreEqual(1, rolledBack.Outbox.Attempts("placed-2", "book-handler"));
    }

    [TestMethod(DisplayName = "an event a handler publishes is not dispatched in the same pass")]
    public void AnEventAHandlerPublishesIsNotDispatchedInTheSamePass()
    {
        Manifest aManifest = ManifestFor("source", "PlacedOnHold");
        Manifest zManifest = new Manifest(
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["z"] = new string[] { "Followed" },
            },
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["za"] = new string[] { "PlacedOnHold" },
                ["zb"] = new string[] { "Followed" },
            });
        MemoryModule a = Memory.CreateMemoryModule(aManifest);
        MemoryModule z = Memory.CreateMemoryModule(zManifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["a"] = a,
                ["z"] = z,
            }));
        Publisher publishFollowed = bus.PublisherFor("z", "z");
        List<string> seen = new List<string>();

        bus.Subscribe(
            new HandlerRegistration("za", "z", "za", "PlacedOnHold"),
            @event => publishFollowed(MakeEvent("Followed", "followed", @event.AggregateId)));
        bus.Subscribe(
            new HandlerRegistration("zb", "z", "zb", "Followed"),
            @event => seen.Add(@event.EventId));
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);
        AppendTo(a.Outbox, MakeEvent("PlacedOnHold", "placed", "aggregate-1"), "a", "source");

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        CollectionAssert.AreEqual(Array.Empty<string>(), seen);
        Assert.IsTrue(a.Outbox.IsSent("placed"));
        Assert.IsFalse(z.Outbox.IsSent("followed"));

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        CollectionAssert.AreEqual(new string[] { "followed" }, seen);
        Assert.IsTrue(z.Outbox.IsSent("followed"));
    }

    [TestMethod(DisplayName = "modules run in name order with FIFO within each module")]
    public void ModulesRunInNameOrderWithFifoWithinEachModule()
    {
        Manifest m1Manifest = ManifestFor("publisher", "Event", "recorder", "Event");
        Manifest m2Manifest = ManifestFor("publisher", "Event");
        MemoryModule m1 = Memory.CreateMemoryModule(m1Manifest);
        MemoryModule m2 = Memory.CreateMemoryModule(m2Manifest);
        FakeClock clock = new FakeClock();
        // Review fix (re-review S4b): m2 is inserted first, so only sorting by name puts m1 first.
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["m2"] = m2,
                ["m1"] = m1,
            }));
        List<string> seen = new List<string>();

        bus.Subscribe(
            new HandlerRegistration("recorder", "m1", "recorder", "Event"),
            @event => seen.Add(@event.EventId));
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);
        AppendTo(m2.Outbox, MakeEvent("Event", "m2-row1", "m2-a1"), "m2");
        AppendTo(m2.Outbox, MakeEvent("Event", "m2-row2", "m2-a2"), "m2");
        AppendTo(m1.Outbox, MakeEvent("Event", "m1-row1", "m1-a1"), "m1");
        AppendTo(m1.Outbox, MakeEvent("Event", "m1-row2", "m1-a2"), "m1");

        Assert.AreEqual(4, dispatcher.DispatchOnce());
        CollectionAssert.AreEqual(
            new string[] { "m1-row1", "m1-row2", "m2-row1", "m2-row2" },
            seen);
        Assert.IsTrue(m1.Outbox.IsSent("m1-row1"));
        Assert.IsTrue(m1.Outbox.IsSent("m1-row2"));
        Assert.IsTrue(m2.Outbox.IsSent("m2-row1"));
        Assert.IsTrue(m2.Outbox.IsSent("m2-row2"));
    }

    [TestMethod(DisplayName = "a row with no subscribed handlers is marked sent without a run")]
    public void ARowWithNoSubscribedHandlersIsMarkedSentWithoutARun()
    {
        Manifest lendingManifest = ManifestFor("patron", "PatronCreated");
        MemoryModule lending = Memory.CreateMemoryModule(lendingManifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = lending,
            }));
        bus.Seal();
        Dispatcher dispatcher = MakeDispatcher(bus, clock);

        Append(lending.Outbox, MakeEvent("PatronCreated", "event-1", "aggregate-1"));

        Assert.AreEqual(0, dispatcher.DispatchOnce());
        Assert.IsTrue(lending.Outbox.IsSent("event-1"));
    }

    // Review addition: ordering is per publishing aggregate. A row waiting for its retry must hold the
    // later rows of the same aggregate (in the same pass and in later ones), not another aggregate's.
    [TestMethod(DisplayName = "a row waiting for a retry holds later rows of its aggregate only")]
    public void ARowWaitingForARetryHoldsLaterRowsOfItsAggregateOnly()
    {
        Manifest lendingManifest = ManifestFor("patron", "BookPlacedOnHold");
        Manifest bookManifest = ManifestFor(handleComponent: "book", handleType: "BookPlacedOnHold");
        MemoryModule lending = Memory.CreateMemoryModule(lendingManifest);
        MemoryModule book = Memory.CreateMemoryModule(bookManifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = lending,
                ["book"] = book,
            }));
        List<string> seen = new List<string>();
        bool failedOnce = false;

        bus.Subscribe(
            new HandlerRegistration("book-holds", "book", "book", "BookPlacedOnHold"),
            @event =>
            {
                if (@event.EventId == "a-1" && !failedOnce)
                {
                    failedOnce = true;
                    throw new InvalidOperationException("temporary failure");
                }

                seen.Add(@event.EventId);
            });
        bus.Seal();
        Dispatcher dispatcher = MakeDispatcher(bus, clock);
        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "a-1", "aggregate-a"));
        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "a-2", "aggregate-a"));
        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "b-1", "aggregate-b"));

        dispatcher.DispatchOnce();
        CollectionAssert.AreEqual(
            new string[] { "b-1" },
            seen,
            "a-2 must not overtake a-1 in the same pass");
        clock.Advance(50);
        dispatcher.DispatchOnce();
        CollectionAssert.AreEqual(
            new string[] { "b-1" },
            seen,
            "a-2 must not overtake a-1 while a-1 waits");
        clock.Advance(50);
        dispatcher.DispatchOnce();
        CollectionAssert.AreEqual(new string[] { "b-1", "a-1", "a-2" }, seen);
    }

    // Lead review: a DuplicateReceiptError for another (event, handler) pair, raised by the handler
    // itself, is an ordinary failure, not a delivery.
    [TestMethod(DisplayName = "a handler raising a DuplicateReceiptError for another pair is a failure")]
    public void AHandlerRaisingADuplicateReceiptErrorForAnotherPairIsAFailure()
    {
        Manifest lendingManifest = ManifestFor(
            "patron", "PatronCreated", "patron", "PatronCreated");
        MemoryModule lending = Memory.CreateMemoryModule(lendingManifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = lending,
            }));
        bus.Subscribe(
            new HandlerRegistration("h1", "lending", "patron", "PatronCreated"),
            _ => throw new DuplicateReceiptError("other-event", "h1"));
        bus.Seal();
        Dispatcher dispatcher = MakeDispatcher(bus, clock);

        Append(lending.Outbox, MakeEvent("PatronCreated", "event-1", "aggregate-1"));

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.IsFalse(lending.Outbox.IsSent("event-1"));
        Assert.AreEqual(1, lending.Outbox.Attempts("event-1", "h1"));
        Assert.IsFalse(lending.Receipts.Has("event-1", "h1"));
    }

    [TestMethod(DisplayName = "a receipt whose has() missed once still delivers once and marks the row sent")]
    public void AReceiptWhoseHasMissedOnceStillDeliversOnceAndMarksTheRowSent()
    {
        Manifest manifest = ManifestFor(
            "publisher", "PatronCreated", "recorder", "PatronCreated");
        MemoryOutbox outbox = new MemoryOutbox();
        MemoryReceiptStore receipts = new MemoryReceiptStore();
        CounterStore counter = new CounterStore();
        Transaction transaction = Memory.CreateTransaction(counter, outbox, receipts);
        DomainEvent @event = MakeEvent("PatronCreated", "event-1", "aggregate-1");

        outbox.Append(new OutboxEntry(@event, new PublisherIdentity("m", "publisher")));
        transaction.Run(() =>
        {
            counter.Increment();
            receipts.Record("event-1", "recorder");
        });

        Assert.AreEqual(1L, counter.Value());
        Assert.IsTrue(receipts.Has("event-1", "recorder"));
        Assert.IsFalse(outbox.IsSent("event-1"));

        ForgetOnceReceiptStore forgetting =
            new ForgetOnceReceiptStore(receipts, "event-1", "recorder");
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["m"] = new ModuleWithPorts(manifest, outbox, forgetting, transaction),
            }));
        int runs = 0;

        bus.Subscribe(
            new HandlerRegistration("recorder", "m", "recorder", "PatronCreated"),
            _ =>
            {
                runs += 1;
                counter.Increment();
            });
        bus.Seal();

        Dispatcher dispatcher = MakeDispatcher(bus, clock);
        Assert.AreEqual(1, dispatcher.DispatchOnce());
        Assert.AreEqual(1, runs);
        Assert.AreEqual(1L, counter.Value());
        OutboxRow sentRow = outbox.Stored()[0];
        Assert.AreEqual(0, sentRow.Attempts.Count);
        Assert.IsTrue(outbox.IsSent("event-1"));
        Assert.IsTrue(receipts.Has("event-1", "recorder"));
    }

    // Review R5 of J07-2, ported for J07-4: the flow tests show the recorder working on the happy path only.
    // These are the dispatcher's own rules: a delivery is recorded before its handler runs, a retried delivery
    // is recorded again, and a delivery the receipt skips or an event no handler takes records nothing.
    [TestMethod(DisplayName = "G5: the dispatcher records a delivery before its handler, again on a retry, and nothing for a held receipt or an unhandled event")]
    public void G5TheDispatcherRecordsADeliveryBeforeItsHandlerAgainOnARetryAndNothingForAHeldReceiptOrAnUnhandledEvent()
    {
        Manifest lendingManifest = new Manifest(
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["patron"] = new string[] { "BookPlacedOnHold", "PatronCreated" },
            },
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal));
        Manifest bookManifest = ManifestFor(handleComponent: "book", handleType: "BookPlacedOnHold");
        MemoryModule lending = Memory.CreateMemoryModule(lendingManifest);
        MemoryModule book = Memory.CreateMemoryModule(bookManifest);
        FakeClock clock = new FakeClock();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = lending,
                ["book"] = book,
            }));
        List<string> seen = new List<string>();
        int calls = 0;

        bus.Subscribe(
            new HandlerRegistration("flaky", "book", "book", "BookPlacedOnHold"),
            @event =>
            {
                calls += 1;
                seen.Add("handler " + @event.EventId);
                if (calls == 1) throw new InvalidOperationException("temporary failure");
            });
        bus.Seal();

        Dispatcher dispatcher = Dispatchers.CreateDispatcher(
            new DispatcherOptions(bus, clock, 5, new ListRecorder(seen)));

        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "event-1", "aggregate-1"));
        Append(lending.Outbox, MakeEvent("PatronCreated", "event-2", "aggregate-2"));
        Append(lending.Outbox, MakeEvent("BookPlacedOnHold", "event-3", "aggregate-3"));
        // event-3 was delivered before a crash: its receipt exists, so the delivery is skipped.
        book.Receipts.Record("event-3", "flaky");

        Assert.AreEqual(1, dispatcher.DispatchOnce());
        clock.Advance(100);
        Assert.AreEqual(1, dispatcher.DispatchOnce());

        CollectionAssert.AreEqual(
            new string[]
            {
                "patron book event BookPlacedOnHold event-1",
                "handler event-1",
                "patron book event BookPlacedOnHold event-1",
                "handler event-1",
            },
            seen);
        Assert.IsTrue(lending.Outbox.IsSent("event-2"));
        Assert.IsTrue(lending.Outbox.IsSent("event-3"));
    }

    private static Manifest ManifestFor(
        string? publishComponent = null,
        string? publishType = null,
        string? handleComponent = null,
        string? handleType = null)
    {
        Dictionary<string, IReadOnlyList<string>> publishes =
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal);
        Dictionary<string, IReadOnlyList<string>> handles =
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal);
        if (publishComponent != null) publishes[publishComponent] = new string[] { publishType! };
        if (handleComponent != null) handles[handleComponent] = new string[] { handleType! };
        return new Manifest(publishes, handles);
    }

    private static DomainEvent MakeEvent(string type, string eventId, string aggregateId)
    {
        return new DomainEvent(
            eventId,
            type,
            1,
            0,
            aggregateId,
            null,
            "correlation-1",
            new Dictionary<string, object?>(StringComparer.Ordinal));
    }

    private static Dispatcher MakeDispatcher(Bus bus, Clock clock)
    {
        return Dispatchers.CreateDispatcher(new DispatcherOptions(bus, clock, 5));
    }

    private static void Append(MemoryOutbox outbox, DomainEvent @event, string component = "patron")
    {
        outbox.Append(new OutboxEntry(@event, new PublisherIdentity("lending", component)));
    }

    private static void AppendTo(
        MemoryOutbox outbox,
        DomainEvent @event,
        string module,
        string component = "publisher")
    {
        outbox.Append(new OutboxEntry(@event, new PublisherIdentity(module, component)));
    }

    // The flow recorder the G5 test reads: each message as one line, in the order recorded.
    private sealed class ListRecorder : FlowRecorder
    {
        private readonly List<string> _seen;

        public ListRecorder(List<string> seen) => _seen = seen;

        public void Record(FlowMessage message)
        {
            _seen.Add(message.Sender + " " + message.Receiver + " " + message.Kind + " " + message.Name + " " + message.Publication);
        }
    }

    private sealed class CrashOnceOutbox : OutboxStore
    {
        private readonly MemoryOutbox _inner;
        private bool _crashed;

        public CrashOnceOutbox(MemoryOutbox inner) => _inner = inner;

        public OutboxRow Append(OutboxEntry row) => _inner.Append(row);

        public IReadOnlyList<OutboxRow> Due(long now) => _inner.Due(now);

        public void MarkSent(string eventId)
        {
            if (!_crashed)
            {
                _crashed = true;
                throw new InvalidOperationException("crash before markSent");
            }

            _inner.MarkSent(eventId);
        }

        public void Failed(
            string eventId,
            string handlerId,
            Exception error,
            int attempt,
            long nextAttemptAt)
        {
            _inner.Failed(eventId, handlerId, error, attempt, nextAttemptAt);
        }

        public void DeadLetter(string eventId, string handlerId, Exception error, int attempt)
        {
            _inner.DeadLetter(eventId, handlerId, error, attempt);
        }
    }

    private sealed class CrashOnFailedOutbox : OutboxStore
    {
        private readonly MemoryOutbox _inner;
        private bool _crashed;

        public CrashOnFailedOutbox(MemoryOutbox inner) => _inner = inner;

        public OutboxRow Append(OutboxEntry row) => _inner.Append(row);

        public IReadOnlyList<OutboxRow> Due(long now) => _inner.Due(now);

        public void MarkSent(string eventId) => _inner.MarkSent(eventId);

        public void Failed(
            string eventId,
            string handlerId,
            Exception error,
            int attempt,
            long nextAttemptAt)
        {
            if (!_crashed)
            {
                _crashed = true;
                throw new InvalidOperationException("crash in failed");
            }

            _inner.Failed(eventId, handlerId, error, attempt, nextAttemptAt);
        }

        public void DeadLetter(string eventId, string handlerId, Exception error, int attempt)
        {
            _inner.DeadLetter(eventId, handlerId, error, attempt);
        }
    }

    private sealed class CounterStore : SnapshotStore
    {
        private long _current;

        public void Increment() => _current += 1;

        public long Value() => _current;

        public object Snapshot() => _current;

        public void Restore(object state)
        {
            // The snapshot is this store's own boxed long.
            _current = (long)state;
        }
    }

    private sealed class ForgetOnceReceiptStore : ReceiptStore
    {
        private readonly ReceiptStore _inner;
        private readonly string _eventId;
        private readonly string _handlerId;
        private bool _forgotten;

        public ForgetOnceReceiptStore(ReceiptStore inner, string eventId, string handlerId)
        {
            _inner = inner;
            _eventId = eventId;
            _handlerId = handlerId;
        }

        public bool Has(string eventId, string handlerId)
        {
            if (!_forgotten && eventId == _eventId && handlerId == _handlerId)
            {
                _forgotten = true;
                return false;
            }

            return _inner.Has(eventId, handlerId);
        }

        public void Record(string eventId, string handlerId) => _inner.Record(eventId, handlerId);
    }

    private sealed class ModuleWithPorts : ModulePorts
    {
        public ModuleWithPorts(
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
