namespace Library.Commons;

public sealed class WiringError : Exception
{
    public WiringError(IEnumerable<string> problems)
        : this(Sorted(problems))
    {
    }

    private WiringError(string[] problems)
        : base("wiring differs from manifests: " + string.Join("; ", problems))
    {
        Problems = problems;
    }

    public IReadOnlyList<string> Problems { get; }

    private static string[] Sorted(IEnumerable<string> problems)
    {
        List<string> sorted = new List<string>(problems);
        sorted.Sort(StringComparer.Ordinal);
        return sorted.ToArray();
    }
}

public sealed class PublisherError : Exception
{
    public PublisherError(string component, string module, string eventType)
        : base($"{component} ({module}) may not publish {eventType}")
    {
        Module = module;
        Component = component;
        EventType = eventType;
    }

    public string Module { get; }

    public string Component { get; }

    public string EventType { get; }
}
