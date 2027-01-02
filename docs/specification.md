# Nuxt Note Specification

This document is the source of truth for features and interaction rules. Visual design and screen structure are managed in [Figma](design.md). Environment setup and release procedures are covered by the [development](development.md) and [deployment](deployment.md) guides.

## Scope

- Sign in with GitHub. Only the owner can view and edit their notes and categories.
- Create, list, read, update, and delete notes.
- Edit Markdown and preview the rendered content.
- Create, rename, and delete categories.
- Search across all notes or within a category.
- Private Chat shares Notes' categories, user, GitHub authentication, and database within one application. Existing data from the separate nuxt-chat application is not imported.
- Support desktop and mobile. Use the display name Nuxt Note, an English interface, and a dark theme by default.

Archive, trash, tags, timelines, comments, likes, calendar, sharing, public notes, and image uploads are outside the initial scope.

Notes remains the main workspace. One shared Category model organizes notes and conversations; there is no separate Project concept. Category membership groups content by topic, without automatically sending notes to AI or linking individual notes to conversations.

## Notes and saving

- Each note has an owner, title, Markdown body, optional category, creation timestamp, and update timestamp.
- A note belongs to zero or one category. Notes without a category appear under Uncategorized.
- Save changes explicitly with Save. Prevent duplicate submissions while saving and preserve edits if saving fails.
- Once a Note save or deletion API succeeds, keep that successful outcome even if subsequent navigation or view refresh fails. Explain that the Note was saved/deleted and offer a way to open the saved Note or return to the list; never report the mutation as failed or repeat it automatically.
- Browser, Chat, and MCP updates and deletions must pass the exact `updatedAt` from the version read. Perform the version check atomically with the mutation. Return 409 for a changed Note and 404 for a missing or foreign Note; reject missing or invalid versions with 400. Successful updates must advance `updatedAt`, including writes in the same millisecond.
- A browser save conflict preserves the complete draft and opens a compact overwrite confirmation without displaying either full Note. Fetch the latest timestamp before asking for confirmation. Users can keep editing or explicitly overwrite the saved title, body, and category with their draft. Save after dismissing the dialog fetches the timestamp and asks again. If another update occurs during confirmation, stop the write and require a new confirmation; never silently replace the expected timestamp and retry a write. A failed timestamp fetch preserves the draft and offers a manual retry; a missing Note prevents further writes.
- A browser deletion conflict closes the confirmation and refreshes the reader. Users must review the latest content and start a new deletion confirmation. Keep the confirmation's version fixed during background refreshes. If the refresh fails, block deletion until the latest Note is successfully loaded. A missing Note cannot be deleted again.
- Ask for confirmation before navigation, category changes, or leaving the editor when there are unsaved changes.
- Replace an empty title with Untitled note when saving. Titles are limited to 50 characters and Markdown bodies to 5,000 characters.
- Permanently delete a note after confirmation from its reader. Deleted notes cannot be restored. A failed deletion keeps the note visible and offers retry.
- Ask AI from a saved Note opens a new Chat in its category with the Note link prefilled. The user adds a question and sends it; Chat reads the saved Note through the shared Note tools.
- New and saved notes share the same editor. Edit opens a local snapshot; the reader remains the default on reload. Title, Markdown and optional category are saved together. The category selector changes only the draft and does not change the navigation filter until Save succeeds.
- Desktop/tablet editing hides the list without changing its saved visibility preference, selection, search or scroll. Edit / Split view / Preview switch the same draft; mobile offers Edit / Preview. Resizing preserves all fields. Cancel returns a saved note to its reader, or a new note to the list.
- Dirty means title, Markdown or category differs from the editor's initial snapshot; reverting all fields removes the warning. Preview changes never save or discard content. Untouched new notes can be cancelled without confirmation.
- For dirty notes, Cancel, Back, another note, category/filter navigation, workspace switching, Agent access and sign-out use the shared Keep editing / Discard changes confirmation. Keeping edits cancels the requested action; discarding completes it. Reload/close uses the browser's native confirmation. Saving disables fields, duplicate submission, Cancel and app navigation; a save failure retains the full draft for retry.

