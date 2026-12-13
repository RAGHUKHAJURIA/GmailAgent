# Architecture and engineering guide

## One application, distinct responsibilities

This is a modular monolith. React calls Express; services orchestrate repositories and external integrations. `config/dependencies.ts` is the composition root. It constructs concrete dependencies and injects them through constructors. Test overrides replace external Google, model and sending boundaries without replacing PostgreSQL.

`app.ts` creates an Express app without listening. `server.ts` validates configuration, connects PostgreSQL, recovers stale sends, starts the port and handles shutdown.

```mermaid
flowchart TB
  Browser[React browser application] --> API[Express API]
  API --> Auth[Authentication and sessions]
  API --> Chat[Chat and conversation services]
  API --> Approval[Approval service]
  Auth --> OAuth[Google OAuth integration]
  Chat --> Agent[One LangChain agent on LangGraph]
  Agent --> LLM[Google Gemini tool-calling model]
  Agent --> Reads[Search / message / thread tools]
  Agent --> Propose[propose_email: collect arguments only]
  Propose --> Chat
  Chat --> Approval
  Approval --> Gmail[GmailService]
  Gmail --> Sender[Official GmailSendMessage]
  Reads --> Google[Gmail API]
  Sender --> Google
  Auth --> Repos[Repositories]
  Chat --> Repos
  Approval --> Repos
  Repos --> Prisma[Prisma with pg adapter]
  Prisma --> PG[(PostgreSQL 17)]
```

## Layered backend

```mermaid
flowchart TD
  Routes[Routes: paths and middleware attachment] --> Middleware[Identity / CSRF / validation / limits]
  Middleware --> Controllers[Controllers: request to service to response]
  Controllers --> Services[Services: business rules and transaction boundaries]
  Services --> Repositories[Repositories: ownership-filtered queries and atomic updates]
  Repositories --> Prisma[Prisma Client / transaction client]
  Prisma --> Database[(PostgreSQL)]
  Services --> Integrations[Google / Gmail / Gemini / LangChain]
```

- Routes contain no business logic. Controllers use validated bodies and authenticated identity.
- Services never query Prisma directly. `TransactionRepository.run` gives repositories a transaction client.
- Repositories contain database-specific logic, including parameterized raw SQL for row locks; this still goes through Prisma.
- Integration modules own provider clients, tool instances, transport limits and normalization.
- Shared middleware standardizes errors and adds request IDs. Logs contain safe event codes, never payloads, cookies, tokens or raw provider exceptions.

## Database

All entity IDs are UUIDs. Times use PostgreSQL `timestamptz` and represent UTC instants. The generated Prisma client is ESM TypeScript; the build emits JavaScript. Prisma 7 uses `prisma.config.ts` for the migration URL and `PrismaPg` for runtime connectivity.

| Model         | Purpose and constraints                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| User          | Stable unique Google `sub`; verified email, optional name/picture                                           |
| OAuthToken    | One connection per user; unique connection UUID, encrypted access/refresh tokens, expiry and granted scopes |
| OAuthState    | Hashed state and browser binding, encrypted PKCE verifier, nonce, expiry and single-use consumption         |
| Session       | Unique SHA-256 token hash, user, expiry and revocation timestamp                                            |
| Conversation  | User ownership, title, timestamps and short operation lease (`busyUntil`)                                   |
| Message       | Role/type, bounded content, optional metadata; unique conversation/clientMessageId                          |
| EmailApproval | Immutable draft content, sender snapshot, version, state, expiry, result/error timestamps and Gmail ID      |

The composite approval-to-conversation foreign key includes `userId`, preventing cross-user conversation references. A partial unique index allows at most one `PENDING` draft per conversation. Version numbers are unique within a conversation. Deleting a conversation cascades only local messages and approvals. Approval user references restrict accidental user deletion. Sender connection IDs are historical snapshots rather than cascading OAuth foreign keys, so audit records survive disconnect.

```mermaid
erDiagram
  User ||--o| OAuthToken : connects
  User ||--o{ Session : authenticates
  User ||--o{ Conversation : owns
  User ||--o{ EmailApproval : authorizes
  Conversation ||--o{ Message : contains
  Conversation ||--o{ EmailApproval : proposes
  User {
    uuid id PK
    string googleSub UK
    string email
  }
  OAuthToken {
    uuid id PK
    uuid userId FK
    uuid connectionId UK
    string encryptedRefreshToken
    datetime tokenExpiresAt
  }
  OAuthState {
    uuid id PK
    string stateHash UK
    string browserBindingHash
    string encryptedPkceVerifier
    string nonce
    datetime expiresAt
    datetime consumedAt
  }
  Session {
    uuid id PK
    uuid userId FK
    string tokenHash UK
    datetime expiresAt
  }
  Conversation {
    uuid id PK
    uuid userId FK
    string title
    datetime busyUntil
  }
  Message {
    uuid id PK
    uuid conversationId FK
    uuid clientMessageId
    string role
    string messageType
    string content
  }
  EmailApproval {
    uuid id PK
    uuid userId FK
    uuid conversationId FK
    uuid senderAccountId
    string recipientEmail
    string subject
    string body
    int draftVersion
    string status
    datetime expiresAt
    string gmailMessageId
  }
```

