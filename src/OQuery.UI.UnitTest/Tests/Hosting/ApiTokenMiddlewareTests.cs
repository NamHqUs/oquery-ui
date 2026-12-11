using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using OQuery.UI.Hosting;

namespace OQuery.UnitTest.Tests.Hosting;

[TestFixture]
public class ApiTokenMiddlewareTests
{
    private const string Token = "desktop-token";
    private const string UiPath = "/oquery";

    [TestCase("/db/connections", null, 401)]
    [TestCase("/db/connections", "wrong-token", 401)]
    [TestCase("/db/connections", Token, 200)]
    [TestCase("/oquery/", null, 200)]
    [TestCase("/oquery/assets/app.js", null, 200)]
    public async Task Request_IsAuthorized_OnlyWithTokenOutsideUiPath(string path, string? header, int expectedStatus)
    {
        var context = new DefaultHttpContext();
        context.Request.Path = path;
        if (header is not null)
            context.Request.Headers[OQueryApiTokenExtensions.HeaderName] = header;

        var builder = new ApplicationBuilder(new ServiceCollection().BuildServiceProvider());
        builder.UseOQueryApiToken(Token, UiPath);
        builder.Run(ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status200OK;
            return Task.CompletedTask;
        });

        await builder.Build()(context);

        Assert.That(context.Response.StatusCode, Is.EqualTo(expectedStatus));
    }
}
