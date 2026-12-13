# Gmail AI Agent

A modular monolith that reads Gmail and composes plain-text email proposals. Sending requires a separate authenticated **Approve and Send** action on the exact database-backed preview. The LLM has no send tool.

Built for learning and local development with production-oriented safeguards. Live Google/Gemini verification and deployment security reviews are still required. No real emails were sent during implementation or tests.

## Start here

See [SETUP.md](SETUP.md) for Google Cloud, API keys, environment variables and complete startup instructions. See [VERIFICATION.md](VERIFICATION.md) for actual verification results and limitations.

```powershell
node scripts/setup-local.mjs
# Add Google OAuth credentials and GEMINI_API_KEY to backend/.env first.
docker compose up --build
```

Open http://localhost:5173. This starts PostgreSQL, applies migrations, then starts the API and built React frontend in Docker. Press `Ctrl+C` to stop the stack. Keep the named PostgreSQL volume by using `docker compose down` (do not add `-v` unless you mean to erase the database). Stop any host-run backend/frontend using ports 8000/5173 first. Google OAuth still uses the exact callback `http://localhost:8000/api/v1/auth/google/callback`.

To run the backend and frontend directly on your machine instead:

```powershell
node scripts/setup-local.mjs
docker compose up -d postgres
npm ci --prefix backend
npm ci --prefix frontend
npm run db:generate --prefix backend
npm run db:migrate:deploy --prefix backend
npm run dev --prefix backend
# In another terminal:
npm run dev --prefix frontend
```

Frontend: http://localhost:5173. Backend: http://localhost:8000. Swagger: http://localhost:8000/docs.

On the implementation machine, port 5432 was occupied: the ignored local environment files use **5434** for the application database and **5433** for tests. Example files and Compose retain 5432 as the default.

## Features

- Google authorization code flow, state bound to the browser, PKCE, nonce and verified OpenID identity.
- Encrypted per-user OAuth credentials, automatic refresh, opaque hashed server sessions, logout and revocation.
- Conversational search, read and summarization with official LangChain Gmail tools.
- Single LangChain `createAgent` runtime using LangGraph and Google Gemini; bounded history, results and execution.
- Exact persisted previews, manual/natural-language revisions, rejection, expiration and atomic approval claims.
- Responsive React chat, conversation sidebar, accessible email editor, light/dark mode and status notifications.
- PostgreSQL ownership constraints, versioned drafts, duplicate message protection and interrupted-send recovery.
- Local conversation deletion and operator retention controls; neither changes Gmail.

## Stack

Node.js 22 LTS, TypeScript strict ESM, Express 5, Prisma 7 with the PostgreSQL driver adapter, PostgreSQL 17, Zod, Google OAuth libraries, LangChain 1, LangGraph 1, Gemini, React 19, Vite 8, Tailwind 4, TanStack Query, Axios, React Router, Vitest and Supertest. Exact dependency versions are pinned in the two package manifests and lockfiles.

```mermaid
flowchart LR
  UI[React] --> API[Express routes and middleware]
  API --> C[Controllers]
  C --> S[Services]
  S --> R[Repositories]
  R --> P[Prisma]
  P --> DB[(PostgreSQL 17)]
  S --> I[Integration layer]
  I --> A[LangChain createAgent]
  A --> O[Google Gemini]
  A --> Read[Gmail reading tools]
  I --> Send[GmailSendMessage after approval]
  Read --> G[Gmail API]
  Send --> G
```

## Project map

```text
Gmail_Agent/
├── backend/
│   ├── src/
│   │   ├── app.ts, server.ts, openapi.ts, recover.ts, retention.ts
│   │   ├── routes/, middleware/, controllers/
│   │   ├── services/, repositories/
│   │   ├── integrations/google/, integrations/llm/
│   │   ├── agents/tools/, schemas/, config/, errors/, utils/, types/
│   │   └── generated/prisma/       # generated, ignored
│   ├── prisma/schema.prisma
│   ├── prisma/migrations/
│   ├── prisma.config.ts
│   ├── tests/unit/, tests/integration/
│   ├── package.json, package-lock.json, .npmrc, .env.example
│   └── tsconfig.json, tsconfig.build.json, vitest.config.ts, eslint.config.js
├── frontend/
│   ├── src/components/chat/, email/, layout/
│   ├── src/pages/, hooks/, services/, context/, types/
│   ├── src/App.tsx, main.tsx, styles.css
│   ├── tests/
│   └── package.json, package-lock.json, vite.config.ts, .env.example
├── scripts/setup-local.mjs
├── docker-compose.yml, .env.example, .gitignore
└── README.md, SETUP.md, ARCHITECTURE.md, API.md, VERIFICATION.md
```

## Tests and builds

Start the isolated test database and apply migrations explicitly to it:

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

Backend integration tests use a fixed localhost test URL, ignore `DATABASE_URL`, and reset only that dedicated database. Never put real data in it. Google and Gemini are mocked; the real agent runtime is exercised with mocked model responses.

## Try these prompts

- “Write an email requesting leave tomorrow.”
- “Send an email to professor@example.com requesting two extra days for my assignment.”
- “Make the pending email shorter and more professional.”
- “Show my latest five unread emails.”
- “Find emails related to placements in the last seven days.”
- “Summarize the email from HR.”

Review the complete preview before clicking **Approve and Send**. Typing “send it” cannot invoke the sender.

## Limitations

- No live OAuth, Gemini, Gmail read or Gmail send validation without your credentials.
- The required `@langchain/community` package is deprecated upstream. Its official Gmail tools remain used, with transport and output wrappers. See the detailed compatibility notes in [ARCHITECTURE.md](ARCHITECTURE.md).
- Official readers can fail on missing headers or nested/HTML-only MIME content; search omits dates. Missing fields are not invented.
- One recipient and one pending proposal per conversation; no CC/BCC, attachments, Gmail drafts, label changes or automatic sends.
- `UNKNOWN` means inspect Gmail Sent manually. There is no exactly-once delivery guarantee across PostgreSQL and Gmail.
- Conversation history supplied to the model is bounded to the latest 30 messages; the UI loads the latest 100 messages and 100 conversations. There is no full-history pagination.
- Relative dates use the browser's validated IANA timezone, falling back to `DEFAULT_TIMEZONE` for API clients that omit it.
- Rate limiting and credential refresh coalescing are in-process. Run one backend process for this deployment profile.
- No public compliance/verification claim is made. Review [Google scope requirements](https://developers.google.com/workspace/gmail/api/auth/scopes) and the [Workspace user data policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy) before deployment.
