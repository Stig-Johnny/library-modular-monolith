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
    IdGenerator Ids);

// Node's type Library: the name Library already means the namespace here.
public interface LibraryApp : IDisposable
{
    CatalogueFacade Catalogue { get; }

    LendingFacade Lending { get; }

    void Drain();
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
        CatalogueDatabase catalogueDatabase =
            CatalogueModule.OpenCatalogue(dependencies.CatalogueDatabase);
        LendingDatabase? lendingDatabase = null;
        try
        {
            lendingDatabase = LendingModule.OpenLending(dependencies.LendingDatabase);

            Dictionary<string, ModulePorts> modules =
                new Dictionary<string, ModulePorts>(StringComparer.Ordinal)
                {
                    ["catalogue"] = catalogueDatabase.Ports,
                    ["lending"] = lendingDatabase.Ports,
                };
            Bus bus = Buses.CreateBus(new BusOptions(modules));

            CatalogueFacade catalogue = CatalogueModule.CreateCatalogue(
                new CatalogueDependencies(catalogueDatabase, bus, dependencies.Clock, dependencies.Ids));
            LendingFacade lending = LendingModule.CreateLending(
                new LendingDependencies(lendingDatabase, bus, dependencies.Clock, dependencies.Ids));

            bus.Seal();
            Dispatcher dispatcher = Dispatchers.CreateDispatcher(
                new DispatcherOptions(bus, dependencies.Clock, MaximumDeliveryAttempts));

            return new ComposedLibrary(
                catalogueDatabase,
                lendingDatabase,
                catalogue,
                lending,
                dispatcher);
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

        public ComposedLibrary(
            CatalogueDatabase catalogueDatabase,
            LendingDatabase lendingDatabase,
            CatalogueFacade catalogue,
            LendingFacade lending,
            Dispatcher dispatcher)
        {
            _catalogueDatabase = catalogueDatabase;
            _lendingDatabase = lendingDatabase;
            Catalogue = catalogue;
            Lending = lending;
            _dispatcher = dispatcher;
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
}
