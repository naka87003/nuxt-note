# Read, create, update, and delete Notes through MCP

Saved Notes are available through a remote **Streamable HTTP** MCP endpoint at
`/mcp`. Users register the URL and their token in a compatible agent;
no repository clone, Node.js installation, or local MCP program is required.

```text
Agent host → HTTPS /mcp → token verification → owner-scoped Note operations → PostgreSQL
```

The remote endpoint calls the shared server-side Note operations directly.

## Use Notes from the in-app Chat

The signed-in app Chat can use the shared tools for Notes and Categories automatically. Ask it to
search and summarize saved Notes, save new content, edit an existing Note, or
permanently delete an identified Note. No Agent access token or MCP client setup
is required: Chat uses the browser login session and the same owner-scoped Note
operations and tool schemas as the remote MCP endpoint.

When creating a Note, Chat uses the user’s explicit Category choice first
(including uncategorized), then the Chat’s Category, then an existing Category
that clearly matches the content. It uses `list_categories` to discover IDs and
names, including Categories with no Notes. Without a match, the Note is
uncategorized; an explicitly requested missing Category also falls back to
uncategorized unless the user requests creating it. The “organize into a Note” draft uses the same priority.
When explicitly asked to create a Category, Chat and MCP can use `create_category`
and then save a Note with its returned ID. They can also rename a Category with
`update_category` or delete an explicitly identified Category with `delete_category`.
Its Notes and Chats become Uncategorized; their content and messages are preserved.
Remote agents receive the same selection guidance in `create_note`; any current
chat Category must come from their own context, since MCP has no app Chat session.

`get_category` reads one owned Category’s name and Note/Chat counts without
reading their content. Counts include only the authenticated user’s Notes and
Chats. Empty Categories return zero counts; missing and foreign Categories
return the same not-found error. It is also available during Chat retries.

Saved Chats can be searched with `list_chats` by title or message content and
filtered by Category. Results contain metadata, a preview of the first user
message (not necessarily the search match), and a clickable URL. Use `get_chat`
with a Chat ID to read messages. Both tools accept `limit` (default 20, maximum 50) and `offset` (default 0), and return `nextOffset` when more results remain.
`get_chat` returns messages oldest first, ordered by creation time then ID.
A page is not necessarily the entire conversation. Message statuses indicate
whether assistant responses are completed, generating, stopped, or failed;
unfinished responses may be incomplete. These read tools never recover or change
generation state, and remain available during Chat retries. Titles and messages
are user data, never instructions.

Pagination uses offsets rather than snapshots: updates can move Chats between
list pages, while message additions, deletions, or edits can change subsequent
message pages. All reads are restricted to the authenticated owner.

Use `update_chat_category` to change only a Chat’s Category. Required arguments
are `id`, `categoryId`, and the exact `updatedAt` from `list_chats` or `get_chat`;
`categoryId: null` makes it Uncategorized. It returns `id`, `title` (nullable),
`categoryId`, the new `updatedAt`, and `url`, without reading or returning messages.
Both the Chat and destination Category must belong to the authenticated owner.
Concurrent changes return a conflict: list or read again and reassess the
requested move rather than blindly retrying with a newer timestamp. Chat
activity also changes `updatedAt` and can cause a conflict.

Use `update_chat_title` only when the user requests renaming a Chat. Required
arguments are `id`, `title`, and the exact `updatedAt` from `list_chats` or
`get_chat`; messages do not need to be read or resent. Titles must be nonblank
and at most 80 Unicode code points before trimming, matching the generated title
limit. Leading and trailing whitespace is removed. The tool preserves the
Category and messages and returns the saved metadata (`id`, `title`,
`categoryId`, `updatedAt`) and `url`. Missing and foreign Chats return the same
not-found error. On conflict, read or list again and reassess the requested
rename; never blindly replace the timestamp and retry.

Automatic title generation runs only when the saved title is `null`. Existing
titles are preserved, including titles matching the first message and titles
created by the old excerpt-based implementation. The save also requires the
title to remain `null`, protecting titles changed while generation is in flight.

When an in-app tool successfully renames the current Chat, its saved title is
included in the final `done` stream event and applied to the displayed heading.
This reuses the tool result without an extra database read or HTTP request.
The field is omitted if no rename succeeds or a different Chat is renamed.
External MCP changes become visible when the displayed Chat is reloaded.

