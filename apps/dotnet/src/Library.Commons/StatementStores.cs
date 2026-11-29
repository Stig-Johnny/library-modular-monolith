using System.Collections;

namespace Library.Commons;

public sealed record OutboxStatements(
    Statement Insert,
    Statement Unsent,
    Statement ByEventId,
    Statement MarkSent,
    Statement SetDelivery);

public sealed record ReceiptStatements(Statement Has, Statement Insert);

// The SQLite adapters of the ports, over the Statement port, ported from the Node port's
// statement-stores.ts. The factory of each module prepares the statements.
public static class StatementStores
{
    public static OutboxStore CreateStatementOutbox(
        OutboxStatements statements,
        Func<Exception, bool> isConstraintError)
    {
        return new StatementOutbox(statements, isConstraintError);
    }

    public static ReceiptStore CreateStatementReceiptStore(
        ReceiptStatements statements,
        Func<Exception, bool> isConstraintError)
    {
        return new StatementReceiptStore(statements, isConstraintError);
    }

    public static ReceiptStore CreateRefusingReceiptStore(string module)
    {
        return new RefusingReceiptStore(module);
    }

    public static Transaction CreateControlledTransaction(TransactionControls controls)
    {
        return new ControlledTransaction(controls);
    }
}

internal sealed class StatementOutbox : OutboxStore
{
    private readonly OutboxStatements _statements;
    private readonly Func<Exception, bool> _isConstraintError;

    public StatementOutbox(OutboxStatements statements, Func<Exception, bool> isConstraintError)
    {
        _statements = statements;
        _isConstraintError = isConstraintError;
    }

    public OutboxRow Append(OutboxEntry entry)
    {
        // Security review S11: the one payload rule, also for an append that did not come through a
        // publisher, so the outbox never stores a row it cannot read back.
        Events.CheckPayload(entry.Event.Payload);
        try
        {
            _statements.Insert.Run(
                entry.Event.EventId,
                entry.Event.AggregateId,
                entry.Publisher.Module,
                entry.Publisher.Component,
                OutboxJson.WriteEvent(entry.Event));
        }
        catch (Exception error) when (_isConstraintError(error))
        {
            throw new InvalidOperationException($"duplicate event: {entry.Event.EventId}", error);
        }

        return Find(entry.Event.EventId).PublicRow();
    }

    public IReadOnlyList<OutboxRow> Due(long now)
    {
        List<StoredOutboxRow> rows = new List<StoredOutboxRow>();
        foreach (IReadOnlyDictionary<string, object?> row in _statements.Unsent.All())
        {
            rows.Add(StoredOutboxRow.From(row));
        }

        HashSet<string> held = new HashSet<string>(StringComparer.Ordinal);
        foreach (StoredOutboxRow row in rows)
        {
            if (row.Dead.Count > 0) held.Add(row.HoldKey());
        }

        HashSet<string> blocked = new HashSet<string>(StringComparer.Ordinal);
        List<OutboxRow> due = new List<OutboxRow>();
        rows.Sort((left, right) => left.Seq.CompareTo(right.Seq));
        foreach (StoredOutboxRow row in rows)
        {
            string key = row.HoldKey();
            if (held.Contains(key) || blocked.Contains(key)) continue;
            if (row.LatestNext() > now)
            {
                blocked.Add(key);
                continue;
            }

            due.Add(row.PublicRow());
        }

        return due;
    }

    public void MarkSent(string eventId)
    {
        Find(eventId);
        _statements.MarkSent.Run(eventId);
    }

    public void Failed(string eventId, string handlerId, Exception error, int attempt, long nextAttemptAt)
    {
        _ = error;
        StoredOutboxRow row = Find(eventId);
        row.Attempts[handlerId] = attempt;
        row.Next[handlerId] = nextAttemptAt;
        SetDelivery(eventId, row);
    }

    public void DeadLetter(string eventId, string handlerId, Exception error, int attempt)
    {
        StoredOutboxRow row = Find(eventId);
        row.Attempts[handlerId] = attempt;
        row.Dead[handlerId] = error.Message;
        SetDelivery(eventId, row);
    }

    private StoredOutboxRow Find(string eventId)
    {
        IReadOnlyDictionary<string, object?>? row = _statements.ByEventId.Get(eventId);
        if (row is null) throw new InvalidOperationException($"unknown event: {eventId}");
        return StoredOutboxRow.From(row);
    }

    // By the caller's eventId, as the Node port does (security review S10), not the id inside event_json.
    private void SetDelivery(string eventId, StoredOutboxRow row)
    {
        _statements.SetDelivery.Run(
            OutboxJson.WriteIntegers(row.Attempts),
            OutboxJson.WriteIntegers(row.Next),
            OutboxJson.WriteTexts(row.Dead),
            eventId);
    }
}

