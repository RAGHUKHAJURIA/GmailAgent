# REST API

Base URL: `http://localhost:8000/api/v1`. OpenAPI JSON is at `/openapi.json`, Swagger UI at `/docs`. Health routes use the server root.

## Authentication and common contract

The server sets an HttpOnly session cookie after Google authorization. Send cookies with requests (`withCredentials:true`). Fetch `GET /auth/me` after connecting or reloading to obtain a CSRF token. All authenticated POST/PATCH/DELETE requests require:

```http
Origin: http://localhost:5173
X-CSRF-Token: <csrfToken from auth/me>
Content-Type: application/json
```

Successful responses:

```json
{ "success": true, "data": { "example": "result" } }
```

Errors:

```json
{
  "success": false,
  "error": { "code": "INVALID_STATE", "message": "This operation is stale or already processed" },
  "requestId": "c157030d-dc08-4918-9edc-c7da9d5a9cb8"
}
```

The HTTP `X-Request-ID` matches the error identifier. Ownership failures deliberately return 404 without revealing another user's resource. No response returns Google tokens, encrypted tokens, session hashes or encryption keys.

## Endpoints

| Method and path                               | Authentication          | Body / behavior                                                                                                                                            |
| --------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/auth/google`                            | Public                  | Generates browser-bound state, PKCE and nonce; redirects to Google                                                                                         |
| GET `/auth/google/callback`                   | State + browser binding | Google query `code` and `state`; exchanges and verifies identity; sets session and redirects to frontend. Failures redirect to `/login?error=oauth_failed` |
| GET `/auth/me`                                | Session                 | Returns `{user:{id,email,fullName,profilePicture},csrfToken}`                                                                                              |
| POST `/auth/logout`                           | Session + CSRF          | Revokes this session and clears cookie; `{loggedOut:true}`                                                                                                 |
| POST `/auth/disconnect`                       | Session + CSRF          | Blocks during active sends; invalidates pending proposals, removes credentials, revokes sessions and Google access; `{disconnected:true}`                  |
| POST `/conversations`                         | Session + CSRF          | Optional `{title}`; 201 with conversation                                                                                                                  |
| GET `/conversations`                          | Session                 | Up to 100 own conversations, latest activity first                                                                                                         |
| GET `/conversations/:conversationId`          | Session                 | Own conversation record                                                                                                                                    |
| GET `/conversations/:conversationId/messages` | Session                 | `{messages,approvals}`; latest 100 messages in chronological order, authoritative current approval rows                                                    |
| PATCH `/conversations/:conversationId`        | Session + CSRF          | `{title}` (1–100 characters); renamed conversation                                                                                                         |
| DELETE `/conversations/:conversationId`       | Session + CSRF          | `{deleted:true}`; local data only, blocked during active chat/send                                                                                         |
| POST `/chat`                                  | Session + CSRF          | Unique client request and natural-language message; see below                                                                                              |
| GET `/approvals/:approvalId`                  | Session                 | Exact preview with current status and expiry                                                                                                               |
| POST `/approvals/:approvalId/approve`         | Session + CSRF          | `{draftVersion}` only; atomically claims then invokes sender                                                                                               |
| POST `/approvals/:approvalId/reject`          | Session + CSRF          | `{draftVersion}` only; never invokes sender                                                                                                                |
| PATCH `/approvals/:approvalId`                | Session + CSRF          | `{draftVersion,recipientEmail,subject,body}`; new approval ID/version, previous pending approval SUPERSEDED                                                |
| GET `/health`                                 | Public                  | `{status:"ok"}`; no DB dependency                                                                                                                          |
| GET `/ready`                                  | Public                  | Executes a DB connectivity probe, `{status:"ready"}` or 503                                                                                                |

IDs must be UUIDs. Request schemas reject unexpected fields. The maximum JSON body is 48 KB. Auth requests are IP-limited; authenticated operations are limited to 120/minute/user and chat to 15/minute/user.

## Conversation and chat examples

```http
POST /api/v1/conversations

{"title":"Assignment extension"}
```

```json
{
  "success": true,
  "data": {
    "id": "a236f598-6bdb-4e30-a1df-a3c661c63309",
    "userId": "87b586a7-a3fa-4bed-97de-a4e1130fb438",
    "title": "Assignment extension",
    "busyUntil": null,
    "createdAt": "2026-12-14T00:00:00.000Z",
    "updatedAt": "2026-12-14T00:00:00.000Z"
  }
}
```

```http
POST /api/v1/chat

