using System.Globalization;
using System.Net;
using System.Text;
using Library.Lending.PatronProfile;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace Library.Demo;

internal static class Program
{
    public static async Task Main()
    {
        WebApplicationBuilder builder = WebApplication.CreateEmptyBuilder(new WebApplicationOptions());
        builder.WebHost.UseKestrelCore().UseSockets().ConfigureKestrel(server =>
        {
            server.AddServerHeader = false;
            server.Limits.MaxRequestBodySize = 65_536;
            server.Listen(IPAddress.Loopback, 0);
        });
        builder.Services.AddRoutingCore();
        await using WebApplication app = builder.Build();
        using LibraryThread owner = new LibraryThread();
        var events = new DemoEvents();
        HoldSample sample = await owner.Run(() => new HoldSample(events.Publish));
        try
        {
            app.Use(async (HttpContext context, RequestDelegate next) =>
            {
                context.Response.Headers.CacheControl = "no-store";
                context.Response.Headers.XContentTypeOptions = "nosniff";
                string authority = "127.0.0.1:" + context.Connection.LocalPort.ToString(CultureInfo.InvariantCulture);
                if (context.Request.Host.Value != authority)
                {
                    await Reply(context, 403, HoldSample.Error("Unexpected host"));
                    return;
                }
                if (context.Request.Method == "POST" && context.Request.Headers.Origin.ToString() != "http://" + authority)
                {
                    await Reply(context, 403, HoldSample.Error("Unexpected origin"));
                    return;
                }
                await next(context);
            });
            RequestDelegate sampleRoute = async context =>
            {
                if (context.Request.Path.Value != "/demo/sample") { await UnknownRoute(context); return; }
                bool reset = context.Request.Method == "POST";
                if (reset && await ReadBody(context) is null) return;
                byte[] snapshot = await owner.Run(() =>
                {
                    if (reset)
                    {
                        HoldSample previous = sample;
                        sample = new HoldSample(events.Publish);
                        events.Clear();
                        previous.Dispose();
                    }
                    return sample.Snapshot();
                });
                await Reply(context, 200, snapshot);
            };
            app.MapPost("/demo/duplicate-hold", (RequestDelegate)(async context =>
            {
                if (context.Request.Path.Value != "/demo/duplicate-hold") { await UnknownRoute(context); return; }
                if (await ReadBody(context) is null) return;
                await Reply(context, 200, await owner.Run(() => new DuplicateObservation().Run()));
            }));
            app.MapGet("/demo/sample", sampleRoute);
            app.MapPost("/demo/sample", sampleRoute);
            app.MapGet("/demo/sheet", (RequestDelegate)(async context =>
            {
                if (context.Request.Path.Value != "/demo/sheet") { await UnknownRoute(context); return; }
                byte[] sheet = await owner.Run(() => sample.Sheet());
                await Reply(context, 200, sheet);
            }));
            app.MapGet("/demo/events", (RequestDelegate)(context =>
                context.Request.Path.Value == "/demo/events" ? events.Stream(context, app.Lifetime) : UnknownRoute(context)));
            RequestDelegate commandRoute = async context =>
            {
                string? body = await ReadBody(context);
                if (body is null) return;
                string route = context.Request.Path.Value ?? "";
                if (route.StartsWith("/profiles/", StringComparison.Ordinal))
                {
                    HoldHttpResult result = await owner.Run(() => sample.PlaceHold(route, body));
                    await Reply(context, result.Status, result.Reason is null ? null : HoldSample.Error(result.Reason));
                }
                else
                {
                    DemoResult result = await owner.Run(() => sample.Command(route, body));
                    await Reply(context, result.Status, result.Body);
                }
            };
            app.MapPost("/profiles/{patronId}/holds", commandRoute);
            app.MapPost("/demo/books", commandRoute);
            app.MapPost("/demo/copies", commandRoute);
            app.MapPost("/demo/patrons", commandRoute);
            app.MapFallback("/{**path}", (RequestDelegate)UnknownRoute);
            await app.StartAsync();
            Console.WriteLine("Open " + app.Urls.Single());
            await app.WaitForShutdownAsync();
        }
        finally
        {
            await owner.Run(() => { sample.Dispose(); return true; });
        }
    }

