# Complete local setup

## 1. Prerequisites

Install a supported Node.js LTS release (this application was tested with Node **22.18.0**, npm **10.9.3**), Git and Docker Desktop with Linux containers. Start Docker Desktop. Only PostgreSQL runs in Docker; backend and frontend run locally. Existing Python environments are not needed and must remain untouched.

```powershell
node --version
npm --version
git --version
docker info
```

Work in `C:\work\Gmail_Agent` (or your clone directory). Run the commands below from the project root unless stated otherwise.

## 2. Environment files and secrets

```powershell
node scripts/setup-local.mjs
```

This creates `.env`, `backend/.env` and `frontend/.env` only if missing, generates a random local database password, application secret and base64 32-byte encryption key, and keeps existing files. It never creates Google or Gemini credentials. All actual `.env` files are Git-ignored.

Alternatively copy the three `.env.example` files to `.env`, then generate your own secrets:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Use the first value for `APP_SECRET_KEY`, the second for `TOKEN_ENCRYPTION_KEY`. Never paste them into source control or frontend configuration. Database password changes must match `DATABASE_URL`. If using punctuation in credentials, URL-encode it in the connection URL.

**Local port adjustment:** this implementation machine already uses 5432. The generated local `.env` now has `POSTGRES_PORT=5434` and `backend/.env` uses `localhost:5434`. Keep those aligned. A fresh clone defaults to 5432; if busy, change both before starting Docker. Do not stop unrelated databases.

## 3. Configure Google Cloud

