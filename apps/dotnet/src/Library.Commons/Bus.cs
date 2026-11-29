using System.Collections.ObjectModel;

namespace Library.Commons;

public sealed record HandlerRegistration(
    string HandlerId,
    string Module,
    string Component,
    string Type);

public sealed record RegisteredHandler(
    string HandlerId,
    string Module,
    string Component,
    string Type,
    Action<DomainEvent> Handler);

public sealed record BusOptions(IReadOnlyDictionary<string, ModulePorts> Modules);

public interface Bus
{
    void Subscribe(HandlerRegistration registration, Action<DomainEvent> handler);

    void Seal();

    bool IsSealed();

    Publisher PublisherFor(string module, string component);

    IReadOnlyList<RegisteredHandler> HandlersFor(string type);

    IReadOnlyList<string> ModuleNames();

    ModulePorts Ports(string module);
}

public static class Buses
{
    public static Bus CreateBus(BusOptions options)
    {
        return new BusImplementation(options.Modules);
    }
}

internal sealed class BusImplementation : Bus
{
    private static readonly IReadOnlyList<RegisteredHandler> NoHandlers =
        new ReadOnlyCollection<RegisteredHandler>(new List<RegisteredHandler>());
    private readonly Dictionary<string, ModulePorts> _modules;
    private readonly List<RegisteredHandler> _handlers = new List<RegisteredHandler>();
    private Dictionary<string, IReadOnlyList<RegisteredHandler>> _handlersByType =
        new Dictionary<string, IReadOnlyList<RegisteredHandler>>(StringComparer.Ordinal);
    private bool _sealed;

    public BusImplementation(IReadOnlyDictionary<string, ModulePorts> modules)
    {
        // A copy, so a module added to the caller's map later cannot skip seal()'s wiring check.
        _modules = new Dictionary<string, ModulePorts>(modules, StringComparer.Ordinal);
    }

    public void Subscribe(HandlerRegistration registration, Action<DomainEvent> handler)
    {
        if (_sealed) throw new InvalidOperationException("cannot subscribe after seal()");

        _handlers.Add(new RegisteredHandler(
            registration.HandlerId,
            registration.Module,
            registration.Component,
            registration.Type,
            handler));
    }

    public void Seal()
    {
        if (_sealed) return;

        List<string> problems = WiringProblems(_modules, _handlers);
        if (problems.Count > 0) throw new WiringError(problems);

        Dictionary<string, List<RegisteredHandler>> grouped =
            new Dictionary<string, List<RegisteredHandler>>(StringComparer.Ordinal);
        foreach (RegisteredHandler handler in _handlers)
        {
            if (!grouped.TryGetValue(handler.Type, out List<RegisteredHandler>? group))
            {
                group = new List<RegisteredHandler>();
                grouped[handler.Type] = group;
            }

            group.Add(handler);
        }

        Dictionary<string, IReadOnlyList<RegisteredHandler>> frozen =
            new Dictionary<string, IReadOnlyList<RegisteredHandler>>(StringComparer.Ordinal);
        foreach (KeyValuePair<string, List<RegisteredHandler>> entry in grouped)
        {
            List<RegisteredHandler> group = entry.Value;
            group.Sort((left, right) => string.CompareOrdinal(left.HandlerId, right.HandlerId));
            frozen[entry.Key] = new ReadOnlyCollection<RegisteredHandler>(group);
        }

        _handlersByType = frozen;
        _sealed = true;
    }

    public bool IsSealed() => _sealed;

    public Publisher PublisherFor(string module, string component)
    {
        return @event =>
        {
            _modules.TryGetValue(module, out ModulePorts? modulePorts);
            IReadOnlyList<string>? declared = null;
            if (modulePorts?.Manifest != null &&
                modulePorts.Manifest.Publishes.TryGetValue(component, out IReadOnlyList<string>? types))
            {
                declared = types;
            }

            if (declared == null || !declared.Contains(@event.Type))
            {
                throw new PublisherError(component, module, @event.Type);
            }

            if (modulePorts == null || modulePorts.Outbox == null)
            {
                throw new InvalidOperationException($"no outbox for module: {module}");
            }

            Events.CheckPayload(@event.Payload);
            modulePorts.Outbox.Append(new OutboxEntry(
                @event,
                new PublisherIdentity(module, component)));
        };
    }