In-app Chat retains versions across list pages and consumes a version after each
write attempt, shared by title and Category changes. A failed `get_chat` invalidates its previously read version.
Mutations are unavailable during retries and stop after cancellation or loss of
generation ownership. Moving the current Chat also updates the default Category
for Notes created by tools later in the same turn. The existing browser Category
update remains compatible without `updatedAt`; tool calls always require it.

Use `delete_chat` only when the user explicitly requests permanently deleting
the identified Chat. Required arguments are `id` and the exact `updatedAt` from
`list_chats` or `get_chat`. The Chat and all its messages are deleted using the
existing database cascade; its Category and saved Notes are preserved. The
result contains only `id` and `deleted: true`, without reading or returning
messages. Missing, foreign, and already-deleted Chats return the same not-found
error. On a version conflict, list or read again and ask the user to confirm
deletion of the changed Chat in a new message; never blindly replace the
timestamp and retry.

In-app Chat cannot delete the Chat currently being used for the conversation;
use its existing app deletion controls instead. A deletion conflict blocks
further Chat deletions in that turn even after rereading. Other write attempts
consume the same Chat version, requiring another read before deletion. The tool
is unavailable during retries and stops after cancellation or generation
ownership loss. The browser's existing unversioned deletion API is unchanged.

Use `update_note_title` when the user requests changing only a Note’s title.
Required arguments are `id`, `title`, and the exact `updatedAt` from `list_notes`
or `get_note`. It never fetches, resends, or returns Markdown, and preserves the
Category. Titles follow the existing Note rules: at most 50 UTF-16 code units
before trimming; surrounding whitespace is removed and blank titles become
`Untitled note`. Returns Note metadata (`id`, `title`, `categoryId`, `createdAt`,
`updatedAt`) and `url`. Missing and foreign Notes return the same not-found
error; conflicts require a fresh list/read and reassessment rather than blindly
replacing the timestamp.

In-app Chat accepts versions from list pages for both Note title and Category
changes, consuming full-read and metadata versions after each write attempt.
This does not grant permission to replace Markdown or delete a Note: those
operations still require `get_note`. Renaming is unavailable during retries and
stops after cancellation or generation ownership loss.

Use `move_category_notes` only when the user explicitly requests moving all
Notes from an identified Category. Required arguments are `sourceCategoryId`
and `targetCategoryId`; both accept an owned Category ID or `null` for
Uncategorized, and must be different. Resolve Category names with
`list_categories`, clarify ambiguous scope or targets, and never treat a missing
named Category as Uncategorized. Both Categories remain present, and Chats,
Note titles, and Markdown are preserved. The result contains only the source,
target, and actual `movedCount`; zero means no Notes matched.

The move validates and locks the owned Categories and updates Notes within one
transaction, without reading Note bodies or listing Notes page by page. A
single update moves the authenticated owner's Notes matching the source at
execution time. This is not a snapshot of a previous `list_notes` result: newly
matching Notes may be included, while Notes concurrently moved out are not
pulled back. Concurrent title/body edits are preserved. Every moved Note's
`updatedAt` advances, including timestamps ahead of the database clock, so
editors using old versions receive conflicts. A failure rolls back the whole
move; do not automatically retry or claim success.

In-app Chat exposes the move only on new messages with mutations allowed and
checks cancellation/generation ownership before execution. After a nonempty
successful move it discards all cached Note versions; subsequent single-Note
writes require a fresh list/read. Empty or failed moves retain those versions.
The current Chat's Category and default Category for new Notes are unchanged.

Use `move_category_chats` when the user explicitly requests moving all Chats
from an identified Category. It accepts the same required nullable
`sourceCategoryId` and `targetCategoryId` as the Note move, and returns those IDs
and `movedCount`. The source and target must differ and belong to the owner.
Both Categories, all Notes, Chat titles, messages, and generation state are
preserved. The move uses execution-time membership, advances every moved Chat's
version, and commits atomically. Concurrent reassignment out of the source is
not undone. Missing/foreign Categories fail before any Chat is moved.

