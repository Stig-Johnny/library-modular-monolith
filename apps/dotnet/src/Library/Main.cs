using System.Globalization;
using Library.Catalogue;
using Library.Commons;
using Library.Lending;

namespace Library;

// main.ts: the one place that knows both modules, so neither module has to know the other's database.
public sealed record LibraryDependencies(
    string CatalogueDatabase,
    string LendingDatabase,
    Clock Clock,
    IdGenerator Ids,
    string? FlowLogDirectory = null,
    FlowRecorder? LiveRecorder = null);

// Node's type Library: the name Library already means the namespace here.
public interface LibraryApp : IDisposable
{
    CatalogueFacade Catalogue { get; }

    LendingFacade Lending { get; }

    void Drain();

    // G5: starts recording into <FlowLogDirectory>/dotnet/<flow>.jsonl, truncating it.
    void RecordFlow(string flow);
}

public static class LibraryMain
{
    private const int MaximumDeliveryAttempts = 5;
    private const int MaximumDrainPasses = 100;

    public static void DrainUntilSettled(
        Dispatcher dispatcher,
        IReadOnlyList<OutboxStore> outboxes,
        int maximumPasses)
    {
        // A delivery loop that never settles is a bug to report, not to wait out.
        int passes = 0;
        while (dispatcher.DispatchOnce() > 0)
        {
            passes += 1;
            if (passes >= maximumPasses)
            {
                throw new InvalidOperationException(
                    "drain did not settle after " +
                    maximumPasses.ToString(CultureInfo.InvariantCulture) +
                    " passes");
            }
        }

        // Due skips every row of an aggregate once one of its rows is dead-lettered, so a
        // dead-lettered row is held, not reported here, until P3's dead-letter metrics.
        List<OutboxRow> undelivered = new List<OutboxRow>();
        foreach (OutboxStore outbox in outboxes)
        {
            undelivered.AddRange(outbox.Due(Events.MaxSafeInteger));
        }

        if (undelivered.Count > 0)
        {
            List<string> events = new List<string>();
            foreach (OutboxRow row in undelivered)
            {
                events.Add(row.Event.Type + " " + row.Event.EventId);
            }

            throw new InvalidOperationException(
                "drain left undelivered events: " + string.Join(", ", events.ToArray()));
        }
    }

    public static LibraryApp CreateLibrary(LibraryDependencies dependencies)
    {
        // G5: the app's one recorder, made before the modules so catalogue, lending and the
        // dispatcher all write into whichever flow RecordFlow has opened.
        SwitchingFlowRecorder recorder = new SwitchingFlowRecorder(dependencies.FlowLogDirectory, dependencies.LiveRecorder);

        CatalogueDatabase catalogueDatabase =
            CatalogueDatabase.OpenCatalogue(dependencies.CatalogueDatabase);
        LendingDatabase? lendingDatabase = null;
        try
        {
            lendingDatabase = LendingDatabase.OpenLending(dependencies.LendingDatabase);

            Dictionary<string, ModulePorts> modules =
                new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
                {
                    ["catalogue"] = catalogueDatabase.Ports,
                    ["lending"] = lendingDatabase.Ports,
                };
            Bus bus = Buses.CreateBus(new BusOptions(modules));

            CatalogueFacade catalogue = CatalogueModule.CreateCatalogue(
                new CatalogueDependencies(
                    catalogueDatabase,
                    bus,
                    dependencies.Clock,
                    dependencies.Ids,
                    recorder));
            LendingFacade lending = LendingModule.CreateLending(
                new LendingDependencies(
                    lendingDatabase,
                    bus,
                    dependencies.Clock,
                    dependencies.Ids,
                    recorder));

            bus.Seal();
            Dispatcher dispatcher = Dispatchers.CreateDispatcher(
                new DispatcherOptions(bus, dependencies.Clock, MaximumDeliveryAttempts, recorder));

            return new ComposedLibrary(
                catalogueDatabase,
                lendingDatabase,
                catalogue,
                lending,
                dispatcher,
                recorder);
        }
        catch
        {
            // A failed start must not leave a database file open.
            if (lendingDatabase is not null)
            {
                lendingDatabase.Dispose();
            }

            catalogueDatabase.Dispose();
            throw;
        }
    }

