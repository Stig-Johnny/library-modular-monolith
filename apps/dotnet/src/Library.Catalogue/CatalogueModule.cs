using Library.Commons;

namespace Library.Catalogue;

// module.ts and index.ts: the manifest publishes catalogue's one event and handles nothing; the facade
// opens one transaction per command and names the bus publisher the manifest allows.
public sealed record CatalogueDependencies(
    CatalogueDatabase Catalogue,
    Bus Bus,
    Clock Clock,
    IdGenerator Ids,
    FlowRecorder? Recorder = null);

public interface CatalogueFacade
{
    Result<Book, ValidationError> AddBook(AddBookInput input);

    Result<BookInstance, AddBookInstanceRejection> AddBookInstance(AddBookInstanceInput input);
}

public static class CatalogueModule
{
    private static readonly Manifest CatalogueManifest = new Manifest(
        new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
        {
            ["catalogue"] = new string[] { "BookInstanceAddedToCatalogue" },
        },
        new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal));

    public static CatalogueDatabase OpenCatalogue(string path)
    {
        return CatalogueDatabase.OpenCatalogue(path, CatalogueManifest);
    }

    public static CatalogueFacade CreateCatalogue(CatalogueDependencies dependencies)
    {
        CatalogueDatabase catalogue = dependencies.Catalogue;
        ApplicationPorts ports = new ApplicationPorts(
            new BooksAdapter(catalogue.Capability),
            dependencies.Bus.PublisherFor("catalogue", "catalogue"),
            dependencies.Clock,
            dependencies.Ids);
        FlowRecorder recorder = dependencies.Recorder ?? FlowRecorders.None;
        return new TransactionalCatalogue(catalogue, ports, recorder);
    }

    private sealed class TransactionalCatalogue : CatalogueFacade
    {
        private readonly CatalogueDatabase _catalogue;
        private readonly ApplicationPorts _ports;
        private readonly FlowRecorder _recorder;

        public TransactionalCatalogue(
            CatalogueDatabase catalogue,
            ApplicationPorts ports,
            FlowRecorder recorder)
        {
            _catalogue = catalogue;
            _ports = ports;
            _recorder = recorder;
        }

        public Result<Book, ValidationError> AddBook(AddBookInput input)
        {
            // G5: a command from outside is recorded as it arrives at the face, before its
            // transaction, so a rejected command is still in the flow's log.
            _recorder.Record(new FlowMessage("actor", "catalogue", "call", "AddBook", null));
            return _catalogue.Ports.Transaction.Run(() => AddBookUseCase.Run(input, _ports));
        }

        public Result<BookInstance, AddBookInstanceRejection> AddBookInstance(AddBookInstanceInput input)
        {
            // G5: recorded before the transaction as AddBook is, so a rejected command is logged too.
            _recorder.Record(new FlowMessage("actor", "catalogue", "call", "AddBookInstance", null));
            return _catalogue.Ports.Transaction.Run(() => AddBookInstanceUseCase.Run(input, _ports));
        }
    }
}
