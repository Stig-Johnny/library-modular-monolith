using Library.Commons;

namespace Library.Tests.Support;

public sealed class MemoryOutbox : OutboxStore, SnapshotStore
{
    private List<StoredRow> _rows = new List<StoredRow>();
    private long _nextSeq = 1;
    private HashSet<string> _held = new HashSet<string>(StringComparer.Ordinal);

    public OutboxRow Append(OutboxEntry entry)
    {
        foreach (StoredRow candidate in _rows)
        {
            if (candidate.Event.EventId == entry.Event.EventId)
            {
                throw new InvalidOperationException($"duplicate event: {entry.Event.EventId}");
            }
        }

        StoredRow row = new StoredRow(
            _nextSeq,
            CloneEvent(entry.Event),
            ClonePublisher(entry.Publisher));
        _nextSeq += 1;
        _rows.Add(row);
        return PublicRow(row);
    }

    public IReadOnlyList<OutboxRow> Due(long now)
    {
        // A row waiting for its retry blocks the later rows of its publishing aggregate.
        HashSet<string> blocked = new HashSet<string>(StringComparer.Ordinal);
        List<OutboxRow> due = new List<OutboxRow>();
        foreach (StoredRow row in _rows)
        {
            if (row.Sent || row.Dead.Count > 0) continue;

            string key = HoldKey(row.Publisher.Module, row.Event.AggregateId);
            if (_held.Contains(key) || blocked.Contains(key)) continue;

            if (NextDue(row) > now)
            {
                blocked.Add(key);
                continue;
            }

            due.Add(PublicRow(row));
        }

        return due;
    }

    public void MarkSent(string eventId)
    {
        FindByEvent(eventId).Sent = true;
    }

    public void Failed(
        string eventId,
        string handlerId,
        Exception error,
        int attempt,
        long nextAttemptAt)
    {
        _ = error;
        StoredRow row = FindByEvent(eventId);
        row.Attempts[handlerId] = attempt;
        row.NextAt[handlerId] = nextAttemptAt;
    }

    public void DeadLetter(string eventId, string handlerId, Exception error, int attempt)
    {
        _ = error;
        StoredRow row = FindByEvent(eventId);
        row.Attempts[handlerId] = attempt;
        row.Dead.Add(handlerId);
        _held.Add(HoldKey(row.Publisher.Module, row.Event.AggregateId));
    }

    public IReadOnlyList<OutboxRow> Stored()
    {
        List<OutboxRow> rows = new List<OutboxRow>();
        foreach (StoredRow row in _rows) rows.Add(PublicRow(row));
        return rows;
    }

    public bool IsSent(string eventId)
    {
        return FindByEvent(eventId).Sent;
    }

    public int Attempts(string eventId, string handlerId)
    {
        StoredRow row = FindByEvent(eventId);
        return row.Attempts.TryGetValue(handlerId, out int attempt) ? attempt : 0;
    }

    public long? NextAttempt(string eventId, string handlerId)
    {
        StoredRow row = FindByEvent(eventId);
        return row.NextAt.TryGetValue(handlerId, out long at) ? at : null;
    }

    public bool IsDeadLettered(string eventId, string handlerId)
    {
        return FindByEvent(eventId).Dead.Contains(handlerId);
    }

    public bool IsAggregateHeld(string module, string aggregateId)
    {
        return _held.Contains(HoldKey(module, aggregateId));
    }

    public object Snapshot()
    {
        List<RowSnapshot> rows = new List<RowSnapshot>();
        foreach (StoredRow row in _rows)
        {
            rows.Add(new RowSnapshot(
                row.Seq,
                CloneEvent(row.Event),
                ClonePublisher(row.Publisher),
                row.Sent,
                new Dictionary<string, int>(row.Attempts, StringComparer.Ordinal),
                new Dictionary<string, long>(row.NextAt, StringComparer.Ordinal),
                new HashSet<string>(row.Dead, StringComparer.Ordinal)));
        }

        return new OutboxSnapshot(
            rows,
            _nextSeq,
            new HashSet<string>(_held, StringComparer.Ordinal));
    }

    public void Restore(object state)
    {
        OutboxSnapshot snapshot = (OutboxSnapshot)state;
        List<StoredRow> rows = new List<StoredRow>();
        foreach (RowSnapshot snapshotRow in snapshot.Rows)
        {
            StoredRow row = new StoredRow(
                snapshotRow.Seq,
                CloneEvent(snapshotRow.Event),
                ClonePublisher(snapshotRow.Publisher));
            row.Sent = snapshotRow.Sent;
            foreach (KeyValuePair<string, int> attempt in snapshotRow.Attempts)
            {
                row.Attempts[attempt.Key] = attempt.Value;
            }

            foreach (KeyValuePair<string, long> next in snapshotRow.NextAt)
            {
                row.NextAt[next.Key] = next.Value;
            }

            foreach (string handlerId in snapshotRow.Dead) row.Dead.Add(handlerId);
            rows.Add(row);
        }

        _rows = rows;
        _nextSeq = snapshot.NextSeq;
        _held = new HashSet<string>(snapshot.Held, StringComparer.Ordinal);
    }

    private static OutboxRow PublicRow(StoredRow row)
    {
        return new OutboxRow(
            row.Seq,
            CloneEvent(row.Event),
            ClonePublisher(row.Publisher),
            new Dictionary<string, int>(row.Attempts, StringComparer.Ordinal));
    }

    private static DomainEvent CloneEvent(DomainEvent @event)
    {
        return new DomainEvent(
            @event.EventId,
            @event.Type,
            @event.SchemaVersion,
            @event.OccurredAt,
            @event.AggregateId,
            @event.CausationId,
            @event.CorrelationId,
            new Dictionary<string, object?>(@event.Payload, StringComparer.Ordinal));
    }