    private sealed class ComposedLibrary : LibraryApp
    {
        private readonly CatalogueDatabase _catalogueDatabase;
        private readonly LendingDatabase _lendingDatabase;
        private readonly Dispatcher _dispatcher;
        private readonly SwitchingFlowRecorder _recorder;

        public ComposedLibrary(
            CatalogueDatabase catalogueDatabase,
            LendingDatabase lendingDatabase,
            CatalogueFacade catalogue,
            LendingFacade lending,
            Dispatcher dispatcher,
            SwitchingFlowRecorder recorder)
        {
            _catalogueDatabase = catalogueDatabase;
            _lendingDatabase = lendingDatabase;
            Catalogue = catalogue;
            Lending = lending;
            _dispatcher = dispatcher;
            _recorder = recorder;
        }

        public CatalogueFacade Catalogue { get; }

        public LendingFacade Lending { get; }

        public void Drain()
        {
            DrainUntilSettled(
                _dispatcher,
                new OutboxStore[]
                {
                    _catalogueDatabase.Ports.Outbox,
                    _lendingDatabase.Ports.Outbox,
                },
                MaximumDrainPasses);
        }

        public void RecordFlow(string flow)
        {
            _recorder.StartFlow(flow);
        }

        // Node's close() order: lending first, the reverse of opening. The finally is C#'s own (Node's
        // close() has none): the catalogue still closes when the lending close throws.
        public void Dispose()
        {
            try
            {
                _lendingDatabase.Dispose();
            }
            finally
            {
                _catalogueDatabase.Dispose();
            }
        }
    }

    // flow-recorder.ts's switching recorder: forwards to the current flow's log, or nowhere before
    // RecordFlow. The log writer is private to this file, as Node's openFlowLog keeps its writer.
    private sealed class SwitchingFlowRecorder : FlowRecorder
    {
        private readonly string? _directory;
        private FlowRecorder _current;

        public SwitchingFlowRecorder(string? directory, FlowRecorder? liveRecorder)
        {
            _directory = directory;
            _current = liveRecorder ?? FlowRecorders.None;
        }

        public void Record(FlowMessage message)
        {
            _current.Record(message);
        }

        public void StartFlow(string flow)
        {
            if (_directory is null)
            {
                throw new InvalidOperationException("RecordFlow needs a flow log directory");
            }

            if (!IsFlowName(flow))
            {
                throw new ArgumentException("not a flow name: " + flow);
            }

            string dotnet = Path.Combine(_directory, "dotnet");
            Directory.CreateDirectory(dotnet);
            string path = Path.Combine(dotnet, flow + ".jsonl");
            // Truncate at once, as Node's openFlowLog does, so an old run's lines never mix in.
            File.WriteAllText(path, string.Empty);
            _current = new FlowLogRecorder(flow, path);
        }

        // ^[a-z][a-z0-9-]*$ without a regex, so the gate's dependency checks see no new API.
        private static bool IsFlowName(string flow)
        {
            if (flow.Length == 0) return false;
            if (flow[0] < 'a' || flow[0] > 'z') return false;
            for (int index = 1; index < flow.Length; index += 1)
            {
                char character = flow[index];
                bool allowed = (character >= 'a' && character <= 'z') ||
                               (character >= '0' && character <= '9') ||
                               character == '-';
                if (!allowed) return false;
            }

            return true;
        }
    }

    // One flow's log: seq starts at 1 and each record appends one \n-terminated line with the keys
    // in flow, seq, sender, receiver, kind, name, publication order (G5, D36).
    private sealed class FlowLogRecorder : FlowRecorder
    {
        private readonly string _flow;
        private readonly string _path;
        private long _seq;

        public FlowLogRecorder(string flow, string path)
        {
            _flow = flow;
            _path = path;
        }

        public void Record(FlowMessage message)
        {
            _seq += 1;
            // Commons formats the line (D36); Main writes it, the only file that may touch files (D50).
            File.AppendAllText(_path, FlowRecords.JsonLine(_flow, _seq, message) + "\n");
        }
    }
}