## Google OAuth and sessions

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as AuthService
  participant P as PostgreSQL
  participant G as Google
  B->>A: GET auth/google
  A->>P: Hash state/binding; encrypt PKCE verifier; save nonce and 10 minute expiry
  A-->>B: HttpOnly binding cookie and redirect
  B->>G: Consent, state, PKCE S256 challenge, nonce
  G-->>B: Authorization code and state
  B->>A: OAuth callback and browser cookie
  A->>P: Atomically consume valid bound state
  A->>G: Exchange code with verifier
  G-->>A: ID token, access token, optional refresh token
  A->>G: Verify ID token and granted token scopes
  A->>P: Upsert Google subject, encrypt tokens, invalidate old pending drafts
  A->>P: Store hash of fresh opaque session token
  A-->>B: HttpOnly session cookie and frontend redirect
```

The official OAuth client verifies signature, issuer, audience and expiry. Application checks enforce nonce, verified email and Gmail scopes. Only the five requested scopes are requested. Consent is prompted on each explicit connection to reliably obtain offline access; an existing encrypted refresh token is preserved if Google omits a new one.

AES-256-GCM envelopes are `v1.iv.tag.ciphertext`, with a fresh 12-byte IV per encryption. The 32-byte key stays in backend configuration. Never rotate it by replacement alone: decrypt/re-encrypt stored credentials first or require reconnection. Session tokens are random 32-byte values; only their SHA-256 hashes are stored. CSRF tokens are session-bound HMACs using the separate application secret.

Cookies are HttpOnly, SameSite=Lax, host-only, and Secure in production. Every state-changing authenticated request needs the configured Origin and the CSRF header returned by `auth/me`. No OAuth or application session token is available to frontend JavaScript. Only the theme preference uses localStorage.

Expired access tokens refresh before tool construction. Refreshes are coalesced per user within the process; persisted refresh updates match the connection UUID to avoid overwriting a reconnect. Revoked refresh tokens invalidate the connection and pending drafts. Disconnect blocks while sending, invalidates sessions/drafts locally and calls Google's revoke endpoint. If remote revocation fails after local removal, the response instructs the user to remove access from their Google Account; the app cannot retry a token it deliberately removed.

## Agent tool calling and reading

```mermaid
sequenceDiagram
  participant U as User
  participant C as ChatService
  participant P as PostgreSQL
  participant A as createAgent
  participant M as Google Gemini
  participant G as Gmail tools
  U->>C: Natural language query
  C->>P: Check ownership, acquire lease, save unique user message
  C->>P: Load latest 30 messages and pending draft
  C->>A: History and authenticated connection context
  A->>M: Tools, system rules and current timezone
  M-->>A: Gmail search arguments
  A->>G: Official GmailSearch with fresh user token
  G-->>A: Bounded untrusted message data
  A->>M: Tool results; optional message/thread lookup
  M-->>A: Structured text and response type
  A-->>C: Text plus collected real Gmail results
  C->>P: Save assistant response and bounded result metadata
  C-->>U: Summary and result cards
```

There is one `createAgent`, with exactly four application tools: `search_gmail`, `gmail_get_message`, `gmail_get_thread`, and `propose_email`. Native provider structured output validates the final response without adding an approval or send tool. The model chooses reading queries. `propose_email` validates a Zod schema and collects arguments in memory; ChatService verifies recipient provenance again before ApprovalService persists them.

Recipient addresses must occur in user messages within the loaded context or in an existing manually reviewed draft. Assistant responses and retrieved emails do not establish recipient provenance. This is defense in depth, not a general solution to all prompt injection. A malicious message may still distort a summary or proposed text; the user must review the exact preview. No model output can bypass the separate approval endpoint.

Limits: 30 history messages, 8 reading tool calls, recursion limit 12, 60-second agent deadline, 45-second model request timeout, 2,500 output tokens, five default results, configurable maximum up to 20, 6,000 characters per retrieved body and 24,000 total body characters per run. Provider HTTP responses have a 2 MB cap. The model has no process environment, session tokens or OAuth credentials. Third-party tracing is disabled.

## Exact approval and sending

```mermaid
sequenceDiagram
  participant U as User
  participant C as ChatService
  participant A as ApprovalService
  participant P as PostgreSQL
  participant G as GmailService
  participant T as GmailSendMessage
  C->>A: Validated propose_email arguments
  A->>P: Store PENDING draft and EMAIL_PREVIEW message
  P-->>U: Exact persisted preview
  U->>A: POST approve with ID and expected version
  A->>P: Lock user and conversation; verify sender, ownership, version, expiry, scope
  A->>P: Conditional PENDING to SENDING update
  P-->>A: Commit claim
  A->>G: Exact stored plain-text content
  G->>T: Invoke official tool once, retries disabled
  T-->>G: Confirmed Gmail ID or uncertain failure
  G-->>A: SENT, FAILED or UNKNOWN
  A->>P: Persist result and status message atomically
  A-->>U: Final persisted status