## Input limits

- Share limits between forms and APIs: category names 20, Note titles 50, search queries 50, user Chat messages 2,000, and Note Markdown bodies 5,000.
- Count UTF-16 code units, matching HTML maxlength and JavaScript String.length. Ordinary Japanese characters count as one; supplementary characters such as many emoji count as two. Whitespace and Markdown syntax count toward the limit before trimming.
- Display the current count and limit for category names, Note titles and Note Markdown bodies. Do not display counters for search queries or Chat messages. Reject oversized API input with HTTP 400.
- Preserve existing data without truncation or a schema migration. Oversized existing Notes remain readable; editing shows an explanation and saving requires shortening the title/body to the new limits. Existing categories can still be selected or deleted; renaming requires a name within the new limit.

## Categories

- Users can choose names such as English, Nuxt, and TypeScript.
- Trim surrounding whitespace. Names must be non-empty after trimming and input must not exceed 20 characters. Use an NFKC-normalized, lowercase nameKey to prevent duplicate names within a user's account.
- A note or conversation belongs to zero or one category. The same category ID, name, and ordering are used in Notes and Chat, including categories with no items in the current workspace.
- Creating or renaming a category affects both workspaces. Confirmation before category deletion must explain that both notes and conversations will become Uncategorized; neither content nor chat messages are deleted.
- A note or conversation cannot be assigned to another user's category. APIs must validate both the content owner and category owner; renaming and deletion must also be owner-scoped.
- Switching between the **Notes** and **Chats** tabs preserves the selected category or the Uncategorized filter. The All view maps to All notes or All chats. Close the mobile drawer after a successful switch. Unsaved-note confirmation must succeed before changing routes or filters.
- Show counts for the active workspace. In both workspaces, sort categories by their combined note and chat count, highest first.
- Header New note / New Chat starts in Uncategorized. Creation from a list or Notes empty state inherits its category; All and Uncategorized create uncategorized items. Opening an existing note or conversation preserves the current list filter. Reassignment updates categoryId only, preserves content, and switches the list to the destination category.

## Chat creation and AI generation

