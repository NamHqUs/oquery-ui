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
    public void Build_ReadsBetweenInStartsWithAndEndsWithOperators()
    {
        var filter = ColumnFilter.Build(new Dictionary<string, string>
        {
            ["Salary"] = "BETWEEN 100,200",
            ["Id"] = "not in 1,2",
            ["Name"] = "starts with Al",
            ["City"] = "ends with ork",
            ["Code"] = "!= X",
        });

        Assert.That(filter!.ToText(), Does.Contain("Salary BETWEEN <100> + <200>"));
        Assert.That(filter.ToText(), Does.Contain("Id NOT IN <1> + <2>"));
        Assert.That(filter.ToText(), Does.Contain("Name LIKE <Al%>"));
        Assert.That(filter.ToText(), Does.Contain("City LIKE <%ork>"));
        Assert.That(filter.ToText(), Does.Contain("Code <> <X>"));
    }

    [Test]
    public void Build_TreatsWordLikeTextAsContains_WhenNoOperatorWordFollows()
    {
        var filter = ColumnFilter.Build(new Dictionary<string, string> { ["Name"] = "Likely", ["City"] = "Include" });

        Assert.That(filter!.ToText(), Does.Contain("Name LIKE <%Likely%>"));
        Assert.That(filter.ToText(), Does.Contain("City LIKE <%Include%>"));
    }

    [Test]
    public void Build_RejectsBetweenWithoutTwoValues()
    {
        Assert.That(
            () => ColumnFilter.Build(new Dictionary<string, string> { ["Salary"] = "BETWEEN 100" }),
            Throws.TypeOf<ArgumentException>());
    }

    [Test]
    public void Build_RejectsValueThatWouldEndTheLiteral()
    {
        Assert.That(
            () => ColumnFilter.Build(new Dictionary<string, string> { ["Name"] = "a>b" }),
            Throws.TypeOf<ArgumentException>());
    }

    [Test]
    public void Build_KeepsCommasInsideQuotedAndAngleWrappedListValues()
    {
        var filter = ColumnFilter.Build(new Dictionary<string, string> { ["Name"] = "IN \"Smith, John\",Alice,<Doe, Jane>" });

        Assert.That(filter!.ToText(), Is.EqualTo("Name IN <Smith, John> + <Alice> + <Doe, Jane>"));
    }

    [Test]
    public void Build_RejectsUnterminatedQuotedListValue()
    {
        Assert.That(
            () => ColumnFilter.Build(new Dictionary<string, string> { ["Name"] = "IN \"Smith, John" }),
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
