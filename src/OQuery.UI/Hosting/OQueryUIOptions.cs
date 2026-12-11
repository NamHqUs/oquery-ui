namespace OQuery.UI.Hosting;

/// <summary>
/// Settings for serving the embedded frontend from <c>UseOQueryUI</c>.
/// </summary>
public sealed class OQueryUIOptions
{
    /// <summary>URL path where the frontend is served. Must start with '/' and must not end with '/'.</summary>
    public string BasePath { get; set; } = "/oquery";

    /// <summary>
    /// Per-launch token for desktop sidecars. When set, the page receives it as <c>apiToken</c> and must send it
    /// with API calls (see <c>UseOQueryApiToken</c>). Leave null for web deployments.
    /// </summary>
    public string? ApiToken { get; set; }
}