    private static PublisherIdentity ClonePublisher(PublisherIdentity publisher)
    {
        return new PublisherIdentity(publisher.Module, publisher.Component);
    }

    private static string HoldKey(string module, string aggregateId)
    {
        return module + "|" + aggregateId;
    }

    private StoredRow FindByEvent(string eventId)
    {
        foreach (StoredRow row in _rows)
        {
            if (row.Event.EventId == eventId) return row;
        }

        throw new InvalidOperationException($"unknown event: {eventId}");
    }

    private long NextDue(StoredRow row)
    {
        long next = 0;
        foreach (KeyValuePair<string, long> entry in row.NextAt)
        {
            if (row.Dead.Contains(entry.Key)) continue;
            if (entry.Value > next) next = entry.Value;
        }

        return next;
    }

    private sealed class StoredRow
    {
        public StoredRow(long seq, DomainEvent @event, PublisherIdentity publisher)
        {
            Seq = seq;
            Event = @event;
            Publisher = publisher;
        }

        public long Seq { get; }

        public DomainEvent Event { get; }

        public PublisherIdentity Publisher { get; }

        public bool Sent { get; set; }

        public Dictionary<string, int> Attempts { get; } =
            new Dictionary<string, int>(StringComparer.Ordinal);

        public Dictionary<string, long> NextAt { get; } =
            new Dictionary<string, long>(StringComparer.Ordinal);

        public HashSet<string> Dead { get; } = new HashSet<string>(StringComparer.Ordinal);
    }

    private sealed record RowSnapshot(
        long Seq,
        DomainEvent Event,
        PublisherIdentity Publisher,
        bool Sent,
        Dictionary<string, int> Attempts,
        Dictionary<string, long> NextAt,
        HashSet<string> Dead);

    private sealed record OutboxSnapshot(
        List<RowSnapshot> Rows,
        long NextSeq,
        HashSet<string> Held);
}

public sealed class MemoryReceiptStore : ReceiptStore, SnapshotStore
{
    private HashSet<string> _recorded = new HashSet<string>(StringComparer.Ordinal);

    public bool Has(string eventId, string handlerId)
    {
        return _recorded.Contains(ReceiptKey(eventId, handlerId));
    }

    public void Record(string eventId, string handlerId)
    {
        if (!_recorded.Add(ReceiptKey(eventId, handlerId)))
        {
            throw new DuplicateReceiptError(eventId, handlerId);
        }
    }

    public int Size()
    {
        return _recorded.Count;
    }

    public object Snapshot()
    {
        string[] recorded = new string[_recorded.Count];
        _recorded.CopyTo(recorded);
        return recorded;
    }

    public void Restore(object state)
    {
        _recorded = new HashSet<string>((string[])state, StringComparer.Ordinal);
    }

    private static string ReceiptKey(string eventId, string handlerId)
    {
        return eventId + "|" + handlerId;
    }
}

public interface SnapshotStore
{
    object Snapshot();

    void Restore(object state);
}

public sealed class MemoryTransaction : Transaction
{
    private readonly SnapshotStore[] _stores;
    private bool _running;

    public MemoryTransaction(params SnapshotStore[] stores)
    {
        _stores = stores;
    }

    public T Run<T>(Func<T> work)
    {
        return RunCore(work);
    }

    public void Run(Action work)
    {
        RunCore(() =>
        {
            work();
            return true;
        });
    }

    private T RunCore<T>(Func<T> work)
    {
        if (_running) throw new NestedTransactionError();

        _running = true;
        try
        {
            object[] snapshots = new object[_stores.Length];
            for (int index = 0; index < _stores.Length; index += 1)
            {
                snapshots[index] = _stores[index].Snapshot();
            }

            try
            {
                return work();
            }
            catch (Exception)
            {
                for (int index = 0; index < _stores.Length; index += 1)
                {
                    _stores[index].Restore(snapshots[index]);
                }

                throw;
            }
        }
        finally
        {
            _running = false;
        }
    }
}

public sealed class MemoryModule : ModulePorts
{
    public MemoryModule(
        Manifest manifest,
        MemoryOutbox outbox,
        MemoryReceiptStore receipts,
        Transaction transaction)
    {
        Manifest = manifest;
        Outbox = outbox;
        Receipts = receipts;
        Transaction = transaction;
    }

    public Manifest Manifest { get; }

    public MemoryOutbox Outbox { get; }

    public MemoryReceiptStore Receipts { get; }

    public Transaction Transaction { get; }

    OutboxStore ModulePorts.Outbox => Outbox;

    ReceiptStore ModulePorts.Receipts => Receipts;
}

public static class Memory
{
    public static Transaction CreateTransaction(params SnapshotStore[] stores)
    {
        return new MemoryTransaction(stores);
    }

    public static MemoryModule CreateMemoryModule(Manifest? manifest = null)
    {
        Manifest actual = manifest ?? EmptyManifest();
        MemoryOutbox outbox = new MemoryOutbox();
        MemoryReceiptStore receipts = new MemoryReceiptStore();
        return new MemoryModule(
            actual,
            outbox,
            receipts,
            CreateTransaction(outbox, receipts));
    }

    private static Manifest EmptyManifest()
    {
        return new Manifest(
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal),
            new Dictionary<string, IReadOnlyList<string>>(StringComparer.Ordinal));
    }
}

public sealed class FakeClock : Clock
{
    private long _current;

    public FakeClock(long start = 0)
    {
        _current = start;
    }

    public long Now() => _current;

    public void Advance(long milliseconds)
    {
        _current += milliseconds;
    }
}