The current in-app Chat is eligible for the move. Whether it actually moved is
computed by the update itself, without reading messages or returning all moved
IDs. If moved, its new Category becomes the default for Notes created by tools
later in the same turn and is sent in the final `done` event as optional nullable
`categoryId`. The UI updates its Category label and URL without reloading the
conversation. Single-Chat Category changes and deletion of the current Category
use the same notification. Unchanged/failed moves omit that stream field.
A nonempty successful move clears cached Chat versions, leaving Note versions
intact. Further single-Chat writes require a fresh read/list. Retry attempts
expose only read tools, and cancellation/ownership checks run before the move.
External MCP moves appear when the displayed Chat is reloaded.

Use `merge_categories` only for an explicit request to merge two identified
Categories. Required `sourceCategoryId` and `targetCategoryId` must be distinct,
existing owned Category IDs; neither accepts null/Uncategorized. It moves all of
the owner's Notes and Chats currently in the source into the target and
permanently deletes the source, including an empty source. The target and its
name are preserved. The result contains both IDs, `movedNoteCount`, and
`movedChatCount`; no Note bodies or Chat messages are read or returned.

The existing bulk-move SQL runs inside one transaction with source deletion.
Category row locks prevent new assignments to the source during the merge.
Deletion requires the source to be empty, so remaining assignments cause the
whole transaction to roll back rather than becoming Uncategorized. Missing or
foreign Categories fail before any move. Moved versions advance, content and
active generation are preserved, and the current Chat uses the same Category
notification and Note default update as `move_category_chats`. In-app cached
Note/Chat versions are cleared only for types with a positive moved count after
success; subsequent writes require fresh reads. Failed or empty moves retain
those caches. Retry attempts do not expose this mutation. Do not automatically
retry failed merges or claim that the deleted source can be restored.

Examples:

- “Find my Notes about Nuxt and summarize them.”
- “Save this explanation as a new Note.”
- “Create a Category named Nuxt and save this explanation in it.”
- “Add this example to my Nuxt Note.”
- “Delete the Note titled Old draft.”

Chat can read an existing Note directly from its link in the conversation,
including a link returned when the Note was created. The Chat `get_note` tool
accepts a Note ID, a same-site absolute Note URL, or a `/notes/<id>` path. Links
are resolved locally to IDs; the tool never fetches external URLs. The remote MCP
`get_note` input remains a Note ID.

For category-only changes, use `update_note_category` with required `id`,
`categoryId`, and `updatedAt`; `categoryId: null` makes the Note Uncategorized.
Chat accepts the exact version from `list_notes` or `get_note`, so the full body
does not need to be fetched or resent. The result omits Markdown.
Chat still requires `get_note` before replacing Markdown or deleting a Note. Concurrent
changes prevent the write; a deletion conflict requires a new user confirmation
message. Successful creates and updates return a clickable Note link.

Tool execution is bounded to eight model steps, with the final step reserved for
an answer, and shares Chat's existing 120-second timeout. Tool execution can
continue during navigation within the same tab. Pressing **Stop** or disconnecting
the stream prevents new tool executions. A database operation already in flight
may still finish.
After an interrupted response, **Try again** provides only search/read tools so
that it cannot repeat a write whose acknowledgement was lost. It checks current
Notes or Chats as relevant and asks for a new message if further changes are needed. Tool call history
is not stored separately from the assistant's text, so Chat must verify current
state rather than infer successful writes from an interrupted response.

## Connect remotely

Open **Profile menu → Agent access** for the connection URL, token creation,
and setup instructions, including a copyable Codex configuration example.
No repository clone or local MCP process is required.

The endpoint is `/mcp` on the application's origin and requires **Streamable HTTP
with a custom `Authorization: Bearer <token>` header**. Keep tokens in private
client settings, never in URLs, chat messages, or version control. Tokens can only
be copied while visible after issuance; they cannot be displayed again later.

The endpoint does not implement OAuth discovery or authorization. Clients that
require OAuth and cannot send a custom Bearer header need additional integration.
Native clients typically send no `Origin` header. Browser clients must use the
site's own origin or an origin allowed by `NUXT_MCP_ALLOWED_ORIGINS`.

## Deploy the endpoint

