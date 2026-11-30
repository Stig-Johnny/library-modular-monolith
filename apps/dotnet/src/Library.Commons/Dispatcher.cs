namespace Library.Commons;

public sealed record DispatcherOptions(
    Bus Bus,
    Clock Clock,
    int MaxAttempts,
    FlowRecorder? Recorder = null);

public interface Dispatcher
{
    int DispatchOnce();
}

public static class Dispatchers
{
    public static Dispatcher CreateDispatcher(DispatcherOptions options)
    {
        if (!options.Bus.IsSealed()) throw new InvalidOperationException("bus is not sealed");

        return new DispatcherImplementation(options);
    }
}

internal sealed class DispatcherImplementation : Dispatcher
{
    private readonly Bus _bus;
    private readonly Clock _clock;
    private readonly int _maxAttempts;
    private readonly FlowRecorder _recorder;

    public DispatcherImplementation(DispatcherOptions options)
    {
        _bus = options.Bus;
        _clock = options.Clock;
        _maxAttempts = options.MaxAttempts;
        _recorder = options.Recorder ?? FlowRecorders.None;
    }

    public int DispatchOnce()
    {
        long startedAt = _clock.Now();
        IReadOnlyList<string> modules = _bus.ModuleNames();
        Dictionary<string, IReadOnlyList<OutboxRow>> due =
            new Dictionary<string, IReadOnlyList<OutboxRow>>(StringComparer.Ordinal);
        foreach (string module in modules)
        {
            due[module] = _bus.Ports(module).Outbox.Due(startedAt);
        }

        HashSet<string> held = new HashSet<string>(StringComparer.Ordinal);
        int runs = 0;

        foreach (string module in modules)
        {
            OutboxStore outbox = _bus.Ports(module).Outbox;
            IReadOnlyList<OutboxRow> rows = due[module];

            foreach (OutboxRow row in rows)
            {
                string holdKey = row.Publisher.Module + "|" + row.Event.AggregateId;
                if (held.Contains(holdKey)) continue;

                IReadOnlyList<RegisteredHandler> handlers = _bus.HandlersFor(row.Event.Type);
                if (handlers.Count == 0)
                {
                    outbox.MarkSent(row.Event.EventId);
                    continue;
                }

                bool deadLettered = false;

                foreach (RegisteredHandler handler in handlers)
                {
                    ModulePorts ports = _bus.Ports(handler.Module);
                    ReceiptStore receiptStore = ports.Receipts;
                    Transaction transaction = ports.Transaction;

                    try
                    {
                        transaction.Run(() =>
                        {
                            if (receiptStore.Has(row.Event.EventId, handler.HandlerId)) return;
                            runs += 1;
                            // G5: recorded before the handler runs, so a call the handler makes is
                            // logged after the delivery that caused it; a retried delivery is logged
                            // again (evidence, not noise).
                            _recorder.Record(new FlowMessage(
                                row.Publisher.Component,
                                handler.Component,
                                "event",
                                row.Event.Type,
                                row.Event.EventId));
                            handler.Handler(row.Event);
                            receiptStore.Record(row.Event.EventId, handler.HandlerId);
                        });
                    }
                    catch (DuplicateReceiptError error)
                        when (error.EventId == row.Event.EventId &&
                              error.HandlerId == handler.HandlerId)
                    {
                        // Another dispatcher committed this same receipt first: delivered, not failed.
                        continue;
                    }
                    catch (Exception error)
                    {
                        int previous = row.Attempts.TryGetValue(handler.HandlerId, out int recorded)
                            ? recorded
                            : 0;
                        int attempt = previous + 1;
                        if (attempt >= _maxAttempts)
                        {
                            outbox.DeadLetter(row.Event.EventId, handler.HandlerId, error, attempt);
                            held.Add(holdKey);
                            deadLettered = true;
                            break;
                        }

                        // C# masks a long shift count to 6 bits, so cap the exponent instead of
                        // letting a large attempt wrap the delay to a negative number.
                        int exponent = Math.Min(attempt - 1, 30);
                        outbox.Failed(
                            row.Event.EventId,
                            handler.HandlerId,
                            error,
                            attempt,
                            _clock.Now() + 100L * (1L << exponent));
                    }
                }

                if (deadLettered) continue;

                bool complete = true;
                foreach (RegisteredHandler handler in handlers)
                {
                    if (!_bus.Ports(handler.Module).Receipts.Has(
                            row.Event.EventId,
                            handler.HandlerId))
                    {
                        complete = false;
                        break;
                    }
                }

                if (complete) outbox.MarkSent(row.Event.EventId);
                // A row that did not complete holds its aggregate for the rest of the pass.
                else held.Add(holdKey);
            }
        }

        return runs;
    }
}
