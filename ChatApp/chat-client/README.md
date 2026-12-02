# chat-client — Angular 22 front end

Standalone-component Angular app (signals, reactive forms, Angular Material, `@microsoft/signalr`) for the ChatApp backend.

## Run (Windows, PowerShell)
```powershell
# 1. start the API first (see the backend README):  https://localhost:7080
npm install
npm start            # = ng serve, proxies /api and /hubs to https://localhost:7080
```
Open **http://localhost:4200**, register two users (second one in an incognito window) and chat.

Needs Node ≥ 20.19 / 22.12 (`node -v`).

### Why a dev proxy?
`proxy.conf.json` forwards `/api/*` and `/hubs/*` (WebSocket included) to the API, so the browser sees **one origin**.
That makes the HttpOnly `token` cookie and the `XSRF-TOKEN` cookie first-party; no CORS or SameSite trouble.
Chrome/Edge/Firefox accept the backend's `Secure` cookies on `http://localhost`; **Safari does not** — in Safari set
`"Auth": { "Cookie": { "SecurePolicy": "SameAsRequest" } }` for the API, or use `ng serve --ssl`.

### Production / other origins
`src/environments/environment.ts` → `apiBase` (empty = same origin). Prefer serving the SPA and API from the same site
(reverse proxy `/api` and `/hubs`). For a different origin set `apiBase: 'https://api.example.com'`, add the SPA origin to the
API's `Cors:AllowedOrigins` and use `SameSite=None; Secure` cookies (`Auth:Cookie:SameSite`).

## Scripts
`npm start` dev server · `npm run build` production build (`dist/`) · `npm test` unit tests (Vitest + jsdom).

## Structure
```
src/app/
  core/       models, services (Auth, User, Conversation, Message, FileUpload, Notification, ChatSignalR, ChatStore),
              guards (auth/guest), interceptors (credentials+CSRF, error/401)
  shared/     avatar, confirm dialog, emoji picker, pipes
  features/   auth (login/register) · chat (shell, sidebar, window, list, bubble, composer, details, info) ·
              users (user picker, new-chat) · groups (create, add members) · profile (settings, user profile)
```
* **No HTTP or SignalR inside components** — they read signals from `ChatStore` and call its methods.
* **ChatStore** is the single source of truth: conversations, per-conversation message buckets, typing, presence, optimistic sends
  (`clientMessageId` de-duplication), delivery/read acknowledgements, and a full re-sync after every reconnect.
* **ChatSignalRService** owns the one connection (cookie auth, infinite back-off reconnect, each event registered once, groups re-joined).
* **Security:** the JWT lives only in an HttpOnly cookie; `credentials.interceptor` sends cookies and echoes `XSRF-TOKEN` in `X-XSRF-TOKEN`
  on POST/PUT/DELETE; a 401 anywhere signs the user out; route guards protect `/chat`.

## Features wired to the API
Register/login/logout/session restore · profile (name, bio, photo) and change password · user search/directory · private chats ·
groups (create, picture, rename, add/remove members, promote/demote admins, leave, mute) · send/receive in real time ·
reply · edit · delete for me / for everyone · reactions · message info (read receipts) · typing indicators · online/last seen ·
sent/delivered/read ticks · unread counts (also in the tab title) · infinite scroll upwards (cursor pagination) ·
file/image/video/audio/document upload with progress, previews and downloads · emoji picker · drafts per conversation ·
responsive layout with mobile back navigation · loading skeletons, empty and error states, confirmation dialogs.
