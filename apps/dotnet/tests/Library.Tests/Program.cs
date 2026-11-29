// Protected build file (ADR 0005), nuget-mstest-sqlite-review.md 6.1.8: the test entry point registers
// only MSTest, with telemetry off in code.
using System.Reflection;
using Microsoft.Testing.Platform.Builder;
using Microsoft.VisualStudio.TestTools.UnitTesting;

internal static class Program
{
    private static async Task<int> Main(string[] args)
    {
        ITestApplicationBuilder builder = await TestApplication.CreateBuilderAsync(
            args, new TestApplicationOptions { EnableTelemetry = false });
        builder.AddMSTest(() => new[] { Assembly.GetExecutingAssembly() });
        using ITestApplication app = await builder.BuildAsync();
        return await app.RunAsync();
    }
}
