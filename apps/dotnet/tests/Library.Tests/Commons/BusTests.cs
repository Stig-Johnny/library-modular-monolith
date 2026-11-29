using Library.Commons;
using Library.Tests.Support;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Library.Tests.Commons;

[TestClass]
public sealed class BusTests
{
    [TestMethod(DisplayName = "seal passes when registered handlers match the manifests")]
    public void SealPassesWhenRegisteredHandlersMatchTheManifests()
    {
        MemoryModule lending = Memory.CreateMemoryModule(LendingManifest());
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));

        bus.Subscribe(
            new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"),
            _ => { });

        bus.Seal();

        Assert.IsTrue(bus.IsSealed());
        IReadOnlyList<string> names = bus.ModuleNames();
        CollectionAssert.AreEqual(new string[] { "lending" }, new List<string>(names));
        AssertNotMutable(names, "mutated");
        Assert.AreSame(lending, bus.Ports("lending"));
        IReadOnlyList<RegisteredHandler> handlers = bus.HandlersFor("BookPlacedOnHold");
        Assert.AreEqual(1, handlers.Count);
        Assert.AreEqual("hold-handler", handlers[0].HandlerId);
        AssertNotMutable(handlers, handlers[0]);
        IReadOnlyList<RegisteredHandler> unknown = bus.HandlersFor("Unknown");
        Assert.AreEqual(0, unknown.Count);
        AssertNotMutable(unknown, handlers[0]);
    }

    [TestMethod(DisplayName = "seal lists missing, extra and duplicate handlers")]
    public void SealListsMissingExtraAndDuplicateHandlers()
    {
        MemoryModule lending = Memory.CreateMemoryModule(new Manifest(
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["patron"] = new string[] { "BookPlacedOnHold" },
            },
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["book"] = new string[] { "BookPlacedOnHold", "BookHoldCanceled" },
            }));
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));

        bus.Subscribe(
            new HandlerRegistration("h1", "lending", "book", "BookPlacedOnHold"),
            _ => { });
        bus.Subscribe(
            new HandlerRegistration("h2", "lending", "book", "BookCheckedOut"),
            _ => { });
        bus.Subscribe(
            new HandlerRegistration("h1", "lending", "dailysheet", "BookHoldCanceled"),
            _ => { });

        string[] problems = new string[]
        {
            "duplicate handlerId: h1",
            "handler not in manifest: BookCheckedOut -> book (lending)",
            "handler not in manifest: BookHoldCanceled -> dailysheet (lending)",
            "missing handler: BookHoldCanceled -> book (lending)",
        };

        WiringError error = Assert.ThrowsExactly<WiringError>(() => bus.Seal());
        CollectionAssert.AreEqual(problems, new List<string>(error.Problems));
        AssertNotMutable(error.Problems, "mutated");
        Assert.AreEqual(
            "wiring differs from manifests: " + string.Join("; ", problems),
            error.Message);
    }

    [TestMethod(DisplayName = "subscribe after seal throws")]
    public void SubscribeAfterSealThrows()
    {
        MemoryModule lending = Memory.CreateMemoryModule(LendingManifest());
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));
        bus.Subscribe(
            new HandlerRegistration("early", "lending", "book", "BookPlacedOnHold"),
            _ => { });
        bus.Seal();

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => bus.Subscribe(
                new HandlerRegistration("late", "lending", "book", "BookPlacedOnHold"),
                _ => { }));

        StringAssert.Contains(error.Message, "after seal");
    }

    [TestMethod(DisplayName = "publisherFor appends allowed events and refuses the rest")]
    public void PublisherForAppendsAllowedEventsAndRefusesTheRest()
    {
        MemoryModule lending = Memory.CreateMemoryModule(LendingManifest());
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));
        Publisher publish = bus.PublisherFor("lending", "patron");
        DomainEvent @event = MakeEvent(
            "BookPlacedOnHold",
            payload: new Dictionary<string, object?>
            {
                ["bookId"] = "book-1",
                ["till"] = 5000L,
            });

        publish(@event);

        IReadOnlyList<OutboxRow> stored = lending.Outbox.Stored();
        Assert.AreEqual(1, stored.Count);
        OutboxRow row = stored[0];
        Assert.AreEqual(1, row.Seq);
        Assert.AreEqual(@event.EventId, row.Event.EventId);
        Assert.AreEqual(@event.Type, row.Event.Type);
        Assert.AreEqual(@event.SchemaVersion, row.Event.SchemaVersion);
        Assert.AreEqual(@event.OccurredAt, row.Event.OccurredAt);
        Assert.AreEqual(@event.AggregateId, row.Event.AggregateId);
        Assert.AreEqual(@event.CausationId, row.Event.CausationId);
        Assert.AreEqual(@event.CorrelationId, row.Event.CorrelationId);
        Assert.AreEqual(2, row.Event.Payload.Count);
        Assert.AreEqual("book-1", row.Event.Payload["bookId"]);
        Assert.AreEqual(5000L, row.Event.Payload["till"]);
        Assert.AreEqual(0, row.Attempts.Count);
        Assert.AreEqual("lending", row.Publisher.Module);
        Assert.AreEqual("patron", row.Publisher.Component);

        PublisherError error = Assert.ThrowsExactly<PublisherError>(
            () => publish(MakeEvent("BookHoldCanceled")));
        Assert.AreEqual(
            "patron (lending) may not publish BookHoldCanceled",
            error.Message);
        Assert.AreEqual(1, lending.Outbox.Stored().Count);
    }

    [TestMethod(DisplayName = "publisherFor refuses an event whose payload breaks the payload rule")]
    public void PublisherForRefusesAnEventWhosePayloadBreaksThePayloadRule()
    {
        MemoryModule lending = Memory.CreateMemoryModule(LendingManifest());
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));
        Publisher publish = bus.PublisherFor("lending", "patron");
        // Built directly: a hand-built event must meet the same payload rule as NewEvent's.
        DomainEvent @event = new DomainEvent(
            "event-bad-payload",
            "BookPlacedOnHold",
            1,
            0,
            "aggregate-1",
            null,
            "correlation-1",
            new Dictionary<string, object?> { ["till"] = 7 });

        ArgumentException error = Assert.ThrowsExactly<ArgumentException>(() => publish(@event));

        StringAssert.Contains(error.Message, "till");
        Assert.AreEqual(0, lending.Outbox.Stored().Count);
    }

    [TestMethod(DisplayName = "handlersFor, moduleNames and ports throw before seal")]
    public void HandlersForModuleNamesAndPortsThrowBeforeSeal()
    {
        MemoryModule lending = Memory.CreateMemoryModule(LendingManifest());
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));

        Assert.IsFalse(bus.IsSealed());
        AssertNotSealed(() => bus.HandlersFor("BookPlacedOnHold"));
        AssertNotSealed(() => bus.ModuleNames());
        AssertNotSealed(() => bus.Ports("lending"));
    }

    [TestMethod(DisplayName = "createDispatcher refuses an unsealed bus and marks nothing sent")]
    public void CreateDispatcherRefusesAnUnsealedBusAndMarksNothingSent()
    {
        MemoryModule lending = Memory.CreateMemoryModule(LendingManifest());
        DomainEvent @event = MakeEvent("BookPlacedOnHold", "event-1");
        lending.Outbox.Append(new OutboxEntry(
            @event,
            new PublisherIdentity("lending", "patron")));
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => Dispatchers.CreateDispatcher(new DispatcherOptions(bus, new FakeClock(), 5)));

        Assert.AreEqual("bus is not sealed", error.Message);
        Assert.IsFalse(lending.Outbox.IsSent("event-1"));
    }

    [TestMethod(DisplayName = "a seal() that throws leaves the bus unsealed")]
    public void ASealThatThrowsLeavesTheBusUnsealed()
    {
        MemoryModule lending = Memory.CreateMemoryModule(LendingManifest());
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));

        Assert.ThrowsExactly<WiringError>(() => bus.Seal());
        Assert.IsFalse(bus.IsSealed());

        bus.Subscribe(
            new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"),
            _ => { });
        bus.Seal();
        Assert.IsTrue(bus.IsSealed());
    }

    [TestMethod(DisplayName = "seal rejects the same registration twice")]
    public void SealRejectsTheSameRegistrationTwice()
    {
        MemoryModule lending = Memory.CreateMemoryModule(new Manifest(
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal),
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["book"] = new string[] { "BookPlacedOnHold" },
            }));
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));
        bus.Subscribe(
            new HandlerRegistration("first", "lending", "book", "BookPlacedOnHold"),
            _ => { });
        bus.Subscribe(
            new HandlerRegistration("second", "lending", "book", "BookPlacedOnHold"),
            _ => { });

        WiringError error = Assert.ThrowsExactly<WiringError>(() => bus.Seal());

        CollectionAssert.AreEqual(
            new string[] { "duplicate registration: BookPlacedOnHold -> book (lending)" },
            new List<string>(error.Problems));
    }

    [TestMethod(DisplayName = "seal rejects a handler for an unknown module")]
    public void SealRejectsAHandlerForAnUnknownModule()
    {
        MemoryModule lending = Memory.CreateMemoryModule();
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));
        bus.Subscribe(
            new HandlerRegistration("ghost", "ghost", "book", "BookPlacedOnHold"),
            _ => { });

        WiringError error = Assert.ThrowsExactly<WiringError>(() => bus.Seal());

        CollectionAssert.AreEqual(
            new string[] { "unknown module: ghost" },
            new List<string>(error.Problems));
    }

    [TestMethod(DisplayName = "seal reports every missing port")]
    public void SealReportsEveryMissingPort()
    {
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = new MissingPorts(),
            }));

        WiringError error = Assert.ThrowsExactly<WiringError>(() => bus.Seal());

        CollectionAssert.AreEqual(
            new string[]
            {
                "missing port: manifest (lending)",
                "missing port: outbox (lending)",
                "missing port: receipts (lending)",
                "missing port: transaction (lending)",
            },
            new List<string>(error.Problems));
    }

    [TestMethod(DisplayName = "publisherFor treats constructor as an ordinary unknown name")]
    public void PublisherForTreatsConstructorAsAnOrdinaryUnknownName()
    {
        MemoryModule lending = Memory.CreateMemoryModule(LendingManifest());
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));
        Publisher publishModule = bus.PublisherFor("constructor", "patron");
        Publisher publishComponent = bus.PublisherFor("lending", "constructor");

        PublisherError moduleError = Assert.ThrowsExactly<PublisherError>(
            () => publishModule(MakeEvent("BookPlacedOnHold")));
        Assert.AreEqual(
            "patron (constructor) may not publish BookPlacedOnHold",
            moduleError.Message);

        Assert.ThrowsExactly<PublisherError>(
            () => publishComponent(MakeEvent("BookPlacedOnHold")));
        Assert.AreEqual(0, lending.Outbox.Stored().Count);
    }

    [TestMethod(DisplayName = "ports and handlersFor treat constructor as an ordinary unknown name")]
    public void PortsAndHandlersForTreatConstructorAsAnOrdinaryUnknownName()
    {
        MemoryModule lending = Memory.CreateMemoryModule(LendingManifest());
        Bus bus = Buses.CreateBus(new BusOptions(
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal) { ["lending"] = lending }));
        bus.Subscribe(
            new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"),
            _ => { });
        bus.Seal();

        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => bus.Ports("constructor"));
        Assert.AreEqual("unknown module: constructor", error.Message);
        Assert.AreEqual(0, bus.HandlersFor("constructor").Count);
    }

    [TestMethod(DisplayName = "a module added to the caller map after createBus is not seen")]
    public void AModuleAddedToTheCallerMapAfterCreateBusIsNotSeen()
    {
        Dictionary<string, ModulePorts> modules =
            new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
            {
                ["lending"] = Memory.CreateMemoryModule(new Manifest(
                    new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal),
                    new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal))),
            };
        Bus bus = Buses.CreateBus(new BusOptions(modules));
        modules["catalogue"] = Memory.CreateMemoryModule(new Manifest(
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal),
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)));
        bus.Seal();

        CollectionAssert.AreEqual(
            new string[] { "lending" },
            new List<string>(bus.ModuleNames()));
        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(
            () => bus.Ports("catalogue"));
        StringAssert.Contains(error.Message, "unknown module: catalogue");
    }

    private static DomainEvent MakeEvent(
        string type,
        string? eventId = null,
        IReadOnlyDictionary<string, object?>? payload = null)
    {
        return new DomainEvent(
            eventId ?? type,
            type,
            1,
            0,
            "aggregate-1",
            null,
            "correlation-1",
            payload ?? new Dictionary<string, object?>());
    }

    private static Manifest LendingManifest()
    {
        return new Manifest(
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["patron"] = new string[] { "BookPlacedOnHold" },
            },
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
            {
                ["book"] = new string[] { "BookPlacedOnHold" },
            });
    }

    private static void AssertNotSealed(Action action)
    {
        InvalidOperationException error = Assert.ThrowsExactly<InvalidOperationException>(action);
        Assert.AreEqual("bus is not sealed", error.Message);
    }

    private static void AssertNotMutable<T>(IReadOnlyList<T> list, T replacement)
    {
        IList<T> mutable = (IList<T>)list;
        Assert.ThrowsExactly<NotSupportedException>(() => mutable[0] = replacement);
    }

    private sealed class MissingPorts : ModulePorts
    {
        public Manifest Manifest => null!;

        public OutboxStore Outbox => null!;

        public ReceiptStore Receipts => null!;

        public Transaction Transaction => null!;
    }
}