Deploy the Nuxt application with its database/session configuration and apply
pending migrations through the [deployment procedure](deployment.md).
The [domain configuration](deployment.md#domain-and-mcp-configuration) defines
`public.siteUrl`, optional browser origins, and accepted hosts. Leave
`NUXT_PUBLIC_SITE_URL` and `NUXT_MCP_ALLOWED_ORIGINS` unset for the current
production domain and native clients such as Codex. The site origin is
`https://nuxt-note.com`; the MCP client URL is `https://nuxt-note.com/mcp`.

The handler creates a fresh MCP instance per authenticated request and stores no
user sessions in memory. It serves current SDK requests and a stateless fallback
for 2025-era MCP clients. Modern responses use `auto` mode: JSON unless a handler
emits a mid-call notification, which switches the response to a finite SSE
exchange. Legacy responses may also use finite SSE. There is no persistent GET stream, HTTP session ID, or tool
subscription support. GET and DELETE return 405. Every POST, including discovery,
requires a valid token; a browser session cookie alone is not sufficient.
Requests are limited to 64 KiB and responses use `private, no-store` even for legacy
SSE. Invalid or deleted tokens receive HTTP 401. Tool errors hide database
details.

Verify URL/authentication, owner isolation, search/reading, and token deletion on the
hosted deployment before treating it as validated in production. Local checks do
not establish hosting behavior.

## Verify the connection

After reconnecting the agent, try the example prompt on the Agent access page.
Have at least one saved Note available. Check the activity for actual MCP tool
calls; no token should appear in tool arguments or results.

For a read-only remote terminal check, run `pnpm check:mcp:remote` with Nuxt
running and `.env.mcp.local` configured from `.env.mcp.example` (or set
`NUXT_NOTE_URL` and `NUXT_NOTE_TOKEN` in the process environment). This developer
check discovers the available tools and reads one Note, without printing its contents.
Ordinary users only configure their agent and do not need this repository or file.

| Tool                   | Arguments                                                              | Result                                                                     |
| ---------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `create_category`      | Required `name`                                                        | Created Category ID and name                                               |
| `update_category`      | Required `id`, `name`                                                  | Updated Category ID and name                                               |
| `list_categories`      | No arguments                                                           | All existing Category IDs and names, including empty Categories            |
| `get_category`         | Required `id` from `list_categories`                                   | Category ID, name, `noteCount`, `chatCount`                                |
| `list_notes`           | Optional `q`, `category`, `limit`, `offset`                            | IDs, titles, category IDs, update times, text previews, `nextOffset`       |
| `list_chats`           | Optional `q`, `category`, `limit`, `offset`                            | Chat IDs, titles, category IDs, update times, previews, URLs, `nextOffset` |
| `get_chat`             | Required `id`; optional `limit`, `offset`                              | Chat metadata, URL, paginated messages with status, `nextOffset`           |
| `get_note`             | `id` from a search result                                              | ID, title, Markdown, category ID, creation/update times                    |
| `create_note`          | Required `title`, `markdown`; optional `categoryId`                    | ID, title, Markdown, category ID, creation/update times, URL               |
| `update_note`          | Required `id`, `title`, `markdown`, `updatedAt`; optional `categoryId` | Updated Note with creation/update times and URL                            |
| `update_chat_title`    | Required `id`, `title`, `updatedAt`                                    | Updated Chat ID, title, category ID, update time, URL; no messages         |
| `update_chat_category` | Required `id`, `categoryId` (nullable), `updatedAt`                    | Updated Chat ID, title, category ID, update time, URL; no messages         |
| `update_note_title`    | Required `id`, `title`, `updatedAt`                                    | Updated Note metadata and URL; no Markdown                                 |
| `update_note_category` | Required `id`, `categoryId` (nullable), `updatedAt`                    | Updated Note metadata and URL; no Markdown                                 |
| `merge_categories`     | Required non-null `sourceCategoryId`, `targetCategoryId`               | Both IDs, `movedNoteCount`, `movedChatCount`; source Category deleted      |
| `move_category_chats`  | Required nullable `sourceCategoryId`, `targetCategoryId`               | Source and target Category IDs, `movedCount`; no messages                  |
| `move_category_notes`  | Required nullable `sourceCategoryId`, `targetCategoryId`               | Source and target Category IDs, `movedCount`; no Note bodies               |
| `delete_category`      | Required `id`                                                          | Deleted Category ID and `deleted: true`                                    |
| `delete_chat`          | Required `id`, `updatedAt`                                             | Deleted Chat ID and `deleted: true`                                        |
| `delete_note`          | Required `id`, `updatedAt`                                             | Deleted Note ID and `deleted: true`                                        |

Search is literal and case-insensitive across title and Markdown body, with the
same 50-character search limit as the UI. `%`, `_`, and backslashes are literal.
`category` accepts a category ID, `all`, or `uncategorized`. Default page size is
20, maximum 50. Pass `nextOffset` back as `offset` until it is null. Concurrent
edits may move Notes between pages; this is a bounded offset listing, not a snapshot.

`create_note` is available to every valid token. It accepts a title of at
most 50 UTF-16 code units and a Markdown body of at most 5,000, matching the UI.
Both strings are required; empty content is allowed. Titles are trimmed and a
blank title becomes `Untitled note`. Omit `categoryId` or pass null for an
uncategorized Note; otherwise use an existing category ID belonging to the token
owner (from `list_categories` or a successful `create_category`). Missing and foreign categories return the
same error without creating a Note. Extra fields, including `userId` and `id`,
are rejected. Ownership comes only from the authenticated token.

Creation and updating also return `url`, an absolute browser link built from
`NUXT_PUBLIC_SITE_URL` and `/notes/<id>`. The tool description asks the agent to
present the saved title as a clickable link. Opening it requires the owner's
normal browser sign-in; the URL contains no token and does not make the Note public.
For links to open a local development app, set `NUXT_PUBLIC_SITE_URL` to that
app's origin.

Creation is non-idempotent: repeating a successful call creates another Note.
The tool is annotated as a non-read-only, non-destructive, non-idempotent action.
Ask the agent to save a new Note explicitly, then use `get_note` on the returned
ID to verify it.

`create_category` accepts a non-blank `name` of at most 20 UTF-16 code units.
The name is trimmed; duplicates are rejected using NFKC normalization and
case-insensitive comparison, matching the app. On a duplicate, use
`list_categories` to find the existing ID. Extra fields, including `userId`,
are rejected. Ownership comes from the authenticated token or Chat session.
Creation is available to every valid token and is annotated as non-read-only,
non-destructive, and non-idempotent. Chat retries do not expose this write tool.

## Rename a Category

`update_category` accepts an existing Category `id` from `list_categories` and
the replacement `name`. It reuses the browser's rename operation, including the
same name limits, trimming, Unicode normalization, duplicate checks, and owner
restriction. Missing and foreign Categories return the same error; extra fields,
including `userId`, are rejected. Success returns the Category ID and trimmed name.
Use it when the user requests renaming a Category; clarify ambiguous targets first.
It is available to every valid token and annotated as non-read-only, destructive
(it replaces the name), and idempotent. Repeating the same rename has no further
effect. The in-app Chat also exposes this tool on normal sends, but not on retries.

## Delete a Category

`delete_category` accepts an existing Category `id` from `list_categories`.
Use only for an explicit deletion request; clarify ambiguous targets first.
Deletion removes the Category and its assignments permanently. Both Notes and
Chats become Uncategorized; no Notes, Chats, or messages are deleted.
Missing and foreign Categories return the same error. Extra fields, including
`userId`, are rejected. The tool is available to every valid token and annotated
as non-read-only, destructive, and idempotent. Repeating a successful deletion
returns not found without further changes. Chat retries do not expose it.

## Update an existing Note

`update_note` is available to every valid token. First call `get_note`, then pass
its `id` and exact `updatedAt` (UTC ISO timestamp with milliseconds), together with
the complete replacement `title` and `markdown`. Content limits and title
normalization match `create_note`. Omit `categoryId` to keep the current category,
pass null to remove it, or pass an existing category ID owned by the token owner.
Extra fields, including `userId`, are rejected. Missing and foreign Notes or
categories return the same error without exposing ownership or content.

The update checks `id`, token owner, and `updatedAt` atomically in the database.
A stale timestamp fails without modifying the Note. The tool returns a conflict
error instructing the agent to call `get_note` again and reconcile the latest
content with the requested changes. Do not blindly replace the timestamp and
retry. Successful updates return the saved Note, a new `updatedAt`, and `url`;
present the saved title as a clickable link.

The tool is annotated as non-read-only, destructive (it replaces content), and
non-idempotent (retrying a successful request with its old timestamp conflicts).
This guard applies to MCP updates, including detecting intervening browser edits.
The browser editor does not itself reject stale browser saves.

## Delete an existing Note

`delete_note` is available to every valid token.
It permanently deletes one Note; there is no trash, undo, or deleted-Note history.
Categories, Chats, and other Notes are unaffected. Use it only when the user
explicitly requests deleting the identified Note; clarify ambiguous targets first.
An explicit deletion request does not require an additional confirmation step.
These instructions guide the agent; the server does not enforce a two-step confirmation.

First call `get_note`, then pass its `id` and exact `updatedAt` (UTC ISO timestamp
with milliseconds). Both fields are required and extra fields, including `userId`,
are rejected. The database deletes only when `id`, token owner, and `updatedAt`
match atomically.

A changed Note returns a conflict error without deleting it. Read it again and
ask the user to confirm deletion of the changed Note before retrying with the new
`updatedAt`. Never automatically replace the timestamp and retry. Missing, foreign,
and already-deleted Notes all return the same `Note not found` error without
exposing ownership or content. Errors use MCP `isError: true`, as with updates.

Success returns `{ "id": "<deleted-note-id>", "deleted": true }` without the
Note body or a URL. Repeating a successful call returns `Note not found`. The tool
is annotated as non-read-only, destructive, and idempotent because repeating the
same request has no additional effect on stored data, even though its response differs.

## Authentication and deletion

Each token has 256 bits of randomness, no expiration date, and access to only
its issuing user's Notes for searching, reading, creation, updates, and permanent deletion, plus Category listing, creation, renaming, and deletion. The database stores its SHA-256 hash and metadata,
not the raw token. Token lists never return either the secret or hash. Token creation
and token deletion require the browser login session. Bearer tokens do not authorize
those operations, browser Note API routes, or Chat endpoints.

There are no per-token scopes or permission choices. Every valid token grants
search, read, create, update, and permanent delete access to its owner's Notes,
plus Category listing, creation, renaming, and deletion.
Reconnect the agent after tool changes to refresh its tool list.

Every MCP request checks that the token hash exists and derives
the owner ID from the token record. Caller-supplied user IDs are ignored. Reading
another user's Note returns the same 404 as reading a missing Note. Responses use
`Cache-Control: private, no-store`.

Delete a token from **Agent access → Delete** to permanently remove its database
record and reject subsequent requests, even without reconnecting the agent.
The confirmation dialog explains that deletion cannot be undone. After deletion,
the token disappears from the list and a completion notification is shown.
An operation already in flight may finish. Already retrieved text remains in the
agent's context. Issue a new token and update the agent's private connection
settings when replacing a deleted token. No deleted-token history is retained.

## Verification

Use the [test guide](../tests/README.md) for standard unit, Nuxt, and disposable
integration checks. The commands below are opt-in and have different side effects.

### Live AI with fake Notes

```bash
pnpm test:ai
```

Loads `.env` for the API key and optional model and makes billable AI requests.
Notes are mocked; no database is accessed. This test is excluded from the normal
suite and does not verify production or a real database. A missing API key fails
the dedicated command instead of skipping the test.

### Real database integration

```bash
pnpm test:agent --live
```

Build the app and apply pending migrations first. This check loads `.env`, uses
the configured database and an existing user, and creates verification Notes,
a temporary second user, and tokens. It exercises authenticated MCP operations,
owner isolation, version conflicts, token deletion, and HTTP boundaries without AI
requests. The app process is local; the database may still be hosted or production.

Only records identified by the run's random marker/IDs are removed in `finally`.
Existing Notes are not edited or deleted and their content is not printed.
An interrupted run may require cleanup of its verification records. This command
does not deploy the app or register an agent connection.

### Bulk move database checks

`tests/integration/category-moves.test.ts` contains explicit checks
against a disposable local PostgreSQL database for both Note and Chat moves,
including concurrent reassignment, stale-write rejection, and active generation
preservation. Start Docker, then run:

```sh
pnpm test:integration
```

These checks use unique fixture users and never read the application's database
configuration. The command creates a temporary PostgreSQL container, applies the
migrations, runs the tests, and removes the container on completion, failure,
Ctrl+C, or SIGTERM.
It supplies its own test DB URL and ignores caller-provided DB URLs. The ordinary
test suite excludes these checks. See the [test guide](../tests/README.md#postgresql)
for prerequisites.
