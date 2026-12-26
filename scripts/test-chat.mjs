import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { createServer as httpServer } from "node:http";
import { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { startTestDatabase } from "./lib/test-database.mjs";
import { seal } from "../node_modules/nuxt/dist/server/iron.js";

// Build first. This harness never loads .env and never contacts Supabase/OpenAI.
const root = new URL("../", import.meta.url);
const name = `nuxt-note-chat-test-${process.pid}`;
const owner = "11111111-1111-4111-8111-111111111111";
const secret = randomBytes(32).toString("hex");

const freePort = await new Promise((resolve) => {
  const s = createServer();
  s.listen(0, "127.0.0.1", () => {
    const port = s.address().port;
    s.close(() => resolve(port));
  });
});

let app;
let logs = "";
let database;

try {
  database = await startTestDatabase({
    name,
    database: "nuxt_note_chat_test",
    onStop: () => app?.kill("SIGTERM"),
  });
  database.executeSql(
    `INSERT INTO "User" (id, "githubId", "githubLogin", name, "updatedAt") VALUES ('${owner}', 'test', 'test', 'Test', now());`,
  );
  app = spawn(
    process.execPath,
    [
      "--import",
      new URL("tests/helpers/openai-stream.mjs", root).pathname,
      new URL(".output/server/index.mjs", root).pathname,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        PORT: String(freePort),
        DATABASE_URL: database.url,
        NUXT_APP_SECRET: secret,
        NUXT_OPENAI_API_KEY: "test-only",
        NUXT_OPENAI_MODEL: "test-model",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  app.stdout.on("data", (data) => {
    logs = (logs + data).slice(-6000);
  });
  app.stderr.on("data", (data) => {
    logs = (logs + data).slice(-6000);
  });
  const base = `http://127.0.0.1:${freePort}`;

  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(base + "/api/health")).ok) break;
    } catch {
      /* startup */
    }

    await delay(100);
  }

  const password = Buffer.from(
    hkdfSync("sha256", secret, "nuxt", "nuxt-session:nuxt-auth-session", 32),
  ).toString("hex");

  const cookieFor = async (id) =>
    `nuxt-auth-session=${await seal({ nuxt: 1, id: randomUUID(), data: { user: { id, name: "Test", githubLogin: "test" } } }, password)}`;

  const cookie = await cookieFor(owner);

  const api = (path, body, options = {}) =>
    fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      ...options,
    });

  assert.equal((await fetch(base + "/api/chats")).status, 401);
  const chatId = randomUUID();
  const messageId = randomUUID();
  const first = { chatId, messageId, content: "SLOW", categoryId: null };
  assert.equal((await api("/api/chats", first)).status, 201);
  assert.equal((await api("/api/chats", first)).status, 200);
  const path = `/api/chats/${chatId}`;
  const attemptId = randomUUID();
  const abort = new AbortController();

  const response = await api(
    path + "/generate",
    { messageId, attemptId },
    { signal: abort.signal },
  );

  assert.equal(response.status, 200);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let events = "";

  while (!events.includes('"type":"text"')) {
    const next = await reader.read();
    assert(!next.done);
    events += next.value;
  }

  assert.equal(
    (await api(path + "/generate", { messageId, attemptId: randomUUID() }))
      .status,
    409,
  );
  abort.abort();
  let saved;

  for (let i = 0; i < 40; i++) {
    saved = await (await api(path)).json();
    if (!saved.generationId) break;
    await delay(50);
  }

  assert.equal(saved.generationId, null);
  assert.equal(saved.messages.at(-1).status, "stopped");
  assert.equal(saved.messages.at(-1).content, "Partial");
  const replyId = saved.messages.at(-1).id;

  const retry = await api(path + "/generate", {
    messageId,
    attemptId: randomUUID(),
  });

  assert.match(await retry.text(), /"status":"completed"/);
  saved = await (await api(path)).json();
  assert.equal(saved.messages.length, 2);
  assert.equal(saved.messages.at(-1).id, replyId);
  assert.equal(saved.messages.at(-1).content, "Partial answer");
  const nextId = randomUUID();
  assert.equal(
    (await api(path + "/messages", { messageId: nextId, content: "FAIL" }))
      .status,
    200,
  );
  assert.equal(
    (await api(path + "/messages", { messageId: nextId, content: "FAIL" }))
      .status,
    200,
  );

  const failed = await api(path + "/generate", {
    messageId: nextId,
    attemptId: randomUUID(),
  });

  assert.match(await failed.text(), /"status":"failed"/);

  const again = await api(path + "/generate", {
    messageId: nextId,
    attemptId: randomUUID(),
  });

  assert.match(await again.text(), /"status":"completed"/);
  saved = await (await api(path)).json();
  assert.equal(saved.messages.length, 4);
  assert.equal(saved.generationId, null);
  const disconnectId = randomUUID();
  await api(path + "/messages", {
    messageId: disconnectId,
    content: "SLOW disconnect",
  });
  const disconnected = new AbortController();

  const interrupted = await api(
    path + "/generate",
    { messageId: disconnectId, attemptId: randomUUID() },
    { signal: disconnected.signal },
  );

  const interruptedReader = interrupted.body
    .pipeThrough(new TextDecoderStream())
    .getReader();

  let partial = "";

  while (!partial.includes('"type":"text"')) {
    const next = await interruptedReader.read();
    assert(!next.done);
    partial += next.value;
  }

  disconnected.abort();

  for (let i = 0; i < 40; i++) {
    saved = await (await api(path)).json();
    if (!saved.generationId) break;
    await delay(50);
  }

  assert.equal(saved.generationId, null);
  assert.equal(saved.messages.at(-1).status, "stopped");
  assert.equal(saved.messages.at(-1).content, "Partial");
  const foreign = await cookieFor("22222222-2222-4222-8222-222222222222");
  assert.equal(
    (await api(path, undefined, { headers: { Cookie: foreign } })).status,
    404,
  );
  assert.equal(
    (
      await api(
        path + "/generate",
        { messageId: nextId, attemptId: randomUUID() },
        { headers: { Cookie: foreign, "Content-Type": "application/json" } },
      )
    ).status,
    404,
  );
  // Draft generation reads owner-scoped history without saving a Note or changing messages.
  assert.equal(
    (await fetch(base + path + "/note-draft", { method: "POST" })).status,
    401,
  );
  assert.equal(
    (await api(path + "/note-draft", {}, { headers: { Cookie: foreign } }))
      .status,
    404,
  );

  const draftCategory = await (
    await api("/api/categories", { name: "AI Notes" })
  ).json();

  assert.equal(
    (await api(path, { categoryId: draftCategory.id }, { method: "PATCH" }))
      .status,
    200,
  );
  const beforeDraft = await (await api(path)).json();
  const notesBeforeDraft = await (await api("/api/notes")).json();
  assert(Array.isArray(notesBeforeDraft.items));
  assert.equal(notesBeforeDraft.nextOffset, null);
  const draftResponse = await api(path + "/note-draft", {});
  assert.equal(draftResponse.status, 200);
  const draftNote = await draftResponse.json();
  assert.equal(draftNote.title, "Conversation summary");
  assert.match(draftNote.markdown, /^# Summary/);
  assert(Array.from(draftNote.markdown).length <= 3000);
  assert.equal(draftNote.categoryId, draftCategory.id);
  assert.deepEqual(await (await api("/api/notes")).json(), notesBeforeDraft);
  assert.deepEqual(
    (await (await api(path)).json()).messages,
    beforeDraft.messages,
  );
  console.log(
    "Chat-to-Note HTTP smoke passed: owner isolation, Markdown draft, category inheritance, no implicit Note save or message changes.",
  );

  // Notes share this isolated app, session and database; never touch live data.
  const noteBody = {
    title: "Original",
    markdown: "# Hello 100%_",
    categoryId: null,
  };

  const newNote = await (await api("/api/notes", noteBody)).json();
  const notePath = `/api/notes/${newNote.id}`;

  const matchingNotes = await (
    await api("/api/notes?q=HELLO%20100%25_")
  ).json();

  assert.deepEqual(
    matchingNotes.items.map((note) => note.id),
    [newNote.id],
  );
  const nonMatchingNotes = await (await api("/api/notes?q=%25%25")).json();
  assert.deepEqual(nonMatchingNotes.items, []);
  const matchingChats = await (await api("/api/chats?q=slow")).json();
  assert.deepEqual(
    matchingChats.items.map((chat) => chat.id),
    [chatId],
  );
  assert.equal(
    (
      await fetch(base + notePath, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(noteBody),
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await api(
        notePath,
        { ...noteBody, updatedAt: newNote.updatedAt },
        {
          method: "PATCH",
          headers: { Cookie: foreign, "Content-Type": "application/json" },
        },
      )
    ).status,
    404,
  );

  const category = await (
    await api("/api/categories", { name: "Notes fixture" })
  ).json();

  const changed = {
    title: "  ",
    markdown: "## Updated\n\n| A | B |\n| - | - |\n| 1 | 2 |",
    categoryId: category.id,
    updatedAt: newNote.updatedAt,
  };

  assert.equal((await api(notePath, changed, { method: "PATCH" })).status, 200);
  const updatedNote = await (await api(notePath)).json();
  assert.equal(updatedNote.title, "Untitled note");
  assert.equal(updatedNote.markdown, changed.markdown);
  assert.equal(updatedNote.categoryId, category.id);
  const categories = await (await api("/api/categories")).json();
  assert.deepEqual(
    categories.items.find((item) => item.id === category.id)?._count,
    { notes: 1, chats: 0 },
  );
  assert(
    Date.parse(updatedNote.updatedAt) >= Date.parse(updatedNote.createdAt),
  );
  // Missing versions and stale writes never change the saved record.
  assert.equal(
    (await api(notePath, noteBody, { method: "PATCH" })).status,
    400,
  );
  assert.equal(
    (await api(notePath, undefined, { method: "DELETE" })).status,
    400,
  );
  assert.equal((await api(notePath, changed, { method: "PATCH" })).status, 409);
  assert.equal(
    (
      await api(
        notePath,
        { updatedAt: newNote.updatedAt },
        { method: "DELETE" },
      )
    ).status,
    409,
  );
  assert.deepEqual(await (await api(notePath)).json(), updatedNote);

  const concurrent = await Promise.all(
    ["Tab A", "Tab B"].map((title) =>
      api(
        notePath,
        { ...changed, title, updatedAt: updatedNote.updatedAt },
        { method: "PATCH" },
      ),
    ),
  );

  assert.deepEqual(
    concurrent.map((response) => response.status).sort(),
    [200, 409],
  );
  // An explicit overwrite is conditional on the version the user just reviewed.
  const reviewed = await (await api(notePath)).json();
  assert.equal(
    (
      await api(
        notePath,
        { ...changed, updatedAt: reviewed.updatedAt },
        { method: "PATCH" },
      )
    ).status,
    200,
  );
  const finalNote = await (await api(notePath)).json();
  assert.equal(
    (
      await api(
        notePath,
        { updatedAt: finalNote.updatedAt },
        {
          method: "DELETE",
          headers: { Cookie: foreign, "Content-Type": "application/json" },
        },
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await api(
        notePath,
        { updatedAt: finalNote.updatedAt },
        { method: "DELETE" },
      )
    ).status,
    204,
  );
  assert.equal((await api(notePath)).status, 404);
  assert.equal((await api(notePath, changed, { method: "PATCH" })).status, 404);
  console.log(
    "Notes HTTP smoke passed: create/update/category/default title/delete, version validation, stale and concurrent writes, explicit overwrite, auth and owner isolation.",
  );
  console.log(
    "Chat HTTP smoke passed: auth, create/send idempotency, streaming, concurrency, disconnect/partial save, retry, provider failure, owner isolation.",
  );

  if (process.argv.includes("--preview")) {
    const preview = httpServer(async (request, response) => {
      try {
        const upstream = await fetch(base + request.url, {
          method: request.method,
          headers: { ...request.headers, host: new URL(base).host, cookie },
          ...(request.method !== "GET" && request.method !== "HEAD"
            ? { body: Readable.toWeb(request), duplex: "half" }
            : {}),
          redirect: "manual",
        });

        response.writeHead(
          upstream.status,
          Object.fromEntries(
            [...upstream.headers].filter(
              ([key]) => !["content-encoding", "content-length"].includes(key),
            ),
          ),
        );
        if (upstream.body) Readable.fromWeb(upstream.body).pipe(response);
        else response.end();
      } catch {
        response.writeHead(502);
        response.end("Preview unavailable");
      }
    });

    await new Promise((resolve) => preview.listen(3012, "127.0.0.1", resolve));
    console.log(
      "Fixture preview: http://127.0.0.1:3012/chats/new (mock AI; temporary database)",
    );
    // The shared database signal handlers terminate the app and remove its DB.
    await new Promise(() => {});
  }
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  database?.stop();
}