```

All workflow mutations lock user then conversation. The atomic claim also predicates on approval ID, user, version, `PENDING`, unexpired timestamp and sender connection ID. No network call runs inside a claim transaction. A conversation lease prevents chat generation from racing an approval; manual edits use the same row locks and expected-version checks. An edit that wins the lock supersedes the original; an approval that wins prevents editing once sending starts.

The approval endpoint's strict schema rejects replacement content. Sending loads the stored row. `GmailService` obtains that user's valid token and invokes the official `GmailSendMessage` with `{to:[recipientEmail], subject, message:body}`. No CC/BCC or HTML is accepted as canonical draft content. Subject control characters and invalid recipient fields are rejected.

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> SENDING: Atomic explicit approval
  PENDING --> REJECTED: User rejection
  PENDING --> SUPERSEDED: Revision or disconnect
  PENDING --> EXPIRED: Deadline passed
  SENDING --> SENT: Gmail confirms message ID
  SENDING --> FAILED: Credentials fail before send invocation
  SENDING --> UNKNOWN: Timeout, uncertain failure or crash
  SENT --> [*]
  FAILED --> [*]
  UNKNOWN --> [*]
  REJECTED --> [*]
  SUPERSEDED --> [*]
  EXPIRED --> [*]
```

Each revision creates a separate row; an old approval never becomes pending again. The official send tool wraps provider errors in strings, so this application conservatively classifies all post-invocation exceptions as UNKNOWN rather than guessing whether Gmail accepted a request. Confirmed credential failures before invocation become FAILED.

There is no distributed transaction with Gmail. A process can crash after Gmail accepts the send but before PostgreSQL records SENT. On startup and every minute, SENDING rows older than five minutes become UNKNOWN. `npm run recover` performs the same recovery manually. It never sends. Users must inspect Gmail Sent before creating a new proposal. Do not change UNKNOWN back to PENDING.

## Compatibility findings

Inspected installed package exports, constructors, Zod schemas and JavaScript implementations for all four required tools:

- `credentials: {accessToken}` is supported and each instance gets the authenticated user's token. No service account, global credentials or token switching is used.
- The send tool supports plain text directly. Its success is `Message sent. Message Id: <id>`; only a matching nonempty Gmail hex ID is accepted as confirmation.
- Search returns prefixed JSON and header objects (`sender.value`, `subject.value`), not just strings. Message/thread results also have a textual prefix. Normalization parses the JSON after the first newline.
- Search does not expose received dates. `GmailGetMessage` can provide dates but its `messageId` field is an RFC Message-ID; the wrapper keeps the actual Gmail ID from the requested argument instead.
- Upstream readers are strict about missing headers/body and incompletely parse nested MIME and HTML-only messages. Those cases return a readable error, not fabricated content. A UTF-8 decoder override fixes the upstream binary-string decoding issue.
- Per-instance `getGmailClient` wrapping sets timeout, abort signal, size cap and `retry:false`/zero retries. It does not reimplement Gmail operations.
- Community 1.1.29 is deprecated upstream. It is retained because using its existing Gmail tools is an explicit project requirement. Future migration requires revisiting that requirement, not silently substituting a different integration.
- Community declares conflicting unrelated provider peers. `backend/.npmrc` uses legacy peer resolution; all actually used LangChain packages are explicitly pinned and compile/runtime tested together. No unrelated provider integrations are installed.
- Prisma's development dependency `effect` is overridden to patched 3.22.6. Stable Prisma 7.10.1 is used rather than the registry's Prisma 8 release candidate.

## Retention and deployment

Delete individual local chats from the sidebar. Disconnect removes OAuth credentials and invalidates sessions while preserving local history for the user. Operators can preview and apply age-based deletion using `npm run retention -- --days=90` and `npm run retention -- --days=90 --apply`; the latter also cleans expired/revoked sessions and expired OAuth state. Active sends are excluded. No automatic purge is enabled by default; disclose and choose a retention period before public deployment. Account metadata removal and backup expiration require an operator data-deletion procedure.

Use HTTPS, same-site frontend/backend origins, least-privilege runtime DB credentials distinct from migration credentials, encrypted disks/backups, monitored operational events and a documented privacy/deletion process. Restrict PostgreSQL networking. This implementation uses one backend process: in-memory rate limits do not aggregate across replicas.

## Primary references

- [LangChain createAgent](https://reference.langchain.com/javascript/langchain/index/createAgent)
- [Prisma 7 migration and driver adapter setup](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7)
- [Google web-server OAuth flow](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
- [Google Workspace user data policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy)
