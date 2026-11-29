using Library.Commons;
using Library.Lending.Book;
using Library.Lending.DailySheet;
using Library.Lending.Patron;

namespace Library.Lending;

// module.ts and index.ts: the manifest, the facade, and one transaction per command.
public sealed record LendingDependencies(
    LendingDatabase Lending,
    Bus Bus,
    Clock Clock,
    IdGenerator Ids);

public interface LendingFacade
{
    PatronCreated CreatePatron(CreatePatronInput input);

    Result<BookPlacedOnHold, PlaceOnHoldRejection> PlaceOnHold(PlaceOnHoldInput input);

    IReadOnlyList<SheetHold> SheetHolds();

    IReadOnlyList<SheetCheckout> SheetCheckouts();
}

public static class LendingModule
{
    private static readonly Manifest LendingManifest = new Manifest(
        new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
        {
            ["patron"] = new string[]
            {
                "PatronCreated",
                "BookPlacedOnHold",
                "BookHoldCanceled",
                "BookCheckedOut",
                "BookReturned",
                "BookHoldExpired",
                "OverdueCheckoutRegistered",
                "MaximumNumberOfHoldsReached",
                "BookHoldFailed",
                "BookHoldCancelingFailed",
                "BookCheckingOutFailed",
            },
            ["book"] = new string[] { "BookDuplicateHoldFound" },
        },
        new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal)
        {
            ["book"] = new string[]
            {
                "BookInstanceAddedToCatalogue",
                "BookPlacedOnHold",
                "BookHoldCanceled",
                "BookCheckedOut",
                "BookReturned",
                "BookHoldExpired",
            },
            ["dailysheet"] = new string[]
            {
                "BookPlacedOnHold",
                "BookHoldCanceled",
                "BookCheckedOut",
                "BookReturned",
                "BookHoldExpired",
                "OverdueCheckoutRegistered",
            },
            ["patron"] = new string[] { "BookDuplicateHoldFound" },
        });

    public static LendingDatabase OpenLending(string path)
    {
        return LendingDatabase.OpenLending(path, LendingManifest);
    }

    public static LendingFacade CreateLending(LendingDependencies dependencies)
    {
        LendingDatabase lending = dependencies.Lending;
        BookQueriesAdapter queries = new BookQueriesAdapter(lending.Book);
        DailysheetQueries sheet = new SheetQueriesAdapter(lending.Dailysheet);
        Patron.ApplicationPorts patronPorts = new Patron.ApplicationPorts(
            new PatronsAdapter(lending.Patron),
            queries.FindAvailableBook,
            dependencies.Bus.PublisherFor("lending", "patron"),
            dependencies.Clock,
            dependencies.Ids);

        BookHandlers.Register(lending.Book, dependencies.Bus, dependencies.Clock, dependencies.Ids);
        DailysheetHandlers.Register(lending.Dailysheet, dependencies.Bus);
        PatronHandlers.Register(patronPorts, dependencies.Bus);

        return new LendingFacadeImplementation(lending, sheet, patronPorts);
    }

    private sealed class LendingFacadeImplementation : LendingFacade
    {
        private readonly LendingDatabase _lending;
        private readonly DailysheetQueries _sheet;
        private readonly Patron.ApplicationPorts _patron;

        public LendingFacadeImplementation(
            LendingDatabase lending,
            DailysheetQueries sheet,
            Patron.ApplicationPorts patron)
        {
            _lending = lending;
            _sheet = sheet;
            _patron = patron;
        }

        public PatronCreated CreatePatron(CreatePatronInput input)
        {
            return _lending.Ports.Transaction.Run(() => CreatePatronUseCase.Run(input, _patron));
        }

        public Result<BookPlacedOnHold, PlaceOnHoldRejection> PlaceOnHold(PlaceOnHoldInput input)
        {
            return _lending.Ports.Transaction.Run(() => PlaceOnHoldUseCase.Run(input, _patron));
        }

        public IReadOnlyList<SheetHold> SheetHolds()
        {
            return _sheet.SheetHolds();
        }

        public IReadOnlyList<SheetCheckout> SheetCheckouts()
        {
            return _sheet.SheetCheckouts();
        }
    }
}
