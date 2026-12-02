# Chat App — Backend (ASP.NET Core 8 + SignalR + SQL Server)

WhatsApp-style chat backend. **This is stage 1 (backend only). The Angular client (`chat-client`) is stage 2.**

## ⚠️ Verification status (read first)

The environment this was generated in has **no access to nuget.org**, so the full solution could **not** be restored, built, migrated or tested there. What *was* verified:

| Part | Status |
|---|---|
| Chat.Domain + Chat.Application | ✅ compiled with the .NET 8 compiler (FluentValidation replaced by a tiny stub) – 0 errors, 0 nullable warnings |
| Controllers, ChatHub, notifier, middleware (Chat.API except Program.cs) | ✅ compiled against Application – 0 errors |
| Chat.Infrastructure (EF Core, Identity, repositories) | ❌ not compiled (needs EF NuGet packages) |
| Program.cs, Swagger, JwtBearer wiring | ❌ not compiled |
| EF migrations | ❌ **not generated** – you create the first one with one command (below) |
| Unit/integration tests (`tests/Chat.Tests`) | ❌ written, **never run** |
| SignalR flows, SQL queries, file upload | ❌ never executed |

Expect that you may hit a few compile/runtime errors on first build (most likely in EF query translation or package-version details). Paste them to me and we fix them — that's the first thing to do tomorrow before the frontend.

## Prerequisites (Windows)
1. .NET 8 SDK (`dotnet --version` → 8.x)
2. SQL Server: **LocalDB** (installed with Visual Studio, default in `appsettings.json`) **or** Docker (`docker-compose.yml`) **or** any SQL Server (edit the connection string)
3. `dotnet tool install --global dotnet-ef`

## First run (PowerShell, from the solution folder)

```powershell
# 1. Packages + build
dotnet restore
dotnet build

# 2. JWT signing key (kept OUT of source control, stored in user-secrets)
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
dotnet user-secrets set "Jwt:Key" ([Convert]::ToBase64String($b)) --project src/Chat.API

# 3. Trust the dev HTTPS certificate (needed for Secure cookies)
dotnet dev-certs https --trust

# 4. Create the initial migration, then the database
dotnet ef migrations add InitialCreate --project src/Chat.Infrastructure --startup-project src/Chat.API --output-dir Persistence/Migrations
dotnet ef database update --project src/Chat.Infrastructure --startup-project src/Chat.API

# 5. Run
dotnet run --project src/Chat.API --launch-profile https
```
Swagger: https://localhost:7080/swagger  ·  Health: https://localhost:7080/health

(The API also applies pending migrations at startup: `Database:ApplyMigrationsOnStartup`.)

**Docker SQL Server instead of LocalDB:** `copy .env.example .env` (edit the password) → `docker compose up -d` → set
`$env:ConnectionStrings__DefaultConnection = "Server=localhost,1433;Database=ChatAppDb;User Id=sa;Password=<pw>;TrustServerCertificate=True"` before step 4/5.

**Tests:** `dotnet test` (uses EF InMemory; no SQL Server needed).

## Configuration you must / may provide

| Key (env var form) | Required | Notes |
|---|---|---|
| `Jwt:Key` (`Jwt__Key`) | **yes** | ≥32 chars, secret. user-secrets in dev, real secret store in prod |
| `ConnectionStrings:DefaultConnection` | yes (default = LocalDB) | |
| `Cors:AllowedOrigins` | yes | Angular origin(s); defaults `http(s)://localhost:4200` |
| `Auth:Cookie:SameSite` / `SecurePolicy` | no | `Lax` / `Always` default (see cookies below) |
| `Storage:RootPath` | no | default `%LocalAppData%\ChatApp\uploads` |
| `Uploads:MaxFileSizeBytes` / `MaxImageSizeBytes` | no | 25 MB / 5 MB |
| `RateLimiting:AuthPermitLimit` | no | login/register per IP per minute (10) |

