# ASP.NET Core for the local hold demo

The demo uses the ASP.NET Core 10.0.15 shared framework included in the [reviewed SDK 10.0.404](dotnet-sdk-review.md). The host binds one ephemeral IPv4 loopback port. Its two routes expose a disposable sample and the existing patron-profile hold command. It accepts writes from the listener’s own origin and limits request bodies to 65,536 bytes.

The isolated compilation identified twelve additional direct assembly references in `Library.Demo`. A dedicated thread opens, uses and closes the sample’s SQLite connections. The worker already permits the base runtime assemblies for that thread and its request queue. The worker grants them by the exact project path in its root-owned build pins. The build policy admits one framework reference in that project. The other five compiled projects retained their existing permissions.

| What the host uses | Additional assembly references |
|---|---|
| Empty host, startup and shutdown | Microsoft.AspNetCore, Microsoft.AspNetCore.Hosting.Abstractions, Microsoft.Extensions.Hosting.Abstractions |
| Routing and service registration | Microsoft.AspNetCore.Routing, Microsoft.Extensions.DependencyInjection.Abstractions |
| HTTP request, response and headers | Microsoft.AspNetCore.Http.Abstractions, Microsoft.AspNetCore.Http.Features, Microsoft.Extensions.Primitives |
| Kestrel listener, limits, sockets and IPv4 loopback | Microsoft.AspNetCore.Server.Kestrel, Microsoft.AspNetCore.Server.Kestrel.Core, Microsoft.AspNetCore.Server.Kestrel.Transport.Sockets, System.Net.Primitives |

The VM measurement checked all six repository assemblies and the native SQLite digest. As negative controls, each non-host project rejected the twelve additional references, the host rejected an unrelated XML assembly, and changing the host framework failed the pin check. Review changes to the host’s framework, direct references, listener scope or deployment environment before enabling them.
