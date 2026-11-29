using Library.Commons;

namespace Library.Catalogue;

internal interface Books
{
    Book? FindByIsbn(Isbn isbn);

    void AddBook(Book book);

    void AddInstance(BookInstance instance);
}

internal sealed record ApplicationPorts(Books Books, Publisher Publish, Clock Clock, IdGenerator Ids);

public sealed record AddBookInput(string Isbn, string Title, string Author);

public sealed record AddBookInstanceInput(string Isbn, string BookType, string LibraryBranchId);

public abstract record AddBookInstanceRejection
{
    private protected AddBookInstanceRejection()
    {
    }
}

public sealed record UnknownIsbn(string Isbn) : AddBookInstanceRejection;

public sealed record RejectedInput(ValidationError Error) : AddBookInstanceRejection;