{"conversationId":"a236f598-6bdb-4e30-a1df-a3c661c63309","clientMessageId":"f3d33b5d-d817-4140-86f5-a138b926ba36","message":"Email professor@example.com asking for two extra days for my assignment."}
```

Message length: 1–8,000 characters. An optional `timezone` field accepts a valid IANA timezone; the frontend sends the browser timezone. Otherwise `DEFAULT_TIMEZONE` applies. Reusing `clientMessageId` within the conversation returns 409 `DUPLICATE_MESSAGE`; it does not rerun the model. On a network timeout, refresh history before submitting a new request. The user message may already have been persisted.

```json
{
  "success": true,
  "data": {
    "conversationId": "a236f598-6bdb-4e30-a1df-a3c661c63309",
    "responseType": "approval_required",
    "message": "Please review the email.",
    "emailPreview": {
      "approvalId": "90e20a26-7f67-456d-b15f-640923ea32fd",
      "conversationId": "a236f598-6bdb-4e30-a1df-a3c661c63309",
      "draftVersion": 1,
      "from": "student@example.com",
      "to": "professor@example.com",
      "subject": "Assignment Extension Request",
      "body": "Dear Professor,\n\nCould I have two additional days to submit my assignment?\n\nThank you for considering my request.",
      "status": "PENDING",
      "expiresAt": "2026-12-14T00:30:00.000Z",
      "gmailMessageId": null,
      "errorCode": null
    }
  }
}
```

Other chat response types are `text`, `clarification_required`, and `email_results`, with `message` and `results`. Reading results contain only available `id`, `threadId`, `sender`, `subject`, `date`, `snippet` and bounded `content`. The model's overall summary is in `message`. No Gmail field is filled from model invention. `error` is represented by the common HTTP error envelope; sending is represented by the approval endpoint's confirmed `SENT` status and a persisted STATUS message. Chat itself never returns `email_sent` based on a model claim.

## Approvals

```http
POST /api/v1/approvals/90e20a26-7f67-456d-b15f-640923ea32fd/approve

{"draftVersion":1}
```

Returns the same preview shape with `status:SENT`, `FAILED` or `UNKNOWN` after the external operation finishes. HTTP 200 means the workflow status was recorded; **only `SENT` confirms Gmail accepted the email**. UNKNOWN is not success and must not be retried automatically. If the HTTP response itself is lost, GET the approval; never assume the send failed.

The endpoint does not accept `to`, `subject`, `body`, an approval decision from the model or a replacement sender. A duplicate click, stale version, rejected, expired, superseded or processed approval returns 409. Different users receive 404.

```http
PATCH /api/v1/approvals/90e20a26-7f67-456d-b15f-640923ea32fd

{"draftVersion":1,"recipientEmail":"professor@example.com","subject":"Extension request","body":"Dear Professor,\n\nMay I have two additional days for my assignment? Thank you."}
```

This returns a **new** pending approval, version 2. Refresh conversation history to update the original card to SUPERSEDED. Subject: 1–200 characters, no header controls. Body: 1–20,000 characters. Recipient: one valid ASCII mailbox, maximum 254 characters. The canonical body is plain text.

## Errors

| HTTP | Codes and meaning                                                                               |
| ---- | ----------------------------------------------------------------------------------------------- |
| 400  | `INVALID_OAUTH_STATE`, malformed JSON                                                           |
| 401  | `UNAUTHENTICATED`, `OAUTH_FAILED`, `REFRESH_TOKEN_REQUIRED`, `RECONNECT_REQUIRED`               |
| 403  | `CSRF_INVALID`, `MISSING_SCOPES`                                                                |
| 404  | `NOT_FOUND`                                                                                     |
| 409  | `INVALID_STATE`, `APPROVAL_EXPIRED`, `DUPLICATE_MESSAGE`                                        |
| 413  | Request body exceeds configured size limit                                                      |
| 422  | `VALIDATION_ERROR`, `UNTRUSTED_RECIPIENT`, `TOOL_LIMIT`                                         |
| 429  | `RATE_LIMITED`                                                                                  |
| 500  | `INTERNAL_ERROR`; safe message, no stack trace                                                  |
| 502  | `GOOGLE_UNAVAILABLE`, `REVOCATION_FAILED`, `GMAIL_READ_FAILED`, `MODEL_TIMEOUT`, `AGENT_FAILED` |
| 503  | `OAUTH_NOT_CONFIGURED`, `GEMINI_NOT_CONFIGURED`, `DATABASE_UNAVAILABLE`                          |

Gmail send transport errors are conservatively recorded as UNKNOWN, with operation `errorCode` such as `GMAIL_SEND_UNCERTAIN`, `UNRECOGNIZED_GMAIL_RESPONSE`, `SEND_OUTCOME_UNKNOWN` or `PROCESS_INTERRUPTED`. A credential failure before invoking the send tool is FAILED. Status flags are part of operation data, not exception HTTP codes.