    public IReadOnlyList<RegisteredHandler> HandlersFor(string type)
    {
        RequireSealed();
        if (_handlersByType.TryGetValue(type, out IReadOnlyList<RegisteredHandler>? registered))
        {
            return registered;
        }

        return NoHandlers;
    }

    public IReadOnlyList<string> ModuleNames()
    {
        RequireSealed();
        List<string> names = new List<string>(_modules.Keys);
        names.Sort(StringComparer.Ordinal);
        return new ReadOnlyCollection<string>(names);
    }

    public ModulePorts Ports(string module)
    {
        RequireSealed();
        if (!_modules.TryGetValue(module, out ModulePorts? ports) || ports == null)
        {
            throw new InvalidOperationException($"unknown module: {module}");
        }

        return ports;
    }

    private void RequireSealed()
    {
        if (!_sealed) throw new InvalidOperationException("bus is not sealed");
    }

    private static List<string> WiringProblems(
        IReadOnlyDictionary<string, ModulePorts> modules,
        IReadOnlyList<RegisteredHandler> handlers)
    {
        HashSet<string> problems = new HashSet<string>(StringComparer.Ordinal);
        Dictionary<string, int> counts = new Dictionary<string, int>(StringComparer.Ordinal);
        Dictionary<string, List<RegisteredHandler>> registrations =
            new Dictionary<string, List<RegisteredHandler>>(StringComparer.Ordinal);
        HashSet<string> registered = new HashSet<string>(StringComparer.Ordinal);
        HashSet<string> manifestKeys = new HashSet<string>(StringComparer.Ordinal);

        foreach (RegisteredHandler handler in handlers)
        {
            counts.TryGetValue(handler.HandlerId, out int count);
            counts[handler.HandlerId] = count + 1;

            string key = ManifestKey(handler.Module, handler.Component, handler.Type);
            if (!registrations.TryGetValue(key, out List<RegisteredHandler>? group))
            {
                group = new List<RegisteredHandler>();
                registrations[key] = group;
            }

            group.Add(handler);

            if (modules.ContainsKey(handler.Module)) registered.Add(key);
            else problems.Add($"unknown module: {handler.Module}");
        }

        foreach (KeyValuePair<string, int> entry in counts)
        {
            if (entry.Value > 1) problems.Add($"duplicate handlerId: {entry.Key}");
        }

        foreach (List<RegisteredHandler> group in registrations.Values)
        {
            RegisteredHandler handler = group[0];
            if (group.Count > 1)
            {
                problems.Add(
                    $"duplicate registration: {handler.Type} -> {handler.Component} ({handler.Module})");
            }
        }

        string[] portNames = new string[] { "manifest", "outbox", "receipts", "transaction" };
        List<string> moduleNames = new List<string>(modules.Keys);
        moduleNames.Sort(StringComparer.Ordinal);
        foreach (string module in moduleNames)
        {
            ModulePorts? ports = modules[module];
            if (ports == null) continue;

            foreach (string port in portNames)
            {
                if (!HasPort(ports, port)) problems.Add($"missing port: {port} ({module})");
            }

            if (ports.Manifest == null) continue;

            List<string> components = new List<string>(ports.Manifest.Handles.Keys);
            components.Sort(StringComparer.Ordinal);
            foreach (string component in components)
            {
                IReadOnlyList<string> types = ports.Manifest.Handles[component];
                foreach (string type in types)
                {
                    string key = ManifestKey(module, component, type);
                    manifestKeys.Add(key);
                    if (!registered.Contains(key))
                    {
                        problems.Add($"missing handler: {type} -> {component} ({module})");
                    }
                }
            }
        }

        foreach (RegisteredHandler handler in handlers)
        {
            if (!modules.ContainsKey(handler.Module)) continue;

            string key = ManifestKey(handler.Module, handler.Component, handler.Type);
            if (!manifestKeys.Contains(key))
            {
                problems.Add(
                    $"handler not in manifest: {handler.Type} -> {handler.Component} ({handler.Module})");
            }
        }

        return new List<string>(problems);
    }

    private static bool HasPort(ModulePorts ports, string port)
    {
        return port switch
        {
            "manifest" => ports.Manifest != null,
            "outbox" => ports.Outbox != null,
            "receipts" => ports.Receipts != null,
            "transaction" => ports.Transaction != null,
            _ => false,
        };
    }

    private static string ManifestKey(string module, string component, string type)
    {
        return module + "|" + component + "|" + type;
    }
}
