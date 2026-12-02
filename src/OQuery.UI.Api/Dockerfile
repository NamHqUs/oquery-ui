# See https://aka.ms/customizecontainer to learn how to customize your debug container and how Visual Studio uses this Dockerfile to build your images for faster debugging.

# This stage is used when running from VS in fast mode (Default for Debug configuration)
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
USER $APP_UID
WORKDIR /app
COPY ["oquery/data-storage/northstar-demo/", "/oquery/data-storage/northstar-demo/"]
COPY ["oquery/data-storage/unit-test/", "/oquery/data-storage/unit-test/"]
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080


# This stage is used to build the service project
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG BUILD_CONFIGURATION=Release
WORKDIR /workspace
COPY ["src/Directory.Build.props", "src/"]
COPY ["src/Directory.Packages.props", "src/"]
COPY ["src/OQuery.UI.Api/OQuery.UI.Api.csproj", "src/OQuery.UI.Api/"]
COPY ["src/OQuery.UI.Storage.Files/OQuery.UI.Storage.Files.csproj", "src/OQuery.UI.Storage.Files/"]
COPY ["src/OQuery.UI.Abstracts/OQuery.UI.Abstracts.csproj", "src/OQuery.UI.Abstracts/"]
COPY ["src/OQuery.UI.Storage.Postgres/OQuery.UI.Storage.Postgres.csproj", "src/OQuery.UI.Storage.Postgres/"]
COPY ["src/OQuery.UI.SetupTests/OQuery.UI.SetupTests.csproj", "src/OQuery.UI.SetupTests/"]
COPY ["src/OQuery.UI/OQuery.UI.csproj", "src/OQuery.UI/"]
COPY ["src/OQuery.Dialects.Common/OQuery.Dialects.Common.csproj", "src/OQuery.Dialects.Common/"]
COPY ["src/OQuery.Dialects.Sqlite/OQuery.Dialects.Sqlite.csproj", "src/OQuery.Dialects.Sqlite/"]
COPY ["src/OQuery.Dialects.Postgres/OQuery.Dialects.Postgres.csproj", "src/OQuery.Dialects.Postgres/"]
COPY ["src/OQuery.Dialects.SqlServer/OQuery.Dialects.SqlServer.csproj", "src/OQuery.Dialects.SqlServer/"]
COPY ["src/OQuery.Dialects.CockroachDb/OQuery.Dialects.CockroachDb.csproj", "src/OQuery.Dialects.CockroachDb/"]
COPY ["src/OQuery.Dialects.MySql/OQuery.Dialects.MySql.csproj", "src/OQuery.Dialects.MySql/"]
COPY ["src/OQuery.Dialects.Oracle/OQuery.Dialects.Oracle.csproj", "src/OQuery.Dialects.Oracle/"]
COPY ["src/OQuery.Dialects.Db2/OQuery.Dialects.Db2.csproj", "src/OQuery.Dialects.Db2/"]
COPY ["src/OQuery.Dialects.Firebird/OQuery.Dialects.Firebird.csproj", "src/OQuery.Dialects.Firebird/"]
COPY ["src/OQuery.Dialects.SapHana/OQuery.Dialects.SapHana.csproj", "src/OQuery.Dialects.SapHana/"]
COPY ["src/Shared/", "src/Shared/"]
COPY ["oquery/src/Directory.Build.props", "oquery/src/"]
COPY ["oquery/src/OQuery/OQuery.csproj", "oquery/src/OQuery/"]
COPY ["oquery/README.md", "oquery/"]
COPY ["oquery/MANUAL.md", "oquery/"]
COPY ["oquery/TECH.md", "oquery/"]
COPY ["oquery/QUERY-MODEL-REFERENCE.md", "oquery/"]
COPY ["oquery/LICENSE", "oquery/"]
RUN dotnet restore "./src/OQuery.UI.Api/OQuery.UI.Api.csproj"
COPY ["src/", "src/"]
COPY ["oquery/src/", "oquery/src/"]
WORKDIR "/workspace/src/OQuery.UI.Api"
RUN dotnet build "./OQuery.UI.Api.csproj" -c $BUILD_CONFIGURATION -o /app/build

# This stage is used to publish the service project to be copied to the final stage
FROM build AS publish
ARG BUILD_CONFIGURATION=Release
RUN dotnet publish "./OQuery.UI.Api.csproj" -c $BUILD_CONFIGURATION -o /app/publish /p:UseAppHost=false

# This stage is used in production or when running from VS in regular mode (Default when not using the Debug configuration)
FROM base AS final
WORKDIR /app
COPY --from=publish /app/publish .
ENTRYPOINT ["dotnet", "OQuery.UI.Api.dll"]