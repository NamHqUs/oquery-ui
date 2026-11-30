using NUnit.Framework;
using OQuery.UI.Abstracts.Dto;
using OQuery.UI.Services;

namespace OQuery.UI.Api.UnitTest;

[TestFixture]
internal sealed class ColumnFilterTests
{
    [Test]
    public void Build_ReturnsNull_WhenNoFilterIsSet()
    {
        Assert.That(ColumnFilter.Build(null), Is.Null);
        Assert.That(ColumnFilter.Build(new Dictionary<string, string>()), Is.Null);
    }

    [Test]
    public void Build_TurnsEachColumnIntoContainsCondition_AndSkipsEmptyValues()
    {
        var filter = ColumnFilter.Build(new Dictionary<string, string> { ["Name"] = "abc", ["City"] = "" });

        Assert.That(filter, Is.Not.Null);
        Assert.That(filter!.ToText(), Does.Contain("Name LIKE <%abc%>"));
        Assert.That(filter.ToText(), Does.Not.Contain("City"));
    }

    [Test]
    public void Build_UsesAnExplicitComparisonOperatorWhenProvided()
    {
        var filter = ColumnFilter.Build(new Dictionary<string, string> { ["Salary"] = "> 100000" });

        Assert.That(filter, Is.Not.Null);
        Assert.That(filter!.ToText(), Does.Contain("Salary > <100000>"));
    }

    [Test]
    public void Build_RejectsValueThatWouldEndTheLiteral()
    {
        Assert.That(
            () => ColumnFilter.Build(new Dictionary<string, string> { ["Name"] = "a>b" }),
            Throws.TypeOf<ArgumentException>());
    }

    [Test]
    public void Build_RejectsColumnNameThatIsNotAnIdentifier()
    {
        Assert.That(
            () => ColumnFilter.Build(new Dictionary<string, string> { ["Name Where 1=1 --"] = "x" }),
            Throws.TypeOf<ArgumentException>());
    }

    [Test]
    public void Build_KeepsSortPriorityAndRejectsDuplicateOrInvalidColumns()
    {
        var sorts = ColumnSort.Build([new ColumnSortRequest("Name", false), new ColumnSortRequest("Id", true)]);

        Assert.That(sorts!.Select(sort => sort.ToText()), Is.EqualTo(new[] { "Name Ascending", "Id Descending" }));
        Assert.That(() => ColumnSort.Build([new ColumnSortRequest("Name", false), new ColumnSortRequest("name", true)]), Throws.TypeOf<ArgumentException>());
        Assert.That(() => ColumnSort.Build([new ColumnSortRequest("Name; DROP", false)]), Throws.TypeOf<ArgumentException>());
    }

    [Test]
    public void Apply_SortsByAliasOfProjectedAggregate_AndRejectsUnprojectedAggregate()
    {
        var query = new QueryStatement("Sellers")
        {
            Projections = [new ProjectionDefinition(new FieldDefinition("Id")), new ProjectionDefinition(new FieldDefinition("Members.Count()"))],
        };

        var sorted = ColumnSort.Apply(query, [new ColumnSortRequest("Members.Count()", true)]);

        Assert.That(sorted.Projections![1].Alias, Is.EqualTo("Members.Count()"));
        Assert.That(sorted.Sorts!.Select(sort => sort.ToText()), Is.EqualTo(new[] { "Members.Count() Descending" }));
        Assert.That(() => ColumnSort.Apply(query with { Projections = [new ProjectionDefinition(new FieldDefinition("Id"))] }, [new ColumnSortRequest("Members.Count()", false)]),
            Throws.TypeOf<ArgumentException>());
    }
}
