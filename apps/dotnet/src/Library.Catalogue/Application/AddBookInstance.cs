using Library.Commons;

namespace Library.Catalogue;

// add-book-instance.ts, step for step: the copy and the one event that announces it must land together.
internal static class AddBookInstanceUseCase
{
    public static Result<BookInstance, AddBookInstanceRejection> Run(
        AddBookInstanceInput input,
        ApplicationPorts ports)
    {
        Result<Isbn, ValidationError> isbn = Isbn.Of(input.Isbn);
        if (!isbn.IsOk)
        {
            return Result<BookInstance, AddBookInstanceRejection>.Err(new RejectedInput(isbn.Error));
        }

        Result<BookType, ValidationError> bookType = BookType.Of(input.BookType);
        if (!bookType.IsOk)
        {
            return Result<BookInstance, AddBookInstanceRejection>.Err(new RejectedInput(bookType.Error));
        }

        Result<LibraryBranchId, ValidationError> libraryBranchId = LibraryBranchId.Of(input.LibraryBranchId);
        if (!libraryBranchId.IsOk)
        {
            return Result<BookInstance, AddBookInstanceRejection>.Err(new RejectedInput(libraryBranchId.Error));
        }

        Book? book = ports.Books.FindByIsbn(isbn.Value);
        if (book is null)
        {
            return Result<BookInstance, AddBookInstanceRejection>.Err(new UnknownIsbn(isbn.Value.Value));
        }

        BookId id = Results.ValueOrThrow(BookId.Of(ports.Ids.Next()));
        BookInstance instance = new BookInstance(id, book.Isbn, bookType.Value, libraryBranchId.Value);
        ports.Books.AddInstance(instance);

        string eventId = ports.Ids.Next();
        ports.Publish(Events.NewEvent(
            "BookInstanceAddedToCatalogue",
            instance.Id.Value,
            new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["bookId"] = instance.Id.Value,
                ["isbn"] = instance.Isbn.Value,
                ["bookType"] = instance.BookType.Value,
                ["libraryBranchId"] = instance.LibraryBranchId.Value,
            },
            eventId,
            ports.Clock.Now(),
            eventId,
            null));

        return Result<BookInstance, AddBookInstanceRejection>.Ok(instance);
    }
}
