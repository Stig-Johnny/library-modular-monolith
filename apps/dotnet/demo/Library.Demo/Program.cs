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
        object sync = new object();
        HoldSample sample = new HoldSample();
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
            RequestDelegate sampleRoute = context =>
            {
                if (context.Request.Path.Value != "/demo/sample") return UnknownRoute(context);
                byte[] snapshot;
                lock (sync)
                {
                    if (context.Request.Method == "POST")
                    {
                        HoldSample previous = sample;
                        sample = new HoldSample();
                        previous.Dispose();
                    }
                    snapshot = sample.Snapshot();
                }
                return Reply(context, 200, snapshot);
            };
            app.MapGet("/demo/sample", sampleRoute);
            app.MapPost("/demo/sample", sampleRoute);
            RequestDelegate holdRoute = async context =>
            {
                string body;
                try
                {
                    using StreamReader reader = new StreamReader(context.Request.Body, Encoding.UTF8, false, leaveOpen: true);
                    body = await reader.ReadToEndAsync(context.RequestAborted);
                }
                catch (BadHttpRequestException error) when (error.StatusCode == 413)
                {
                    await Reply(context, 413, HoldSample.Error("request body too large"));
                    return;
                }
                HoldHttpResult result;
                lock (sync) result = sample.PlaceHold(context.Request.Path.Value, body);
                await Reply(context, result.Status, result.Reason is null ? null : HoldSample.Error(result.Reason));
            };
            app.MapPost("/profiles/{patronId}/holds", holdRoute);
            app.MapFallback("/{**path}", (RequestDelegate)UnknownRoute);
            await app.StartAsync();
            Console.WriteLine("Open " + app.Urls.Single());
            await app.WaitForShutdownAsync();
        }
        finally
        {
            sample.Dispose();
        }
    }

    private static Task UnknownRoute(HttpContext context) => Reply(context, 404,
        HoldSample.Error(context.Request.Method == "POST" ? "Unknown sample" : "No such route"));

    private static async Task Reply(HttpContext context, int status, byte[]? body)
    {
        context.Response.StatusCode = status;
        if (body is null) return;
        context.Response.ContentType = "application/json";
        await context.Response.Body.WriteAsync(body, context.RequestAborted);
    }
}
