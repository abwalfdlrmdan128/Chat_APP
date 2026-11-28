using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Chat.Tests;

public class AuthTests : IClassFixture<ChatApiFactory>
{
    private readonly ChatApiFactory _f;
    public AuthTests(ChatApiFactory f) => _f = f;

    [Fact]
    public async Task Protected_endpoint_without_cookie_returns_401()
    {
        var u = _f.NewClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await u.Http.GetAsync("/api/conversations")).StatusCode);
    }

    [Fact]
    public async Task Register_sets_httponly_cookie_and_never_returns_the_jwt_in_the_body()
    {
        var u = _f.NewClient();
        var res = await u.RegisterAsync("alice1");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var cookies = res.Headers.GetValues("Set-Cookie").ToList();
        Assert.Contains(cookies, c => c.StartsWith("token=") && c.Contains("httponly", StringComparison.OrdinalIgnoreCase));
        Assert.DoesNotContain("token", (await res.Content.ReadAsStringAsync()).Replace("csrfToken", ""), StringComparison.OrdinalIgnoreCase);
        var me = await u.Http.GetAsync("/api/auth/me");
        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
    }

    [Fact]
    public async Task Login_with_wrong_password_returns_401()
    {
        var u = _f.NewClient();
        await u.RegisterAsync("bob1");
        var other = _f.NewClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await other.LoginAsync("bob1", "WrongPass1!")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await other.LoginAsync("bob1")).StatusCode);
    }

    [Fact]
    public async Task Duplicate_registration_is_rejected()
    {
        await _f.NewClient().RegisterAsync("dupe1");
        Assert.Equal(HttpStatusCode.BadRequest, (await _f.NewClient().RegisterAsync("dupe1")).StatusCode);
    }

    [Fact]
    public async Task Unsafe_request_without_csrf_header_is_rejected()
    {
        var u = _f.NewClient();
        await u.RegisterAsync("csrf1");
        u.Http.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        var res = await u.Http.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = "Passw0rd!", newPassword = "Passw0rd!2" });
        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }
}

public class ConversationAccessTests : IClassFixture<ChatApiFactory>
{
    private readonly ChatApiFactory _f;
    public ConversationAccessTests(ChatApiFactory f) => _f = f;

    private async Task<TestUser> UserAsync(string name) { var u = _f.NewClient(); await u.RegisterAsync(name); return u; }

    [Fact]
    public async Task Private_conversation_is_created_once_and_reused()
    {
        var a = await UserAsync("pa1"); var b = await UserAsync("pb1");
        var c1 = await a.PrivateConversationWithAsync(b);
        var c2 = await b.PrivateConversationWithAsync(a);
        Assert.Equal(c1, c2);
    }

