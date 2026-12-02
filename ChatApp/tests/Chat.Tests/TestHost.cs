using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Chat.Infrastructure.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Chat.Tests;

public class ChatApiFactory : WebApplicationFactory<Program>
{
    static ChatApiFactory()
    {
        // Environment variables are visible to builder.Configuration before the app is built.
        Environment.SetEnvironmentVariable("Jwt__Key", "test-only-key-test-only-key-test-only-key-123456");
        Environment.SetEnvironmentVariable("RateLimiting__AuthPermitLimit", "100000");
        Environment.SetEnvironmentVariable("Storage__RootPath", Path.Combine(Path.GetTempPath(), "chat-tests-" + Guid.NewGuid().ToString("N")));
    }

    private readonly string _dbName = "chat-" + Guid.NewGuid();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.ConfigureServices(services =>
        {
            services.RemoveAll<DbContextOptions<AppDbContext>>();
            services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(_dbName));
        });
    }

    public TestUser NewClient()
    {
        var http = CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost"), HandleCookies = true });
        return new TestUser(http);
    }
}

/// <summary>An HTTP client with its own cookie jar that mimics the SPA: reads the XSRF cookie value and echoes it in a header.</summary>
public class TestUser(HttpClient http)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };
    public HttpClient Http { get; } = http;
    public Guid Id { get; private set; }

    public async Task<HttpResponseMessage> RegisterAsync(string name)
    {
        var res = await Http.PostAsJsonAsync("/api/auth/register",
            new { email = $"{name}@test.local", userName = name, fullName = name, displayName = name, password = "Passw0rd!" });
        if (res.IsSuccessStatusCode) await CaptureAsync(res);
        return res;
    }

    public async Task<HttpResponseMessage> LoginAsync(string name, string password = "Passw0rd!")
    {
        var res = await Http.PostAsJsonAsync("/api/auth/login", new { emailOrUserName = name, password });
        if (res.IsSuccessStatusCode) await CaptureAsync(res);
        return res;
    }

    private async Task CaptureAsync(HttpResponseMessage res)
    {
        var body = await res.Content.ReadFromJsonAsync<JsonElement>(Json);
        Id = body.GetProperty("user").GetProperty("id").GetGuid();
        Http.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        Http.DefaultRequestHeaders.Add("X-XSRF-TOKEN", body.GetProperty("csrfToken").GetString());
    }

    public async Task<T> ReadAsync<T>(HttpResponseMessage res) => (await res.Content.ReadFromJsonAsync<T>(Json))!;

    public async Task<Guid> PrivateConversationWithAsync(TestUser other)
    {
        var res = await Http.PostAsync($"/api/conversations/private/{other.Id}", null);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<JsonElement>(Json)).GetProperty("id").GetGuid();
    }

    public async Task<long> SendAsync(Guid conversationId, string text)
    {
        var res = await Http.PostAsJsonAsync($"/api/conversations/{conversationId}/messages", new { content = text });
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<JsonElement>(Json)).GetProperty("id").GetInt64();
    }
}
