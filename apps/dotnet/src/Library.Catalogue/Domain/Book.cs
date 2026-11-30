using Library.Commons;

namespace Library.Catalogue;

// The book.ts value objects and shapes: BookId and BookType reject anything else, so a checked value
// is the only kind the use cases can build.
public sealed record BookId
{
    private BookId(string value)
    {
        Value = value;
    }

    public string Value { get; }

    public static Result<BookId, ValidationError> Of(string input)
    {
        Result<string, ValidationError> trimmed = Results.TrimmedNonEmpty("bookId", input);
        if (!trimmed.IsOk)
        {
            return Result<BookId, ValidationError>.Err(trimmed.Error);
        }

        // The value is branded only after the input has been validated.
        return Result<BookId, ValidationError>.Ok(new BookId(trimmed.Value));
    }

    public override string ToString() => Value;
}

public sealed record BookType
{
    private BookType(string value)
    {
        Value = value;
    }

    public static BookType Restricted { get; } = new BookType("Restricted");

    public static BookType Circulating { get; } = new BookType("Circulating");

    public string Value { get; }

    public static Result<BookType, ValidationError> Of(string input)
    {
        if (input == "Restricted") return Result<BookType, ValidationError>.Ok(Restricted);
        if (input == "Circulating") return Result<BookType, ValidationError>.Ok(Circulating);
        return Result<BookType, ValidationError>.Err(
            new ValidationError("bookType", "book type must be Restricted or Circulating"));
    }

    public override string ToString() => Value;
}

public sealed record Book(BookId Id, Isbn Isbn, string Title, string Author);

public sealed record BookInstance(BookId Id, Isbn Isbn, BookType BookType, LibraryBranchId LibraryBranchId);

// book.ts's bookTitleOf and authorOf: the one home of the title and author rules (P9-3 review L2).
internal static class BookDetails
{
    public static Result<string, ValidationError> TitleOf(string input) => Results.TrimmedNonEmpty("title", input);

    public static Result<string, ValidationError> AuthorOf(string input) => Results.TrimmedNonEmpty("author", input);
}
