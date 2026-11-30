using OQuery.QueryDefinitions.Parsers;

namespace OQuery.UnitTest.Setup;

public static class QueryDefinitionLoader
{
    public static QueryStatement Load(string path)
        => QueryDefinitionJsonParser.Parse(File.ReadAllText(path));
}
