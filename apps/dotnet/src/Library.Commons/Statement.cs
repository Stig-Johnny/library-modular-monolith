namespace Library.Commons;

// A prepared statement, as the SQLite factory hands it to the adapters and the capability. Value n is
// bound to the parameter ?n; a value is a string, a long or null, as in the Node port's SqlValue.
public interface Statement
{
    long Run(params object?[] values);

    IReadOnlyDictionary<string, object?>? Get(params object?[] values);

    IReadOnlyList<IReadOnlyDictionary<string, object?>> All(params object?[] values);
}

public interface TransactionControls
{
    void Begin();

    void Commit();

    void Rollback();

    // Whether the database still has the transaction open: SQL such as INSERT OR ROLLBACK can end it.
    bool IsActive();
}