- Opening New Chat creates no database records. The first non-empty send atomically saves the conversation and first user message. The creation destination determines its category: header / All / Uncategorized create uncategorized chats, and a category list creates within that category. Display Untitled chat until a summary title is available.
- After the first answer completes, a separate AI request summarizes the first question and answer in the question's language, without blocking the next send. Reveal the title with a typewriter animation, respecting reduced motion. Title generation uses a 20-second timeout, 1,024 output tokens, no automatic retries, and `store: false`; failures preserve the answer and existing title. Existing question-excerpt titles remain supported. Later exchanges do not regenerate a completed summary title.
- User messages must be non-empty after trimming and input must not exceed 2,000 characters; reject larger input. Enter sends, Shift+Enter inserts a newline, and Enter during IME composition never sends. Empty input disables sending. Unsent drafts are local to the current screen.
- Save the user message before starting generation. Repeated submissions with the same request/message UUID reuse the saved content. Clients cannot submit assistant messages or a replacement history.
- Display a submitted question immediately and clear the composer while it saves. On save failure, remove the optimistic message, restore the draft, and reuse its UUID on retry. Start generation after saving without reloading the conversation. New and saved chats use one session view. The first send immediately replaces the empty state with the question and cursor; saving updates the URL with replace while preserving that view and its stream, without waiting for sidebar refreshes or navigation. Navigating to another chat or from a conversation to New Chat opens a fresh view. If creation fails, restore the empty state and draft and reuse both the chat and message UUIDs on retry. Leaving during creation prevents a late acknowledgement from navigating back or starting generation. Completed streams enable the next send without a history/sidebar reload; failures and interrupted streams reload persisted partial state.
- Generate one response per conversation at a time. A database guard enforces this across tabs/processes; concurrent requests return 409. Different conversations can generate independently. Use server-owned history from the authenticated user's conversation only; category membership does not automatically attach Notes. Chat can access owner-scoped Notes and Categories through the [shared Note tools](mcp-notes.md#use-notes-from-the-in-app-chat).
- Chat also provides `web_search` (OpenAI's hosted web search through the Responses API) and `read_webpage` for public HTTP(S) URLs. Search requires a configured OpenAI model supporting web search and incurs provider tool charges; no separate search API key is needed. Web evidence is cited with clickable source links, and provider source URLs are deduplicated and saved with the answer so they remain available after reload and in Note drafts. Both tools remain available on retry; Note writes remain disabled.
- The page reader accepts standard HTTP(S) ports, validates literal IPs and all DNS answers, pins connections to a validated public address, and validates each redirect (up to three). It forwards no session cookies or authorization headers. Each read has a 15-second deadline, a 2 MiB response limit, and a 20,000-character text limit with an explicit truncation flag. HTML is parsed into decoded text without scripts, styles, navigation, or footers; plain text is also supported. Login, JavaScript execution, and browser interactions are unavailable. Unsupported, inaccessible, oversized, or empty pages return a generic tool error so Chat can explain the limitation or try another source. Web content is untrusted data and cannot authorize Note mutations.
- Shared category operations may refresh all workspace data. A new session must not fetch the chat-list endpoint as a conversation. Global refreshes preserve optimistic questions and active local streams; snapshots requested before a send cannot replace its output even if they arrive after completion. Explicit failure recovery still reloads the saved partial state.
- While generating, disable input, Category and Delete in the current screen; keep Send disabled. Show a pulsing block cursor from submission through message persistence and the local response, including the wait for the first text, with an accessible generation status. New-chat creation shows the same cursor alongside the optimistic question while saving. Follow cursor and empty response-slot additions as well as streamed Markdown when near the bottom. After successful completion, keep the cursor visible for another 250ms without delaying the next send; failures and interruptions clear it immediately. Respect reduced-motion preferences. Follow new output only while the reader remains near the bottom. Keep the composer above the mobile keyboard and safe area.
- Once the server starts generation, replace Send with Stop. Stop or disconnection cancels the local stream and forwards cancellation to AI. Keep the question and partial answer; stopped responses show "Response stopped." and Try again. After manual Stop, keep the composer busy while checking terminal persistence; bound each check to 10 seconds without automatic retries and show reload guidance if confirmation fails. Vercel requires request cancellation to be enabled, the Node request error to be handled, and final persistence to be registered with `waitUntil`; verify these on the deployed host. There is no separate stop API. Send each provider text delta immediately, without waiting for database persistence.
- Checkpoint partial answers independently of text delivery on a 100ms cadence, with at most one checkpoint in flight. Coalesce new text during database waits and drain the checkpoint before terminal persistence. Await each text delivery to preserve ordering and network backpressure. Completion is announced only after terminal persistence. Disconnection saves the accumulated partial answer; abrupt process termination can lose text delivered since the last successful checkpoint.
- Save and publish the first text immediately, then check for pending text every 100 milliseconds. Idle ticks do no database work; busy ticks wait for the next tick rather than overlap writes. Flush remaining text immediately at the end. Keep the composer busy until generation and any failure-state reload settle.
- Announce completion only after the terminal state was saved by the attempt that still owns generation. If the attempt was stopped, expired or replaced, close without a completion event so the client reloads persisted state.
- Network/provider errors, timeouts, empty responses and output-limit termination preserve the question and partial text, mark the answer failed, and show Try again. Missing AI configuration returns 503 and leaves the saved question retryable. Do not expose provider error details or credentials.
- Retry is manual and applies only to the latest unanswered, stopped or failed question. Start a new attempt, clear and replace that question's answer in the same message slot, and never save the question again. Earlier attempts are not retained as branches. Successful responses cannot be regenerated in this phase. A new question is allowed after a stopped/failed answer; resolve a question with no answer slot through retry first.
- The next prompt includes completed/non-empty stopped exchanges and the current question; exclude failed partial exchanges and the previous answer being retried. Limit accumulated input to 100,000 characters; ask the user to start another chat when exceeded. These character limits complement the provider's model-specific context limits.
- Set a 120-second total generation timeout, 4,096 maximum output tokens, and no automatic provider retries. Use server-only OpenAI settings with `store: false`. Interrupted server work becomes failed on the next read/send/retry after 150 seconds; preserve its last checkpoint and allow manual retry. There is no background job or resumable stream.
- Generation continues during navigation within the same tab. Returning to the conversation reconnects the view to its active local stream. Reloading or closing the tab ends the connection; opening the conversation again reads saved state. Only the tab that owns the local stream shows the generation cursor. Other tabs show a saved snapshot without polling or remote-stop controls; reload to check for updates. A persisted active generation still blocks sending/retrying and conversation mutations in other tabs. Late writes from a stopped/expired attempt cannot overwrite its replacement. Deleting a conversation from another tab cannot recreate it through generation.
- Assistant messages render Markdown with raw HTML disabled, safe link protocols, no remote images, and horizontally scrollable code/tables. Fenced code uses the shared GitHub Dark highlighter, including incomplete fences during streaming. User messages remain plain text.

## Generate a Note from Chat

- Show a conversation-level Generate draft action for saved chats with a non-empty completed assistant response. Disable it while a chat response or Note draft is being generated.
- First show “Generate a draft from this chat?” with Cancel and Generate. Cancel, Escape and backdrop dismissal start no AI work. Confirming starts a non-dismissible loading dialog without Cancel or close controls; prevent duplicate submissions.
- On mobile, omit the Category: prefix visually while retaining the accessible label. Keep Generate draft, category and Delete on one row when they fit; otherwise move category and Delete together to the second row. Truncate exceptionally long category names inside the button to prevent a third row or horizontal overflow. Preserve 44px touch targets.
- The authenticated draft API reads only the owner's saved conversation. Include all non-empty user questions and completed assistant responses in chronological order; exclude stopped, failed and generating assistant responses. Categories and other Notes are not included. Reject active chat generation and conversations exceeding 100,000 UTF-16 code units of input, without silently omitting earlier history.
- Generate an independent title (at most 50 UTF-16 code units) and Markdown body (at most 3,000 Unicode code points and 5,000 UTF-16 code units, including Markdown syntax and newlines). Use the conversation's language, appropriate headings, conclusions, reasons, steps and useful code. Reflect final corrections, identify unresolved matters, omit greetings, and add no information absent from the conversation.
- Ask AI to shorten oversized output once. Validate both limits on the server; never cut off the Markdown or accept an incomplete provider response. Use an 8,192-token cap per attempt, no automatic provider retries, a shared 120-second timeout across both attempts, and server-only OpenAI settings with `store: false`.
- Failure or timeout releases the loading state and offers Back to chat / Try again. Preserve the conversation and create no Note. Reloading or leaving offers no background continuation or restoration; ignore late results. The user can press Generate draft again after returning.
- On success, hand the draft to the existing new-note editor in memory, inheriting Chat's category. Do not persist a Note until Save. The title, Markdown and category remain editable; manual edits use the 5,000-character body limit. Even an untouched AI draft counts as unsaved and uses the existing Keep editing / Discard changes flow. Cancel returns to the originating Chat after confirmation. Save failures retain the draft.
- Save creates an ordinary independent Note. Store no source-chat relationship or backlink, and provide no automatic synchronization or overwrite of an existing Note. No schema migration is required.

## Search and lists

- Match substrings in note titles and raw Markdown bodies, or chat titles and message bodies, ignoring case.
- Treat SQL pattern characters such as `%` and `_` as literal characters.
- Notes and Chat always search within the selected category (including Uncategorized); selecting All notes / All chats in the sidebar searches across all categories. There are no separate search-scope buttons. Changing the category preserves the search text. The search placeholder identifies the selected category when searching within it.
- Keep the same search text when switching between the **Notes** and **Chats** tabs. Re-run the search in the active list when switching workspaces or changing categories.
- Use `Search notes…` / `Search chats…` for All, `Search in Nuxt…` for a category named Nuxt, and `Search in Uncategorized…` for Uncategorized. Apply the same search-scope rules on desktop, medium and mobile layouts.
- Clearly show whether the search covers all notes or the current category. Do not display date groups in search results.
- Sort by updatedAt descending. Break timestamp ties by id to keep ordering deterministic.
- Group lists outside search as follows, omitting empty groups.

| Label       | Time since the last update          |
| ----------- | ----------------------------------- |
| Today       | Up to 24 hours                      |
| Last 7 Days | More than 24 hours and up to 7 days |
| Last Month  | More than 7 days and up to 30 days  |
| Older       | More than 30 days                   |

These elapsed-time rules match nuxt-chat. Today does not mean since local midnight, and Last Month does not mean the previous calendar month. Compare timestamps using UTC elapsed time and display dates in the viewer's local time zone. Never send data belonging to all users to the browser to perform grouping, sorting, or searching.

## Markdown

Initially support headings, paragraphs, emphasis, lists, links, blockquotes, code blocks, and tables. Disable raw HTML and allow only safe URL protocols in links. Image uploads are outside scope. Note readers, live previews and assistant messages share the Comark renderer with HTML and authored component/attribute extensions disabled; no MDC/Vue components execute from user content. Only HTTP, HTTPS, mailto, relative and anchor links are accepted. Remote Markdown images are not rendered or fetched. Code blocks and tables scroll horizontally inside their pane. Fenced code uses Comark's core Shiki plugin with local language imports with the GitHub Dark theme, matching the Figma syntax variables and nuxt-chat. Highlighted token nodes are rendered by Vue through the code-block slot; application code does not generate token HTML or use `v-html`. The existing code-block background and horizontal scrolling remain. Supported languages and aliases are defined by the explicit local imports in [code-highlight.ts](../app/utils/code-highlight.ts). Language-name handling and plain-text fallback follow the Shiki plugin defaults without application-specific case normalization, caching or code-length cutoffs. Inline code remains plain text; untyped blocks render without language detection. No highlighting API or runtime language download is used. Source editing continues to use a plain textarea. Single newlines use standard Markdown paragraph wrapping; two trailing spaces or a backslash create an explicit line break.

Code blocks in Note readers/previews and assistant messages offer a copy control on hover, keyboard focus, or tap. Copy the parsed code and show success or retryable failure feedback. Inline code has no copy controls.

## Responsive interface

- Use the same category → content list → reading/conversation structure for Notes and Chat. Conversation history belongs in its own list column, not in the category sidebar or drawer.
- At 1280px and above: show the 288px category sidebar, a 340px content list, and the remaining width for the note or conversation. Each column scrolls independently; workspace Tabs stay pinned at the bottom of the category sidebar.
- At 768–1279px: hide the category sidebar behind the header toggle; keep the content list and note/conversation side by side. The list is 280px at 768–959px and 340px at 960–1279px. The category drawer overlays the content, includes workspace Tabs, and closes after selection, backdrop click, close action, or Escape.
- At 767px and below: show either the content list or the selected note/conversation, with a Back control returning to the list. Category selection remains in a drawer. Preserve the category, search, selected item, and list scroll position on returning. Editing and preview use tabs.
- Notes and Chat share a content toolbar for reading, conversations, and creation. The icon-only Hide list / Show list button sits on the left at widths of at least 768px, with Back in that position on mobile. The note editor shows its heading and Save and Cancel actions in the toolbar. Use the corresponding panel icon, tooltip, and accessible label for each state. Restore the list without losing selection or scroll position. Breakpoint changes preserve route, category, search and unsaved draft; returning to a wider screen restores the appropriate columns rather than discarding state.
- Editor Title and Category share a row at widths of at least 768px; the category field is 256px and the title takes the remaining width. Below 768px they stack. Editor tabs use 28px triggers inside a 36px track. Markdown input and preview scroll within bounded panes and must not extend outside them.
- While editing a note at widths of at least 768px, hide the list and use the available body area for editor/preview. Unsaved-edit confirmation must succeed before changing routes or filters. On mobile, New Chat and conversation screens also provide a return-to-list control.
- Notes categories: All notes, Uncategorized, and Categories. Chat categories: All chats, Uncategorized, and the same Categories. Date groups and search controls belong in the separate content list. Use New category in both workspaces and a Category control for conversation reassignment. New Chat shows category history alongside an unselected draft; do not highlight a saved conversation while the draft is active.
- Always show the header New note / New Chat, linking to Uncategorized. The list's creation action uses Uncategorized for All / Uncategorized and the selected category for a category list. Whenever the list is visible, always show its New note / New Chat action, including All / Uncategorized and new-chat screens, at every viewport size. Creation controls use ordinary links; clicking while already at the destination does not reset the current draft. Notes creation and editing keep their existing editor layout and confirmation behavior.
- List headings place the creation button on the right of the category name when both fit. The button wraps onto its own row when more space is needed. Names use their actual height, up to two lines, with the full name available on hover; sidebar category names truncate to one line. Keep creation buttons from shrinking.
- Notes empty state keeps the notebook-pen icon and always says “Your new note starts here.” Its subtitle is “Select a note or create a new one.” and its New note follows the list's creation destination. Chat's empty card always says “Start your chat”, with no period or subtitle. When creating within a category, show a non-interactive folder badge with the category name on the right side of the toolbar on desktop and mobile. All / Uncategorized omit the badge. Truncate long badge labels and expose the full category name via a tooltip and accessible label. Center the card in the content area below the toolbar.
- Keep the conversation and composer centered with an 800px maximum width inside their pane, reducing internal width as needed. Long code blocks scroll horizontally inside the block. Avoid page-wide horizontal scrolling; account for the on-screen keyboard and bottom safe area on mobile.
- Keep the brand non-interactive. Center it in the workspace header from 640px wide and hide it below that width. Keep the profile menu on the right. Settings has a separate Back to Notes control.
- Bottom-align the logo and title, trimming the text's lower whitespace.
- Navigation uses Inter 14px / Medium. Active items use primary-colored text and bg-elevated.
- Use consistent button sizes across viewports.

## Profile and theme

- Open the avatar menu in the workspace or settings to access Theme, Agent access or Sign out.
- In the Theme dialog, hover over an accent or neutral swatch to preview it. Leaving the swatch restores the saved colors. Selecting a swatch applies it immediately and keeps the dialog open.
- Store colors in browser cookies and restore them during server rendering. Reset to default restores green and gray. Signed-out visitors can preview and change the same colors from the palette button in the landing page header at all screen sizes.
- Signing out clears the workspace search and category selection and returns to `/`.

## Landing page responsiveness

Render `/` on the server and redirect signed-in visitors to `/notes`. Signed-out visitors start GitHub sign-in directly from `/`. If GitHub sign-in fails, return to `/?error=github#login` and show the error above the retry button.

Align the header, main content, and footer to the same horizontal margins. Place the logo on the left and the theme picker on the right. The footer links to the source code on GitHub.

- Below 960px, stack the introduction, GitHub sign-in, and features in that order. The sign-in button scrolls with the page.
- From 960px, place sign-in on the left and features on the right below the introduction. At 1200px and above, arrange the four features in two columns.
- At every width, let the sign-in button fill its column and show the privacy note below it.
- Respect reduced motion preferences by disabling the introductory fade and keeping background particles still.

## Data boundaries

- Identify GitHub users by their numeric GitHub ID stored as User.githubId; email is optional and is not an account-linking key. The session stores the database User UUID in user.id, shared by Notes and Chat. Reject missing or invalid UUIDs; do not fall back to legacy session fields.
- Scope every note, category, and chat API read or mutation to the session's user.id, which is the database User.id. Message access must verify ownership through the parent chat. Do not trust a userId supplied by the client.
- Return 404 without exposing content when a resource belongs to another user.
- Never expose GitHub tokens or database credentials to the client. Access Supabase only as PostgreSQL from the server.
- Enable RLS in the initial migration to prevent anonymous access if tables are exposed through the Supabase Data API. The app's GitHub session is separate from Supabase Auth, so application-level ownership checks are also required.
- The [Prisma contract](../prisma/contract.prisma) defines shared users, categories, notes, chats, messages, and agent tokens. It enables RLS on all application tables. Follow the [database initialization guide](development.md#database-initialization) for migrations.
