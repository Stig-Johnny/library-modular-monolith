using Library.Commons;

namespace Library.Catalogue;

// add-book.ts, the same steps in the same order: validate, brand the generated id, store, return the book.
internal static class AddBookUseCase
{
    public static Result<Book, ValidationError> Run(AddBookInput input, ApplicationPorts ports)
    {
        Result<Isbn, ValidationError> isbn = Isbn.Of(input.Isbn);
        if (!isbn.IsOk) return Result<Book, ValidationError>.Err(isbn.Error);

        Result<string, ValidationError> title = Results.TrimmedNonEmpty("title", input.Title);
        if (!title.IsOk) return Result<Book, ValidationError>.Err(title.Error);

        Result<string, ValidationError> author = Results.TrimmedNonEmpty("author", input.Author);
        if (!author.IsOk) return Result<Book, ValidationError>.Err(author.Error);

        BookId id = Results.ValueOrThrow(BookId.Of(ports.Ids.Next()));
        Book book = new Book(id, isbn.Value, title.Value, author.Value);
        ports.Books.AddBook(book);
        return Result<Book, ValidationError>.Ok(book);
    }
}
