using Microsoft.AspNetCore.Http;
using OQuery.UI.Application.Middlewares;

namespace OQuery.UnitTest.Tests.Hosting;

[TestFixture]
public class UserSectionTests
{
    [Test]
    public void UserSection_IssuesCookie_WhenMissing()
    {
        var context = new DefaultHttpContext();

        var sectionId = CreateManager(context).GetSectionId();

        Assert.That(Guid.TryParse(sectionId, out _), Is.True);
        var setCookie = context.Response.Headers["Set-Cookie"].ToString();
        Assert.That(setCookie, Does.StartWith($"{UserSectionManager.CookieName}={sectionId}"));
        Assert.That(setCookie, Does.Contain("httponly"));
        Assert.That(setCookie, Does.Contain("samesite=lax"));
    }

    [Test]
    public void UserSection_ReusesValidCookie_WithoutReissuing()
    {
        var existing = Guid.CreateVersion7().ToString("D");
        var context = new DefaultHttpContext();
        context.Request.Headers.Cookie = $"{UserSectionManager.CookieName}={existing}";

        var sectionId = CreateManager(context).GetSectionId();

        Assert.That(sectionId, Is.EqualTo(existing));
        Assert.That(context.Response.Headers.ContainsKey("Set-Cookie"), Is.False);
    }

    [Test]
    public void UserSection_ReplacesInvalidCookie()
    {
        var context = new DefaultHttpContext();
        context.Request.Headers.Cookie = $"{UserSectionManager.CookieName}=not-a-guid";

        var sectionId = CreateManager(context).GetSectionId();

        Assert.That(Guid.TryParse(sectionId, out _), Is.True);
        Assert.That(context.Response.Headers["Set-Cookie"].ToString(), Does.StartWith($"{UserSectionManager.CookieName}={sectionId}"));
    }

    private static UserSectionManager CreateManager(HttpContext context)
    {
        var accessor = new HttpContextAccessor { HttpContext = context };
        return new UserSectionManager(accessor);
    }
}