## Architecture
```
Chat.Domain          entities, enums, small domain rules (watermarks, private-chat key)
Chat.Application     DTOs, service interfaces + implementations, validators, ports (IFileStorage, IPresenceTracker, IChatNotifier, repositories)
Chat.Infrastructure  EF Core DbContext/configs, repositories, Identity, JWT token service, local file storage, in-memory presence
Chat.API             controllers, ChatHub, SignalR notifier, middleware (errors, CSRF), Program.cs
tests/Chat.Tests     unit + integration tests
```
Dependencies point inward (API → Infrastructure → Application → Domain). Hub and controllers only delegate to application services. Mapping is explicit (no AutoMapper).

### Message status design
* **Sent** – saved in SQL Server (never claimed earlier).
* **Delivered** – recipient's *client* called hub `MessageDelivered(messageId)` after receiving `ReceiveNewMessage`; also set when an offline user connects. Stored as a per-member watermark `LastDeliveredMessageId`.
* **Read** – recipient opened the conversation / called `MarkMessageAsRead`. Stored as per-member watermark `LastReadMessageId` **plus** a `MessageReadReceipt` row per message.
* The sender's status = the *minimum* over all other members (so in groups it's "Read" only when everyone read it). Unread count = messages from others with `Id > LastReadMessageId`.
* Read/deliver only ever touches messages of the one conversation, from other users.

### Reconnect safety
`SendMessage`/REST accept a client-generated `clientMessageId` (unique per sender). A retry after reconnect returns the stored message and does **not** broadcast twice. Clients should also de-duplicate `ReceiveNewMessage` by `id`.

### Presence
`IPresenceTracker` keeps `userId → connectionIds` (multi-tab/multi-device). A user goes offline only when the **last** connection disconnects (then `LastSeen` is stored). `UserConnection` table is intentionally not used. **Limitation:** in-memory = single API instance. To scale out: Redis-backed `IPresenceTracker` + SignalR Redis backplane (the interfaces already isolate this).

