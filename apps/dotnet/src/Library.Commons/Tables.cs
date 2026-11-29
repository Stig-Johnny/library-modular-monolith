namespace Library.Commons;

// Every table in docs/architecture/data.md, the one list every database factory checks against.
public static class Tables
{
    public static IReadOnlyList<string> All { get; } = new[]
    {
        "catalogue_book",
        "catalogue_book_instance",
        "catalogue_outbox",
        "patrons",
        "patron_holds",
        "patron_overdue_checkouts",
        "books",
        "dailysheet_holds",
        "dailysheet_checkouts",
        "lending_outbox",
        "lending_receipts",
        "lending_dead_letters",
    };
}