    private static Task UnknownRoute(HttpContext context) => Reply(context, 404,
        HoldSample.Error(context.Request.Method == "POST" ? "Unknown sample" : "No such route"));

    private static async Task<string?> ReadBody(HttpContext context)
    {
        try
        {
            using StreamReader reader = new StreamReader(context.Request.Body, Encoding.UTF8, false, leaveOpen: true);
            return await reader.ReadToEndAsync(context.RequestAborted);
        }
        catch (BadHttpRequestException error) when (error.StatusCode == 413)
        {
            await Reply(context, 413, HoldSample.Error("request body too large"));
            return null;
        }
    }

    private static async Task Reply(HttpContext context, int status, byte[]? body)
    {
        context.Response.StatusCode = status;
        if (body is null) return;
        context.Response.ContentType = "application/json";
        await context.Response.Body.WriteAsync(body, context.RequestAborted);
    }
}

// Each connection reads from the same bounded history. A slow reader never queues more work for a writer.
internal sealed class DemoEvents
{
    private sealed record Frame(long Id, byte[] Bytes);
    private readonly object _sync = new();
    private readonly Queue<Frame> _history = new();
    private TaskCompletionSource _changed = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private long _lastId;
    private int _clients;

    public void Publish(string json)
    {
        lock (_sync)
        {
            long id = ++_lastId;
            string frame = "id: " + id.ToString(CultureInfo.InvariantCulture) + "\ndata: " + json + "\n\n";
            if (_history.Count == 128) _history.Dequeue();
            _history.Enqueue(new Frame(id, Encoding.UTF8.GetBytes(frame)));
            _changed.SetResult();
            _changed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        }
    }

    public void Clear()
    {
        lock (_sync) _history.Clear();
    }

    public async Task Stream(HttpContext context, IHostApplicationLifetime lifetime)
    {
        string header = context.Request.Headers["Last-Event-ID"].ToString();
        long cursor = 0;
        if (context.Request.Headers.ContainsKey("Last-Event-ID") &&
            (header.Length is < 1 or > 15 || !long.TryParse(header, NumberStyles.None, CultureInfo.InvariantCulture, out cursor)))
        {
            context.Response.StatusCode = 400;
            context.Response.ContentType = "application/json";
            await context.Response.Body.WriteAsync(HoldSample.Error("Invalid event cursor"), context.RequestAborted);
            return;
        }
        bool admitted;
        lock (_sync)
        {
            admitted = _clients < 16;
            if (admitted) _clients++;
            cursor = Math.Min(cursor, _lastId);
        }
        if (!admitted)
        {
            context.Response.StatusCode = 429;
            context.Response.ContentType = "application/json";
            await context.Response.Body.WriteAsync(HoldSample.Error("Too many event streams"), context.RequestAborted);
            return;
        }
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted, lifetime.ApplicationStopping);
        try
        {
            context.Response.ContentType = "text/event-stream";
            await context.Response.Body.WriteAsync(Encoding.UTF8.GetBytes(": connected\n\n"), stop.Token);
            await context.Response.Body.FlushAsync(stop.Token);
            while (!stop.IsCancellationRequested)
            {
                Frame[] pending;
                Task changed;
                lock (_sync)
                {
                    pending = _history.Where(frame => frame.Id > cursor).ToArray();
                    changed = _changed.Task;
                }
                foreach (Frame frame in pending)
                {
                    await context.Response.Body.WriteAsync(frame.Bytes, stop.Token);
                    cursor = frame.Id;
                }
                if (pending.Length > 0) await context.Response.Body.FlushAsync(stop.Token);
                await changed.WaitAsync(stop.Token);
            }
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested) { }
        finally
        {
            lock (_sync) _clients--;
        }
    }
}