### Authentication, cookies, CSRF
* Login/register set an **HttpOnly** cookie `token` (the JWT; never in the response body, never readable by JS) and a **readable** cookie `XSRF-TOKEN`.
* `JwtBearer` reads the token from the cookie (REST, SignalR negotiate and WebSocket alike). Hub identity = `Context.UserIdentifier` (the `NameIdentifier` claim = user id).
* **CSRF** (cookies are sent automatically by browsers, so cookie auth needs CSRF protection): double-submit token. Every POST/PUT/DELETE that carries the auth cookie must send header **`X-XSRF-TOKEN` = value of the `XSRF-TOKEN` cookie** (else 403). Login/register are exempt. Extra layers: `SameSite=Lax`, JSON-only bodies, CORS limited to listed origins, and an `Origin` check on `/hubs/*`.
* **Dev setup:** the Angular dev server should proxy `/api` and `/hubs` to `https://localhost:7080` (`proxy.conf.json`, `ws: true`, `secure: false`) so the browser sees one origin. (Without the proxy, `http://localhost:4200` → `https://localhost:7080` is *cross-site* for modern browsers and Lax cookies won't be sent on XHR.) I'll set this up with the frontend.
* **Prod:** same site (e.g. `app.example.com` + `api.example.com`) keeps `Lax`; truly cross-site needs `SameSite=None` (+Secure) – then rely on the CSRF header + CORS.
* Limitations: no refresh tokens (60 min lifetime, then log in again); logout clears cookies but a stolen token stays valid until it expires.

### Files
Uploads go to `Storage:RootPath` (default `%LocalAppData%\ChatApp\uploads\{attachments|avatars}`), **never** into SQL Server. Names are server-generated GUIDs; the extension + MIME type must match a whitelist (images, mp4/webm/mov, mp3/wav/ogg/m4a, pdf/office/txt/csv/zip; **no svg/html/exe**); image magic-bytes are verified; size limits enforced; paths are validated against traversal. Download is authorized per request (conversation members only); only image/video/audio render inline, everything else is forced to download; `nosniff` is set. Storage sits behind `IFileStorage` (swap for Azure Blob/S3 later). Orphaned uploads (uploaded but never sent) are not cleaned automatically yet.

## REST API (all under cookie auth except where noted)
| Method & route | Purpose |
|---|---|
| POST `/api/auth/register`, `/login` *(anon, rate-limited)* | body → `{ user, csrfToken }` + cookies |
| POST `/api/auth/logout` · GET `/me` · GET `/status` *(anon)* · GET `/csrf` · PUT `/change-password` | |
| GET `/api/users?pageNumber&pageSize` · `/search?query=` · `/{id}` · PUT `/profile` · POST `/profile-picture` (form `file`) | |
| GET `/api/conversations` · `/{id}` · POST `/private/{userId}` · POST `/group` · PUT `/{id}` (rename) · POST `/{id}/picture` | |
| POST `/{id}/members` · DELETE `/{id}/members/{userId}` · DELETE `/{id}/members/me` (leave) · PUT `/{id}/members/{userId}/role` · PUT `/{id}/mute` · POST `/{id}/read` | |
| GET `/api/conversations/{id}/messages?pageNumber&pageSize&beforeMessageId` | oldest→newest; use `beforeMessageId` to load older on scroll-up |
| POST `/api/conversations/{id}/messages` | `{content, replyToMessageId, attachmentIds, clientMessageId}` |
| PUT `/api/messages/{id}` · DELETE `/api/messages/{id}?forEveryone=` · POST `/{id}/read` · POST `/{id}/delivered` · POST `/{id}/reactions` · GET `/{id}/receipts` | |
| POST `/api/attachments` (form `conversationId`, `file`) · GET `/api/attachments/{id}` (`?download=true`) · GET `/api/media/avatars/{key}` | |

Errors are RFC 7807 problem JSON (`400` validation with field errors, `401`, `403` role violation, `404` also for conversations you're not a member of, `409`, `429`, `500`).

## SignalR contract — hub `/hubs/chat` (JSON, enums as strings, camelCase)
**Client → server (invoke):** `SendMessage(conversationId, {content, replyToMessageId, attachmentIds, clientMessageId})` → MessageDto · `EditMessage(messageId, {content})` · `DeleteMessage(messageId, forEveryone)` · `MarkMessageAsRead(messageId)` · `MessageDelivered(messageId)` · `UserTyping(conversationId)` · `UserStoppedTyping(conversationId)` · `JoinConversation(id)` · `LeaveConversation(id)` · `GetOnlineUsers()` → guid[]

**Server → client (on):** `ReceiveNewMessage(MessageDto)` · `MessageUpdated(MessageDto)` · `MessageDeleted({conversationId, messageId, forEveryone, deletedByUserId})` · `MessageDelivered` / `MessageRead({conversationId, userId, upToMessageId, at})` · `UserTyping` / `UserStoppedTyping({conversationId, userId, displayName})` · `UserOnline({userId})` · `UserOffline({userId, lastSeen})` · `OnlineUsersUpdated(guid[])` (sent on connect) · `ConversationUpdated({id,isGroup,name,picture,updatedAt,members[]})` (unknown id → GET it; your id missing from `members` → you were removed)

On connect the server joins the connection to the group of every conversation you belong to. After a reconnect the client must re-fetch the conversation list and the open conversation's latest page (events during the gap are not replayed).

## Manual end-to-end test (Swagger or the Angular UI later)
1. Register User A and User B (two browsers/incognito). 2. A searches B (`/api/users/search?query=`). 3. A `POST /api/conversations/private/{B}`. 4. A sends a message. 5. B sees it (`ReceiveNewMessage`) and B's list shows unread 1. 6. Typing events between both. 7. Close B's tabs → A receives `UserOffline`; reopen → `UserOnline`. 8. B opens the chat → A's message becomes Delivered then Read. 9. Upload a file/image and send it. 10. Create a group with a 3rd user; verify only admins can add/remove/rename. 11. A 4th user calling `/api/conversations/{id}` gets 404.

## Not implemented / known gaps
Frontend (tomorrow) · migrations not pre-generated · nothing was executed (see top) · no refresh tokens · no email confirmation/password reset · no cleanup job for orphan uploads · no message search · presence is single-instance · history before a user joined a group is hidden from them by design.

---

# Frontend (chat-client)

Angular 22 app in `chat-client/` — see `chat-client/README.md`. Quick start after the backend is running:

```powershell
cd chat-client
npm install
npm start          # http://localhost:4200  (proxies /api and /hubs to https://localhost:7080)
```
Then follow "Manual end-to-end test" above with two browsers.