    [Fact]
    public async Task Outsider_cannot_read_or_send_in_someone_elses_conversation()
    {
        var a = await UserAsync("oa1"); var b = await UserAsync("ob1"); var evil = await UserAsync("oc1");
        var conv = await a.PrivateConversationWithAsync(b);
        await a.SendAsync(conv, "secret");

        Assert.Equal(HttpStatusCode.NotFound, (await evil.Http.GetAsync($"/api/conversations/{conv}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await evil.Http.GetAsync($"/api/conversations/{conv}/messages")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await evil.Http.PostAsJsonAsync($"/api/conversations/{conv}/messages", new { content = "hi" })).StatusCode);
    }

    [Fact]
    public async Task Cannot_start_a_conversation_with_yourself()
    {
        var a = await UserAsync("self1");
        Assert.Equal(HttpStatusCode.BadRequest, (await a.Http.PostAsync($"/api/conversations/private/{a.Id}", null)).StatusCode);
    }
}

public class MessageTests : IClassFixture<ChatApiFactory>
{
    private readonly ChatApiFactory _f;
    public MessageTests(ChatApiFactory f) => _f = f;

    private async Task<TestUser> UserAsync(string name) { var u = _f.NewClient(); await u.RegisterAsync(name); return u; }

    [Fact]
    public async Task Only_the_sender_can_edit_a_message()
    {
        var a = await UserAsync("ma1"); var b = await UserAsync("mb1");
        var conv = await a.PrivateConversationWithAsync(b);
        var id = await a.SendAsync(conv, "hello");

        Assert.Equal(HttpStatusCode.Forbidden, (await b.Http.PutAsJsonAsync($"/api/messages/{id}", new { content = "hacked" })).StatusCode);
        var ok = await a.Http.PutAsJsonAsync($"/api/messages/{id}", new { content = "hello again" });
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var body = await ok.Content.ReadFromJsonAsync<JsonElement>(TestUser.Json);
        Assert.True(body.GetProperty("isEdited").GetBoolean());
    }

    [Fact]
    public async Task Delete_for_everyone_is_restricted_to_the_sender_in_private_chats()
    {
        var a = await UserAsync("da1"); var b = await UserAsync("db1");
        var conv = await a.PrivateConversationWithAsync(b);
        var id = await a.SendAsync(conv, "oops");

        Assert.Equal(HttpStatusCode.Forbidden, (await b.Http.DeleteAsync($"/api/messages/{id}?forEveryone=true")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await a.Http.DeleteAsync($"/api/messages/{id}?forEveryone=true")).StatusCode);

        var page = await b.Http.GetFromJsonAsync<JsonElement>($"/api/conversations/{conv}/messages", TestUser.Json);
        var msg = page.GetProperty("items")[0];
        Assert.True(msg.GetProperty("isDeleted").GetBoolean());
        Assert.Equal(JsonValueKind.Null, msg.GetProperty("content").ValueKind);
    }

    [Fact]
    public async Task Delete_for_me_hides_the_message_only_for_the_caller()
    {
        var a = await UserAsync("fa1"); var b = await UserAsync("fb1");
        var conv = await a.PrivateConversationWithAsync(b);
        var id = await a.SendAsync(conv, "just me");
        Assert.Equal(HttpStatusCode.NoContent, (await b.Http.DeleteAsync($"/api/messages/{id}")).StatusCode);

        var forB = await b.Http.GetFromJsonAsync<JsonElement>($"/api/conversations/{conv}/messages", TestUser.Json);
        var forA = await a.Http.GetFromJsonAsync<JsonElement>($"/api/conversations/{conv}/messages", TestUser.Json);
        Assert.Equal(0, forB.GetProperty("items").GetArrayLength());
        Assert.Equal(1, forA.GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task Pagination_returns_pages_in_chronological_order_and_supports_cursor()
    {
        var a = await UserAsync("pga1"); var b = await UserAsync("pgb1");
        var conv = await a.PrivateConversationWithAsync(b);
        for (var i = 1; i <= 25; i++) await a.SendAsync(conv, $"m{i}");

        var p1 = await a.Http.GetFromJsonAsync<JsonElement>($"/api/conversations/{conv}/messages?pageNumber=1&pageSize=10", TestUser.Json);
        Assert.Equal(10, p1.GetProperty("items").GetArrayLength());
        Assert.Equal(25, p1.GetProperty("totalCount").GetInt32());
        Assert.True(p1.GetProperty("hasMore").GetBoolean());
        Assert.Equal("m16", p1.GetProperty("items")[0].GetProperty("content").GetString());
        Assert.Equal("m25", p1.GetProperty("items")[9].GetProperty("content").GetString());

        var p3 = await a.Http.GetFromJsonAsync<JsonElement>($"/api/conversations/{conv}/messages?pageNumber=3&pageSize=10", TestUser.Json);
        Assert.Equal(5, p3.GetProperty("items").GetArrayLength());
        Assert.False(p3.GetProperty("hasMore").GetBoolean());

        var firstId = p1.GetProperty("items")[0].GetProperty("id").GetInt64();
        var older = await a.Http.GetFromJsonAsync<JsonElement>($"/api/conversations/{conv}/messages?pageSize=10&beforeMessageId={firstId}", TestUser.Json);
        Assert.Equal("m15", older.GetProperty("items")[9].GetProperty("content").GetString());
    }

    [Fact]
    public async Task Read_receipts_update_unread_count_and_sender_status()
    {
        var a = await UserAsync("ra1"); var b = await UserAsync("rb1");
        var conv = await a.PrivateConversationWithAsync(b);
        var id = await a.SendAsync(conv, "read me");

        var list = await b.Http.GetFromJsonAsync<JsonElement>("/api/conversations", TestUser.Json);
        Assert.Equal(1, list[0].GetProperty("unreadCount").GetInt32());

        Assert.Equal(HttpStatusCode.NoContent, (await b.Http.PostAsync($"/api/messages/{id}/read", null)).StatusCode);

        list = await b.Http.GetFromJsonAsync<JsonElement>("/api/conversations", TestUser.Json);
        Assert.Equal(0, list[0].GetProperty("unreadCount").GetInt32());
        var page = await a.Http.GetFromJsonAsync<JsonElement>($"/api/conversations/{conv}/messages", TestUser.Json);
        Assert.Equal("Read", page.GetProperty("items")[0].GetProperty("status").GetString());
    }

    [Fact]
    public async Task Duplicate_client_message_id_does_not_create_a_second_message()
    {
        var a = await UserAsync("ca1"); var b = await UserAsync("cb1");
        var conv = await a.PrivateConversationWithAsync(b);
        var body = new { content = "once", clientMessageId = "abc-123" };
        var r1 = await a.Http.PostAsJsonAsync($"/api/conversations/{conv}/messages", body);
        var r2 = await a.Http.PostAsJsonAsync($"/api/conversations/{conv}/messages", body);
        var id1 = (await r1.Content.ReadFromJsonAsync<JsonElement>(TestUser.Json)).GetProperty("id").GetInt64();
        var id2 = (await r2.Content.ReadFromJsonAsync<JsonElement>(TestUser.Json)).GetProperty("id").GetInt64();
        Assert.Equal(id1, id2);
    }
}

public class GroupTests : IClassFixture<ChatApiFactory>
{
    private readonly ChatApiFactory _f;
    public GroupTests(ChatApiFactory f) => _f = f;

    private async Task<TestUser> UserAsync(string name) { var u = _f.NewClient(); await u.RegisterAsync(name); return u; }

    private static async Task<Guid> CreateGroupAsync(TestUser admin, params TestUser[] members)
    {
        var res = await admin.Http.PostAsJsonAsync("/api/conversations/group", new { name = "Team", memberIds = members.Select(m => m.Id).ToArray() });
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        return (await res.Content.ReadFromJsonAsync<JsonElement>(TestUser.Json)).GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task Only_admins_can_add_members_rename_or_remove()
    {
        var admin = await UserAsync("ga1"); var member = await UserAsync("gb1"); var newbie = await UserAsync("gc1");
        var g = await CreateGroupAsync(admin, member);

        Assert.Equal(HttpStatusCode.Forbidden, (await member.Http.PostAsJsonAsync($"/api/conversations/{g}/members", new { userIds = new[] { newbie.Id } })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.Http.PutAsJsonAsync($"/api/conversations/{g}", new { name = "Mine" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await member.Http.DeleteAsync($"/api/conversations/{g}/members/{admin.Id}")).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await admin.Http.PostAsJsonAsync($"/api/conversations/{g}/members", new { userIds = new[] { newbie.Id } })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await newbie.Http.GetAsync($"/api/conversations/{g}")).StatusCode);
    }

    [Fact]
    public async Task Removed_member_loses_access_and_non_members_cannot_see_the_group()
    {
        var admin = await UserAsync("ha1"); var member = await UserAsync("hb1"); var outsider = await UserAsync("hc1");
        var g = await CreateGroupAsync(admin, member);

        Assert.Equal(HttpStatusCode.NotFound, (await outsider.Http.GetAsync($"/api/conversations/{g}")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.DeleteAsync($"/api/conversations/{g}/members/{member.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await member.Http.GetAsync($"/api/conversations/{g}")).StatusCode);
    }

    [Fact]
    public async Task Last_admin_leaving_promotes_another_member()
    {
        var admin = await UserAsync("la1"); var member = await UserAsync("lb1");
        var g = await CreateGroupAsync(admin, member);
        Assert.Equal(HttpStatusCode.NoContent, (await admin.Http.DeleteAsync($"/api/conversations/{g}/members/me")).StatusCode);
        var dto = await member.Http.GetFromJsonAsync<JsonElement>($"/api/conversations/{g}", TestUser.Json);
        Assert.Equal("Admin", dto.GetProperty("myRole").GetString());
    }
}
