using Microsoft.Extensions.Options;
using OQuery.UI.Abstracts.Repositories;
using OQuery.UI.Application;
using OQuery.UI.Hosting;
using OQuery.UI.Storage.Postgres.Analytics;

// Sample host: the OQuery.UI library provides AddOQuery (services), UseOQuery (API + Swagger) and UseOQueryUI (embedded frontend).
var configuration = new ConfigurationBuilder()
    // OQUERY_CONFIG_DIR lets the desktop shell point the sidecar at its bundled appsettings.json. Default is the executable folder.
    .SetBasePath(Environment.GetEnvironmentVariable("OQUERY_CONFIG_DIR") is { Length: > 0 } configDir ? configDir : AppContext.BaseDirectory)
    .AddJsonFile("appsettings.json", optional: false, reloadOnChange: true)
    .AddUserSecrets<Program>()
    .AddEnvironmentVariables()
    .BuildTemplateConfig();

var builder = WebApplication.CreateBuilder(args);
builder.Configuration.AddConfiguration(configuration);

// The host supplies the database dialects and the Postgres analytics store; the library does not reference them.
DialectModules.RegisterAll();
builder.Services.AddSingleton<IAnalyticsRepository>(sp => new PostgresAnalyticsRepository(
    sp.GetRequiredService<IOptions<OQueryOptions>>().Value.Analytics.ConnectionString
    ?? throw new InvalidOperationException("Analytics is not configured.")));

builder.Services.AddOQuery();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

// Allowed origins for a desktop UI-only build, which calls this API from the Tauri webview origin.
// Empty by default, so web deployments are unchanged. Example: Cors__AllowedOrigins__0=tauri://localhost
var corsOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
if (corsOrigins.Length > 0)
    builder.Services.AddCors(cors => cors.AddDefaultPolicy(policy => policy
        .WithOrigins(corsOrigins)
        .AllowAnyHeader()
        .AllowAnyMethod()
        .AllowCredentials()));

var app = builder.Build();

if (corsOrigins.Length > 0)
    app.UseCors();

app.UseSwagger();
app.UseSwaggerUI(swagger =>
{
    swagger.RoutePrefix = "swagger";
    swagger.SwaggerEndpoint("/swagger/v1/swagger.json", "OQuery API v1");
});

// Desktop sidecars receive a per-launch token from the shell; web deployments leave it unset and skip the check.
var desktopToken = Environment.GetEnvironmentVariable("OQUERY_DESKTOP_TOKEN");
var uiBasePath = new OQueryUIOptions().BasePath;
if (!string.IsNullOrEmpty(desktopToken))
    app.UseOQueryApiToken(desktopToken, uiBasePath);

app.UseOQuery();
app.UseOQueryUI(ui => ui.ApiToken = desktopToken);

app.Run();
