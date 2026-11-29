using Library.Commons;

namespace Library.Catalogue;

// module.ts and index.ts: the manifest publishes catalogue's one event and handles nothing; the facade
// opens one transaction per command and names the bus publisher the manifest allows.
public sealed record CatalogueDependencies(
    CatalogueDatabase Catalogue,
    Bus Bus,
    Clock Clock,
    IdGenerator Ids);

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
        return new CatalogueFacadeImplementation(catalogue, ports);
    }

    private sealed class CatalogueFacadeImplementation : CatalogueFacade
    {
        private readonly CatalogueDatabase _catalogue;
        private readonly ApplicationPorts _ports;

        public CatalogueFacadeImplementation(CatalogueDatabase catalogue, ApplicationPorts ports)
        {
            _catalogue = catalogue;
            _ports = ports;
        }

        public Result<Book, ValidationError> AddBook(AddBookInput input)
        {
            return _catalogue.Ports.Transaction.Run(() => AddBookUseCase.Run(input, _ports));
        }

        public Result<BookInstance, AddBookInstanceRejection> AddBookInstance(AddBookInstanceInput input)
        {
            return _catalogue.Ports.Transaction.Run(() => AddBookInstanceUseCase.Run(input, _ports));
        }
    }
}
