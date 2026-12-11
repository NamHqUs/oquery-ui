using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using OQuery.UI.Hosting;

namespace OQuery.UnitTest.Tests.Hosting;

[TestFixture]
public class OQueryHostingTests
{
    [Test]
    public async Task UseOQuery_MapsApplicationControllers_WithoutAnalyticsEndpoints()
    {
        var builder = WebApplication.CreateBuilder();
        builder.Services.AddOQuery(options =>
        {
            options.Repositories.Files.UserData = "unused-userdata";
            options.Seeds.DataSets = [];
            options.Security.EncryptionKey = "unused-test-key";
        });
        await using var app = builder.Build();

        app.UseOQuery();
        var routes = ((IEndpointRouteBuilder)app).DataSources
            .SelectMany(source => source.Endpoints)
            .OfType<RouteEndpoint>()
            .Select(endpoint => endpoint.RoutePattern.RawText ?? "")
            .ToArray();

        Assert.That(routes, Has.Some.StartsWith("db/"));
        Assert.That(routes.Any(route => route.Contains("analytics", StringComparison.OrdinalIgnoreCase)), Is.False);
    }
}
