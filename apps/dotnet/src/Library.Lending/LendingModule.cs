using Library.Catalogue;
using Library.Commons;
using Library.Lending.Book;
using Library.Lending.DailySheet;
using Library.Lending.Patron;
using Library.Lending.PatronProfile;

namespace Library.Lending;

// module.ts and index.ts: the manifest, the facade, and one transaction per command.
public sealed record LendingDependencies(
    LendingDatabase Lending,
    Bus Bus,
    Clock Clock,
    IdGenerator Ids,
    FlowRecorder? Recorder = null);

public interface LendingFacade : BookQueries, PatronQueries, DailysheetQueries
{
    PatronCreated CreatePatron(CreatePatronInput input);

    HoldHttpResult PlaceHttpHold(string patronId, string body);

    Result<BookPlacedOnHold, PlaceOnHoldRejection> PlaceOnHold(PlaceOnHoldInput input);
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
        FlowRecorder recorder = dependencies.Recorder ?? FlowRecorders.None;
        BookQueries bookQueries = new BookQueriesAdapter(lending.Book);
        PatronQueries patronQueries = new PatronQueriesAdapter(lending.Patron);
        DailysheetQueries sheet = new SheetQueriesAdapter(lending.Dailysheet);
        // G5: patron's query is recorded here because only the root knows that book answers it. The
        // query this face returns below stays unrecorded: a test reading state is not the flow.
        FindAvailableBook findAvailableBook = bookId =>
        {
            recorder.Record(new FlowMessage("patron", "book", "call", "FindAvailableBook", null));
            return bookQueries.FindAvailableBook(bookId);
        };
        Patron.ApplicationPorts patronPorts = new Patron.ApplicationPorts(
            new PatronsAdapter(lending.Patron),
            findAvailableBook,
            dependencies.Bus.PublisherFor("lending", "patron"),
            dependencies.Clock,
            dependencies.Ids,
            recorder);

        BookHandlers.Register(new BooksAdapter(lending.Book), dependencies.Bus, dependencies.Clock, dependencies.Ids);
        DailysheetHandlers.Register(new SheetsAdapter(lending.Dailysheet), dependencies.Bus);
        PatronHandlers.Register(patronPorts, dependencies.Bus);

        return new TransactionalLending(lending, bookQueries, patronQueries, sheet, patronPorts, recorder);
    }

    private sealed class TransactionalLending : LendingFacade
    {
        private readonly LendingDatabase _lending;
        private readonly BookQueries _books;
        private readonly PatronQueries _patrons;
        private readonly DailysheetQueries _sheet;
        private readonly Patron.ApplicationPorts _patron;
        private readonly FlowRecorder _recorder;

        public TransactionalLending(
            LendingDatabase lending,
            BookQueries books,
            PatronQueries patrons,
            DailysheetQueries sheet,
            Patron.ApplicationPorts patron,
            FlowRecorder recorder)
        {
            _lending = lending;
            _books = books;
            _patrons = patrons;
            _sheet = sheet;
            _patron = patron;
            _recorder = recorder;
        }

        public PatronCreated CreatePatron(CreatePatronInput input)
        {
            // G5: a command from outside is recorded as it arrives at the face, before its
            // transaction, so a rejected command is still in the flow's log.
            _recorder.Record(new FlowMessage("actor", "patron", "call", "CreatePatron", null));
            return _lending.Ports.Transaction.Run(() => CreatePatronUseCase.Run(input, _patron));
        }

        public Result<BookPlacedOnHold, PlaceOnHoldRejection> PlaceOnHold(PlaceOnHoldInput input)
        {
            // G5: recorded at the face before the transaction, as CreatePatron is.
            _recorder.Record(new FlowMessage("actor", "patron", "call", "PlaceOnHold", null));
            return RunPlaceOnHold(input);
        }

        public HoldHttpResult PlaceHttpHold(string patronId, string body)
        {
            return PlaceHold.Handle(patronId, body, _recorder, RunPlaceOnHold);
        }

        private Result<BookPlacedOnHold, PlaceOnHoldRejection> RunPlaceOnHold(PlaceOnHoldInput input)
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