1. Create/select a project in [Google Cloud Console](https://console.cloud.google.com/).
2. Enable **Gmail API** under APIs & Services → Library.
3. Configure Google Auth Platform/OAuth consent: app name, support email, audience and developer contact. For personal development select External and keep it in Testing.
4. Add your Gmail account as a test user. Add other permitted test accounts explicitly.
5. Configure only these scopes:
   - `openid`
   - `https://www.googleapis.com/auth/userinfo.email`
   - `https://www.googleapis.com/auth/userinfo.profile`
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/gmail.send`
6. Create an OAuth client of type **Web application**.
7. Add authorized redirect URI **exactly** `http://localhost:8000/api/v1/auth/google/callback`. Do not use the frontend URL as the callback.
8. If the console requests an authorized JavaScript origin, add `http://localhost:5173`; the actual exchange is server-side.
9. Put client ID and client secret into `backend/.env`. Keep `GOOGLE_REDIRECT_URI` identical to the registered callback.

The backend requests offline access and consent. Grant both Gmail permissions. Test-mode authorizations may expire and require reconnecting; see [Google's web-server OAuth documentation](https://developers.google.com/identity/protocols/oauth2/web-server). A Workspace administrator may restrict app access.

## 4. Configure Gemini

Open [Google AI Studio API keys](https://aistudio.google.com/app/apikey), select your Google project or create one, then create/copy a Gemini API key. Add it only to `backend/.env` as `GEMINI_API_KEY=...`. Keep `LLM_PROVIDER=google` and use `GEMINI_MODEL=gemini-4-hydrogen` if that model is available to your API project; otherwise choose a currently available tool-calling model in AI Studio. This app uses LangChain's current `@langchain/google` integration with Google's Interactions API. Do not put the key in `frontend/.env` or paste it into chat/source control. The Gemini API key is separate from the Google OAuth `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: OAuth connects Gmail; Gemini powers the AI model.

## 5. Install and initialize PostgreSQL

### Run the whole app in Docker

After creating the environment files and entering Google OAuth credentials and the Gemini API key in `backend/.env`, stop any host-run development servers using ports 8000 or 5173. From the project root:

```powershell
docker compose up --build
```

Compose builds the backend and frontend images, waits for PostgreSQL, applies committed Prisma migrations, and then starts the API and Nginx-hosted React build. Open http://localhost:5173. Swagger is at http://localhost:8000/docs. Google OAuth's authorized redirect URI remains `http://localhost:8000/api/v1/auth/google/callback`.

Use `Ctrl+C` to stop the foreground stack. `docker compose down` removes containers but keeps the named PostgreSQL volume. Do not use `docker compose down -v` unless you intend to delete the local database. To rebuild after code or frontend build-configuration changes, repeat `docker compose up --build`.

To follow the host-based development workflow below, leave the source folders local and start only PostgreSQL in Docker.

```powershell
docker compose up -d postgres
docker compose ps
npm ci
npm ci --prefix backend
npm ci --prefix frontend
npm run db:generate --prefix backend
npm run db:migrate:deploy --prefix backend
```

The app database uses a persistent named volume. `docker compose down` keeps data; do not use `down -v` unless you intentionally want to destroy local database contents. PostgreSQL is bound to localhost. The Prisma client must be generated before type checking/building a fresh clone.

Use `npm run db:migrate --prefix backend -- --name descriptive_change` only when changing the schema during development. It may need shadow-database permissions. Use `db:migrate:deploy` to apply committed migrations. Use `db:studio` locally for inspection; keep it private.

## 6. Start backend and frontend

Terminal 1:

```powershell
npm run dev --prefix backend
```

Terminal 2:

```powershell
npm run dev --prefix frontend
```

Open http://localhost:5173. API health: http://localhost:8000/health. Database readiness: http://localhost:8000/ready. API docs: http://localhost:8000/docs.

The app starts without external credentials so health/docs can be inspected; connection and AI operations give actionable configuration errors until keys are filled in.

Production compilation and local production smoke run:

```powershell
npm run build --prefix backend
npm run build --prefix frontend
npm start --prefix backend
# In another terminal (preview is a local build check, not a production host):
npm run preview --prefix frontend -- --port 5173
```

Do not run dev and production backend on the same port simultaneously.

## 7. Connect and test safely

1. Click **Connect with Google**, choose a test Gmail account and grant permissions.
2. Confirm the sidebar shows that account. Refresh and verify the session restores.
3. Ask “Show my latest five unread emails.” Verify results against Gmail manually.
4. Ask for an email **to your own address**. Review From, To, subject, complete body and expiry.
5. First test Reject: verify no message appears in Sent.
6. Compose again, edit and confirm the old preview is SUPERSEDED.
7. Only when you intend to send a real test email, click **Approve and Send**. Verify backend SENT status and Gmail Sent. Opening a preview or typing “send it” does not send.
8. If status is UNKNOWN, inspect Sent first; never repeatedly submit in the hope of resolving uncertainty.
9. Test logout and reconnect. Disconnect revokes Gmail access and disables pending approvals.

Automated tests never perform these real external actions.

## 8. Isolated tests

```powershell
docker compose --profile test up -d postgres-test
$env:DATABASE_URL='postgresql://gmail_test:local_test_only@localhost:5433/gmail_agent_test'
npm run db:migrate:deploy --prefix backend
Remove-Item Env:DATABASE_URL
npm run lint --prefix backend
npm run typecheck --prefix backend
npm test --prefix backend
npm run build --prefix backend
npm run lint --prefix frontend
npm run typecheck --prefix frontend
npm test --prefix frontend
npm run build --prefix frontend
```

The test container has its own credentials, port 5433 and ephemeral tmpfs storage. Integration tests hardcode this isolated localhost database and do not read the application `DATABASE_URL`. They delete test records before each case. If the test container is recreated, deploy its migrations again. Missing DB connectivity fails tests rather than silently skipping them.

To run only unit tests: `npm test --prefix backend -- tests/unit`. To stop the test database: `docker compose --profile test stop postgres-test`.

## 9. Recovery and retention

```powershell
npm run recover --prefix backend
npm run retention --prefix backend -- --days=90
# Review dry-run count, then explicitly apply:
npm run retention --prefix backend -- --days=90 --apply
```

Recovery changes SENDING operations older than five minutes to UNKNOWN; it never resends. Retention deletes local conversations older than the requested inactivity period, excluding active operations, and cleans expired auth records when applied. It never deletes Gmail messages. Choose and disclose retention rules before hosting for others. Backups also need expiry/deletion policies. Individual users can delete their conversations in the sidebar.

## Environment reference

| File / variable              | Meaning                                                                  |
| ---------------------------- | ------------------------------------------------------------------------ |
| Root `POSTGRES_DB`           | Application DB name, default `gmail_agent`                               |
| Root `POSTGRES_USER`         | Local database role, default `gmail_user`                                |
| Root `POSTGRES_PASSWORD`     | Required private database password; never use CHANGE_ME publicly         |
| Root `POSTGRES_PORT`         | Local host port, default 5432, current machine 5434                      |
| Backend `NODE_ENV`           | development, test or production                                          |
| `PORT`                       | Express port, default 8000                                               |
| `APP_NAME`                   | Display/config application name                                          |
| `BACKEND_URL`                | Public backend URL; HTTPS required in production                         |
| `FRONTEND_URL`               | Exact allowed CORS/CSRF origin and OAuth-return destination              |
| `DATABASE_URL`               | PostgreSQL connection URL, matching root DB credentials and port         |
| `GOOGLE_CLIENT_ID`           | Google Web Application OAuth client ID                                   |
| `GOOGLE_CLIENT_SECRET`       | Backend-only OAuth client secret                                         |
| `GOOGLE_REDIRECT_URI`        | Exact registered server callback URL                                     |
| `LLM_PROVIDER`               | Model provider; `google` by default, optional `openai`                    |
| `GEMINI_API_KEY`             | Backend-only Gemini API key                                               |
| `GEMINI_MODEL`               | Gemini model ID; default `gemini-4-hydrogen`                              |
| `OPENAI_API_KEY`              | Optional backend-only key when `LLM_PROVIDER=openai`                       |
| `OPENAI_MODEL`                | Optional OpenAI model ID; default `gpt-4.1-mini`                           |
| `APP_SECRET_KEY`             | At least 32 characters; signs session-bound CSRF tokens                  |
| `TOKEN_ENCRYPTION_KEY`       | Base64 encoding of exactly 32 random bytes; AES-256-GCM                  |
| `SESSION_COOKIE_NAME`        | Cookie name, default gmail_agent_session                                 |
| `SESSION_COOKIE_SECURE`      | false only for local HTTP; must be true in production                    |
| `SESSION_EXPIRE_HOURS`       | Session TTL, default 24, maximum 720                                     |
| `APPROVAL_EXPIRY_MINUTES`    | Pending preview TTL, default 30, maximum 1440                            |
| `MAX_EMAIL_RESULTS`          | Maximum returned emails, default 10, range 1–20; search defaults to five |
| `DEFAULT_TIMEZONE`           | IANA timezone used for relative dates, default Asia/Kolkata              |
| `LOG_LEVEL`                  | debug/info/warn/error/silent, default info                               |
| `LANGSMITH_TRACING`          | Must remain false; private email tracing is disabled                     |
| Frontend `VITE_API_BASE_URL` | Public API URL only, default http://localhost:8000/api/v1                |

## Public deployment obligations

This local implementation is not Google-verified or certified production-ready. `gmail.readonly` is restricted; a public app may require restricted-scope verification and, depending on data handling, a security assessment. Follow the [Gmail scope rules](https://developers.google.com/workspace/gmail/api/auth/scopes), [Google OAuth policies](https://developers.google.com/identity/protocols/oauth2/web-server), and [Workspace API user data policy including Limited Use](https://developers.google.com/workspace/workspace-api-user-data-developer-policy).

Before deployment, establish an accurate privacy policy, explicit user consent, restricted-access support processes, deletion requests, backup retention, incident response, and the required Google reviews. Disclose that user chat, pending draft details and bounded relevant Gmail content are sent to Google Gemini for inference. Review Google AI Studio/Gemini API data-use and retention terms for your account and tier; do not use Gmail data for unrelated model training or advertising. Do not represent compliance or verification until the required external reviews have actually completed.

Host frontend/backend on the same site over HTTPS so SameSite=Lax cookies work (for example `app.example.com` and `api.example.com`). Set exact origins and secure cookies, register the production callback, use a secret manager and restrict DB access. Serve `frontend/dist` using a production static host with SPA fallback and security headers. Run the backend under a process manager, monitor safe error codes, and use separate least-privilege runtime/migration DB users. Do not expose Prisma Studio or the development Vite server publicly.
