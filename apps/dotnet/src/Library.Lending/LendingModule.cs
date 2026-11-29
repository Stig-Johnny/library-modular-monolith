using Library.Catalogue;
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

public interface LendingFacade : BookQueries, PatronQueries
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
        BookQueries bookQueries = new BookQueriesAdapter(lending.Book);
        PatronQueries patronQueries = new PatronQueriesAdapter(lending.Patron);
        DailysheetQueries sheet = new SheetQueriesAdapter(lending.Dailysheet);
        Patron.ApplicationPorts patronPorts = new Patron.ApplicationPorts(
            new PatronsAdapter(lending.Patron),
            bookQueries.FindAvailableBook,
            dependencies.Bus.PublisherFor("lending", "patron"),
            dependencies.Clock,
            dependencies.Ids);

        BookHandlers.Register(lending.Book, dependencies.Bus, dependencies.Clock, dependencies.Ids);
        DailysheetHandlers.Register(lending.Dailysheet, dependencies.Bus);
        PatronHandlers.Register(patronPorts, dependencies.Bus);

        return new LendingFacadeImplementation(lending, bookQueries, patronQueries, sheet, patronPorts);
    }

    private sealed class LendingFacadeImplementation : LendingFacade
    {
        private readonly LendingDatabase _lending;
        private readonly BookQueries _books;
        private readonly PatronQueries _patrons;
        private readonly DailysheetQueries _sheet;
        private readonly Patron.ApplicationPorts _patron;

        public LendingFacadeImplementation(
            LendingDatabase lending,
            BookQueries books,
            PatronQueries patrons,
            DailysheetQueries sheet,
            Patron.ApplicationPorts patron)
        {
            _lending = lending;
            _books = books;
            _patrons = patrons;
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

        public BookForHold? FindAvailableBook(BookId bookId)
        {
            return _books.FindAvailableBook(bookId);
        }

        public BookForHold? FindBookOnHold(BookId bookId, PatronId patronId)
        {
            return _books.FindBookOnHold(bookId, patronId);
        }

        public BookForHold? FindCheckedOutBook(BookId bookId, PatronId patronId)
        {
            return _books.FindCheckedOutBook(bookId, patronId);
        }

        public IReadOnlyList<Hold> PatronHolds(PatronId patronId)
        {
            return _patrons.PatronHolds(patronId);
        }
    }
}
