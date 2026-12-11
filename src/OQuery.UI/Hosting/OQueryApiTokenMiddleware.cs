using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace OQuery.UI.Hosting;

public static class OQueryApiTokenExtensions
{
    public const string HeaderName = "X-OQuery-Desktop-Token";

    /// <summary>
    /// Rejects requests outside <paramref name="uiBasePath"/> that do not carry <see cref="HeaderName"/> with the expected token.
    /// The UI path stays open so the page can load and receive the token. Register before <c>UseOQuery</c>.
    /// </summary>
    public static IApplicationBuilder UseOQueryApiToken(this IApplicationBuilder app, string token, string uiBasePath)
    {
        ArgumentNullException.ThrowIfNull(app);
        if (string.IsNullOrEmpty(token))
            throw new ArgumentException("The API token must not be empty.", nameof(token));

        var expected = Encoding.UTF8.GetBytes(token);
        var uiPath = new PathString(uiBasePath.TrimEnd('/'));

        app.Use(async (context, next) =>
        {
            if (context.Request.Path.StartsWithSegments(uiPath, StringComparison.OrdinalIgnoreCase))
            {
                await next(context);
                return;
            }

            if (context.Request.Headers.TryGetValue(HeaderName, out var provided)
                && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(provided.ToString()), expected))
            {
                await next(context);
                return;
            }

            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        });

        return app;
    }
}