internal sealed class StoredOutboxRow
{
    private StoredOutboxRow(
        long seq,
        DomainEvent @event,
        PublisherIdentity publisher,
        Dictionary<string, long> attempts,
        Dictionary<string, long> next,
        Dictionary<string, string> dead)
    {
        Seq = seq;
        Event = @event;
        Publisher = publisher;
        Attempts = attempts;
        Next = next;
        Dead = dead;
    }

    public long Seq { get; }

    public DomainEvent Event { get; }

    public PublisherIdentity Publisher { get; }

    public Dictionary<string, long> Attempts { get; }

    public Dictionary<string, long> Next { get; }

    public Dictionary<string, string> Dead { get; }

    public static StoredOutboxRow From(IReadOnlyDictionary<string, object?> row)
    {
        return new StoredOutboxRow(
            Rows.ReadInteger(row, "seq"),
            OutboxJson.ReadEvent(Rows.ReadText(row, "event_json")),
            new PublisherIdentity(
                Rows.ReadText(row, "publisher_module"),
                Rows.ReadText(row, "publisher_component")),
            OutboxJson.ReadIntegers(Rows.ReadText(row, "attempts_json"), "attempts_json"),
            OutboxJson.ReadIntegers(Rows.ReadText(row, "next_json"), "next_json"),
            OutboxJson.ReadTexts(Rows.ReadText(row, "dead_json"), "dead_json"));
    }

    public string HoldKey() => Publisher.Module + "|" + Event.AggregateId;

    public long LatestNext()
    {
        long latest = 0;
        foreach (KeyValuePair<string, long> entry in Next)
        {
            if (Dead.ContainsKey(entry.Key)) continue;
            if (entry.Value > latest) latest = entry.Value;
        }

        return latest;
    }

    // A copy each time, so a caller that changes a row changes nothing stored.
    public OutboxRow PublicRow()
    {
        Dictionary<string, int> attempts = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (KeyValuePair<string, long> entry in Attempts) attempts[entry.Key] = checked((int)entry.Value);
        return new OutboxRow(
            Seq,
            Event with { Payload = new Dictionary<string, object?>(Event.Payload, StringComparer.Ordinal) },
            new PublisherIdentity(Publisher.Module, Publisher.Component),
            attempts);
    }
}

internal sealed class StatementReceiptStore : ReceiptStore
{
    private readonly ReceiptStatements _statements;
    private readonly Func<Exception, bool> _isConstraintError;

    public StatementReceiptStore(ReceiptStatements statements, Func<Exception, bool> isConstraintError)
    {
        _statements = statements;
        _isConstraintError = isConstraintError;
    }

    public bool Has(string eventId, string handlerId)
    {
        return _statements.Has.Get(eventId, handlerId) is not null;
    }

    public void Record(string eventId, string handlerId)
    {
        try
        {
            _statements.Insert.Run(eventId, handlerId);
        }
        catch (Exception error) when (_isConstraintError(error))
        {
            throw new DuplicateReceiptError(eventId, handlerId);
        }
    }
}

internal sealed class RefusingReceiptStore : ReceiptStore
{
    private readonly string _message;

    public RefusingReceiptStore(string module)
    {
        _message = $"module {module} handles no events";
    }

    public bool Has(string eventId, string handlerId) => throw new InvalidOperationException(_message);

    public void Record(string eventId, string handlerId) => throw new InvalidOperationException(_message);
}

internal sealed class ControlledTransaction : Transaction
{
    private readonly TransactionControls _controls;
    private bool _running;

    public ControlledTransaction(TransactionControls controls)
    {
        _controls = controls;
    }

    public T Run<T>(Func<T> work)
    {
        if (_running) throw new NestedTransactionError();
        _running = true;
        try
        {
            _controls.Begin();
            try
            {
                T value = work();
                RefuseDeferredWork(value);
                if (!_controls.IsActive()) throw new InvalidOperationException("transaction ended inside its work");
                _controls.Commit();
                return value;
            }
            catch (Exception error)
            {
                // Design review D7: always end the transaction, also when SQL in the work already
                // rolled it back (the controls then send no ROLLBACK, so the first error stands).
                try
                {
                    _controls.Rollback();
                }
                catch (Exception rollbackError)
                {
                    // Security review S8: a failing rollback must not hide why the work failed.
                    throw new AggregateException("the transaction failed and so did its rollback", error, rollbackError);
                }

                throw;
            }
        }
        finally
        {
            _running = false;
        }
    }

    // Second security review (J06): work must be synchronous, or its effects would come after
    // COMMIT. In C# that is a task, a delegate, or a lazy sequence (design review D6); a string and a
    // materialized collection are values. The repository gate also refuses async, await and yield.
    private static void RefuseDeferredWork(object? value)
    {
        bool deferred = value switch
        {
            null or string or ICollection => false,
            Task or ValueTask or Delegate or IEnumerable => true,
            _ => false,
        };
        if (deferred) throw new InvalidOperationException("transaction work must be synchronous");
    }
}
