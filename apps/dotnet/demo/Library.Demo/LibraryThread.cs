using System.Collections.Concurrent;

namespace Library.Demo;

// SQLite capabilities belong to their opening thread. Kestrel can resume a request on any thread.
internal sealed class LibraryThread : IDisposable
{
    private readonly BlockingCollection<Action> _commands = new BlockingCollection<Action>();
    private readonly Thread _owner;

    public LibraryThread()
    {
        _owner = new Thread(() =>
        {
            foreach (Action run in _commands.GetConsumingEnumerable()) run();
        });
        _owner.Start();
    }

    public Task<T> Run<T>(Func<T> command)
    {
        var result = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        _commands.Add(() =>
        {
            try { result.SetResult(command()); }
            catch (Exception error) { result.SetException(error); }
        });
        return result.Task;
    }

    public void Dispose()
    {
        _commands.CompleteAdding();
        _owner.Join();
        _commands.Dispose();
    }
}
