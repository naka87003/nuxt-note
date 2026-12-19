# Tests

Tests are separated by execution environment. Each Vitest test file belongs to exactly one project.

```text
tests/
├── unit/                  Node tests with mocked external dependencies
│   ├── app/utils/         Markdown rendering and stream parsing
│   ├── server/
│   │   ├── api/           Route handlers, authentication and ownership
│   │   └── utils/         Authentication, validation and output buffering
│   └── shared/utils/      Shared preview and date-grouping logic
├── nuxt/
│   ├── components/        Mounted Vue components in the Nuxt environment
│   ├── composables/       Client state and request flows in the Nuxt environment
│   ├── helpers/           Composable lifecycle harness
│   ├── setup.ts           Wrapper cleanup and browser-global restoration
│   └── setup.test.ts      Cleanup-order regression test
├── database/              SQL fixtures and assertions for disposable PostgreSQL
├── integration/           Real PostgreSQL checks (dedicated command)
├── ai/                    Real AI provider checks (dedicated command)
└── helpers/               Mock OpenAI provider used by the built-server check
```

## Vitest

```bash
pnpm test                  # Both unit and Nuxt tests
pnpm test --project unit   # Node tests only
pnpm test --project nuxt   # Nuxt component and composable tests only
```

`pnpm test` includes only `unit/` and `nuxt/`. External-service tests live in
separate suites and are excluded rather than reported as skipped. Setting their
environment variables does not enable them in the normal suite.

The `unit` project imports source modules directly and mocks Nuxt globals, database access and AI providers as needed. The unit, integration and AI projects share Nuxt-compatible aliases from `tests/aliases.ts`: `~/` for `app/`, `~~/` for the repository root and `#shared/` for `shared/`. Use the same paths for source imports and `vi.mock` calls. The `nuxt` project uses Nuxt's built-in aliases.

The `nuxt` project uses `@nuxt/test-utils`, `mountSuspended` and Happy DOM, with the application's auto-imports and plugins. It loads `.env.test` rather than `.env`; application credentials are unnecessary. Note and chat requests are mocked, and authentication uses synthetic session state. These tests do not contact the application database or AI provider.

Composable tests use actual Vue mount/unmount hooks and Nuxt shared state. Nuxt request and navigation mocks use `mockNuxtImport`; external fetches remain mocked. `useWorkspace` and draft handoff tests use the Nuxt router and synthetic sessions, with failed handoff navigation results simulated. The mounted host components are unmounted after every test, before browser globals are restored. Both cleanup steps run in one teardown callback so they do not depend on Vitest's reverse ordering of `afterEach` hooks.

Component coverage focuses on:

- `ChatComposer`: draft binding, submission, IME/Shift+Enter and disabled states.
- `NoteEditor`: create/update requests, duplicate saves, failure recovery, draft preservation, unsaved-change confirmation and browser-close protection.
- `NoteEditorForm`: input models, save availability, view switching and media-query changes.
- `UnsavedChangesModal`: keep/discard/dismiss decisions connected to the actual confirmation plugin.
- `ChatSession`: composer/generation wiring, errors and retry, and note-generation confirmation/loading states.
- `WorkspaceList`: loading/error/empty/search states and workspace/category links.

Modal shells, tooltips and title animation are stubbed where their library behavior is outside the component's responsibility. Chat generation is mocked in `ChatSession` tests; its request lifecycle is covered separately under `nuxt/composables/`. Editor route guards are captured through `mockNuxtImport` and their decisions are tested directly; full router navigation is not exercised.

Happy DOM tests verify component behavior, not browser layout. Media-query changes are simulated. Scrolling geometry, actual resizing, focus behavior in portals and full navigation still need browser checks.

## Runner initialization and caching

Persistent transformed-module caching (`fsModuleCache`) is disabled in `vitest.config.ts`. With multiple pnpm peer-dependency installations of the same Vitest version, cached imports can reference a different Vitest runtime from the active runner. This was reproduced as both `Vitest failed to find the runner` and `Cannot read properties of undefined (reading 'config')` during test collection; bypassing the cache made the same tests pass.

Normal `pnpm test` runs rebuild transforms while retaining test-file isolation. This adds some transform time but avoids reusing these incompatible imports. See Vitest's [persistent module cache documentation](https://vitest.dev/config/fsmodulecache.html).

