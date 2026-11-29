namespace Library.Commons;

public interface OutboxStore
{
    OutboxRow Append(OutboxEntry row);

    IReadOnlyList<OutboxRow> Due(long now);

    void MarkSent(string eventId);

    void Failed(string eventId, string handlerId, Exception error, int attempt, long nextAttemptAt);

    void DeadLetter(string eventId, string handlerId, Exception error, int attempt);
}

public interface ReceiptStore
{
    bool Has(string eventId, string handlerId);

    void Record(string eventId, string handlerId);
}

public interface Transaction
{
    T Run<T>(Func<T> work);

    void Run(Action work)
    {
        Run(() =>
        {
            work();
            return true;
        });
    }
}

public interface ModulePorts
{
    Manifest Manifest { get; }

    OutboxStore Outbox { get; }

    ReceiptStore Receipts { get; }

    Transaction Transaction { get; }
}

public interface Clock
{
    long Now();
}

public interface IdGenerator
{
    string Next();
}

public delegate void Publisher(DomainEvent @event);
