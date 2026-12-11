using Microsoft.Extensions.Options;
using OQuery.QueryDefinitions.Parsers;
using OQuery.UI.Abstracts.Application;
using OQuery.UI.Services;
using OQuery.UI.Application.Middlewares;
using OQuery.UI.Storage.Files;
using OQuery.UI.Storage.Files.FileStorage;
using System.Text.Json.Serialization;

namespace OQuery.UI.Hosting;

public static class OQueryServiceCollectionExtensions
{
    /// <summary>
    /// Registers the OQuery backend. Settings are bound from the "OQuery" configuration section first,
    /// then <paramref name="configure"/> overrides them.
    /// </summary>
    public static IServiceCollection AddOQuery(this IServiceCollection services, Action<OQueryOptions>? configure = null)
    {
        ArgumentNullException.ThrowIfNull(services);

        services.AddOptions<OQueryOptions>()
            .BindConfiguration(OQueryOptions.ConfigurationSection)
            .Configure(options => configure?.Invoke(options))
            .Validate(options => !string.IsNullOrWhiteSpace(options.Repositories.Files.UserData),
                "OQuery:Repositories:Files:UserData is required.")
            .Validate(options => options.DataSets.Values.All(dataSet =>
                    !string.IsNullOrWhiteSpace(dataSet.Dbms) && !string.IsNullOrWhiteSpace(dataSet.ConnectionString)),
                "Each OQuery:DataSets item requires Dbms and ConnectionString.")
            .Validate(options => options.DataSets.Values.All(dataSet =>
                    !dataSet.Seeds.Enabled || !string.IsNullOrWhiteSpace(dataSet.Seeds.BasePath)),
                "OQuery:DataSets:<name>:Seeds:BasePath is required when Seeds:Enabled is true.")
            .Validate(options => !string.IsNullOrWhiteSpace(options.Security.EncryptionKey),
                "OQuery:Security:EncryptionKey is required to encrypt project connection strings.")
            .ValidateOnStart();

        services.AddSingleton(sp => CreateFileRepositoryProvider(sp.GetRequiredService<IOptions<OQueryOptions>>().Value));
        services.AddFileRepositories();
        services.AddDemoServices();
        services.AddHttpContextAccessor();
        services.AddSingleton<IUserSectionManager, UserSectionManager>();

        // Seeding runs once at startup for each data set with Seeds:Enabled; no request path provisions a database.
        services.AddHostedService<DatabaseSeedHostedService>();

        services.AddOptions<MvcOptions>()
            .Configure<IOptions<OQueryOptions>>((mvc, options) =>
                ApiRoutePrefix.Apply(mvc, ApiRoutePrefix.Normalize(options.Value.Api.BasePath)));

        services
            .AddControllers()
            .AddApplicationPart(typeof(OQueryServiceCollectionExtensions).Assembly)
            .AddJsonOptions(options =>
            {
                QueryDefinitionJsonParser.Configure(options.JsonSerializerOptions);
                options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter<DataType>());
                options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter<RelationType>());
            });
        services.ConfigureHttpJsonOptions(options =>
        {
            QueryDefinitionJsonParser.Configure(options.SerializerOptions);
            options.SerializerOptions.Converters.Add(new JsonStringEnumConverter<DataType>());
            options.SerializerOptions.Converters.Add(new JsonStringEnumConverter<RelationType>());
        });
        services.AddProblemDetails();
        services.AddExceptionHandler<ApiExceptionHandler>();

        return services;
    }

    // Projects, Queries and Function definitions are file-based. Built-in queries are consumer-owned: loaded here and passed to the file provider.
    private static FileRepositoryProvider CreateFileRepositoryProvider(OQueryOptions options)
    {
        var seeds = BuiltinDataLoader.Load(options.DataSets.Values
            .Select(dataSet => dataSet.Seeds.BasePath)
            .Where(path => !string.IsNullOrWhiteSpace(path))
            .Select(path => path!));
        return new FileRepositoryProvider(
            new FilePathResolver(options.Repositories.Files.UserData!, options.MultiTenancy),
            seeds.Queries);
    }
}