Old caches can be removed with:

```bash
pnpm exec vitest --clearCache
```

## Dedicated PostgreSQL and AI suites

These suites use their own Vitest configs and run outside the Nuxt test
environment. Missing prerequisites cause the commands to fail.

### PostgreSQL

Start Docker, then run:

```bash
pnpm test:integration
```

The suite checks Note and Chat category moves and merges, including concurrent
reassignment, stale writes, and preservation of active Chat generation.

The command starts a disposable `postgres:17-alpine` container (downloading the
image on first use), binds PostgreSQL to an available loopback port, applies all
SQL migrations in order, and runs the integration suite. It removes the container
and its volumes on completion, failure, Ctrl+C (`SIGINT`), or `SIGTERM`. The test
runner is also terminated on interruption. Docker being unavailable is an error,
not a skipped test.

It never reads `.env`, `DATABASE_URL`, or `DIRECT_URL`. The script supplies its own
`NUXT_NOTE_MOVE_TEST_DATABASE_URL`, overriding any inherited value, so no manual
database creation, migration, or connection configuration is required. The suite
also checks the local hostname and test database name prefix before connecting.

### AI

`pnpm test:ai` loads `.env` for `NUXT_OPENAI_API_KEY` and the optional
`NUXT_OPENAI_MODEL`. Notes are mocked, but model requests are real and billable.
The test checks that the model uses tools to read and edit a linked Note even
after an earlier incorrect refusal. It is an optional model/prompt regression
check; it does not access a real database and is not part of `pnpm test`.

## Other disposable database checks

| Command          | Prerequisites           | Scope                                                                            |
| ---------------- | ----------------------- | -------------------------------------------------------------------------------- |
| `pnpm test:db`   | Docker                  | Applies the migration and runs `database/` SQL fixtures/assertions               |
| `pnpm test:chat` | Docker and `pnpm build` | Exercises the built HTTP server with temporary PostgreSQL and a mock AI provider |

The disposable DB scripts (`test:integration`, `test:db`, and `test:chat`)
use `scripts/lib/test-database.mjs` to apply every committed SQL
migration in directory order before adding their fixtures. The same helper
removes containers and volumes on completion, failure, `SIGINT`, and `SIGTERM`.
Child app and runner processes are cleaned up as well.
Force-killing the process (`SIGKILL`) cannot run cleanup handlers.

These checks run separately from `pnpm test`, using temporary databases and test credentials.

Browser Note updates and deletions use the same owner-scoped, version-checked
operations as Chat and MCP. Unit tests cover missing/invalid versions, atomic
concurrent writes, and 404/409 handling. Nuxt component tests cover preserving
local drafts, explicit overwrite confirmation without full-content comparison,
repeated conflicts, cancellation, and reopening deletion confirmation after
refreshing the latest content. The disposable `pnpm test:chat` HTTP smoke also
checks version validation, stale writes, concurrent saves, and confirmed-version
overwrite against PostgreSQL.

### Browser preview

With Docker running, build the app and run `pnpm test:chat --preview`. Open
<http://127.0.0.1:3012/chats/new> to use an authenticated fixture with a temporary
database and a mock AI provider. Stop the preview with Ctrl+C. Verify real GitHub
OAuth separately using the [development guide](../docs/development.md#running-and-verifying-the-app).

## MCP checks

For a read-only connection check, copy `.env.mcp.example` to `.env.mcp.local` and
set `NUXT_NOTE_URL` and `NUXT_NOTE_TOKEN`, or set those variables in the process
environment. Start Nuxt first if targeting a local app. Run `pnpm check:mcp:remote`
to list tools and read a saved Note if one exists, with Note content omitted from
the output.

For the real-database check, build the app and apply pending migrations before
running `pnpm test:agent --live`. The script loads `.env`, uses an existing user,
and creates verification Notes, a temporary second user, and tokens. It checks
authenticated operations, owner isolation, version conflicts, token deletion,
and HTTP boundaries. The app process runs locally and the database may be hosted
or production. The check makes no AI requests.

The script removes only its own verification records and omits existing Note
content from the output. An interrupted run can require manual cleanup. Use the
[MCP connection guide](../docs/mcp-notes.md#connect-remotely) to set up an agent.
