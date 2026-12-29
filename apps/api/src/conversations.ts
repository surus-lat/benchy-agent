import { Hono } from "hono";
import { z } from "zod";
import { and, asc, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { schema } from "@benchy/db";
import { HermesError, type HermesClient, type HermesSessionMessage } from "./hermes";
import { semanticScan, type Paper } from "./library";
import { questionHash, firstText } from "./peer-review";

// Browser ↔ Worker routes for talking to the org's agent. Every route is
// authenticated; conversations are per-user (read with userId, never orgId);
// the org comes from the session, never from the request.

type Db = DrizzleD1Database<typeof schema>;

export type CurrentUser = { id: string; name: string; email: string; orgId: string | null };

export type ConversationsDeps = {
  db: Db;
  currentUser: (request: Request) => Promise<CurrentUser | null>;
  /** The org's Hermes, or null when the org has not been provisioned. */
  agentFor: (orgId: string) => Promise<HermesClient | null>;
  /** A paper from the library, to add to a benchmark. */
  paper: (id: number) => Promise<Paper | null>;
  /** The library D1 binding, for inline semantic scan. */
  library: D1Database;
};

/** The container accepts up to 25 MB per request. */
const MAX_PDF_BYTES = 24 * 1024 * 1024;

/** A turn older than this is presumed dead (Worker evicted mid-turn) and its lock
 *  is reclaimable. Always past TURN_TIMEOUT_MS: reclaiming while the turn's HTTP
 *  call is still open would let a second turn race the first on one conversation. */
const STALE_TURN_MS = 26 * 60 * 1000;

/** Clock skew tolerated when matching a Hermes session user message to the
 *  turn that holds the lock. The Worker and the container are separate clocks. */
const CLOCK_SKEW_S = 2;

/** How long a lock with no matching user message in Hermes is left alone. The
 *  Worker writes the user row before calling the agent, so a healthy turn is
 *  visible there almost immediately; two minutes covers a slow hop without
 *  letting a turn that never reached the agent block the conversation. */
const ABANDONED_TURN_MS = 2 * 60 * 1000;

/** The result of reconciling the lock with the agent's own session. */
type TurnRecovery = {
  /** The missing assistant reply was just recovered from Hermes. */
  recovered: boolean;
  /** The lock may be taken over by the caller. True when the answer was
   *  recovered, or when the agent provably never received the turn. */
  resolved: boolean;
  lock: Date | null;
};

/** A benchmark is a top-level workspace folder; the container checks it has a benchmark.yaml. */
const BENCH = /^[^./\\][^/\\]{0,99}$/;

// A published benchmark still takes these: its findings report (rewritten after
// every evaluation) and what its grader grades with. Everything else in its
// folder is its definition, which is what the published version says it is
// until the publication is reverted. The container enforces the same list.
const MUTABLE_WHEN_PUBLISHED = new Set(["report.md", "report.previous.md", "review.json", "quality.json"]);

/** How many files a published version's snapshot kept, from its manifest. */
function countFiles(manifest: string): number {
  try {
    const parsed: unknown = JSON.parse(manifest);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}
const benchSchema = z.string().regex(BENCH);

const createSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  /** The benchmark this conversation is about. ("new" came from the agent-first
   *  benchmark creation, removed 2026-10-15; older rows may still carry it.) */
  bench: benchSchema.optional(),
});
const tagSchema = z.object({ bench: benchSchema });
/** What the app reports itself (the rest is logged where it happens, below). */
const activitySchema = z.object({
  bench: benchSchema,
  kind: z.enum(["create", "delete", "approve", "evaluate", "report"]),
  detail: z.string().trim().min(1).max(300),
});

/** Edits to the same file by the same person within this window are one entry. */
const COALESCE_MS = 15 * 60 * 1000;
const turnSchema = z.object({ message: z.string().trim().min(1).max(20_000) });
/** A judge model id from the agent's catalog (the container checks it against
 *  its catalog when the evaluation starts; the Worker checks shape only), or
 *  null to clear the setting. */
const judgeModelSchema = z.string().trim().min(1).max(100);
/** A hand edit of a benchmark's report: the full markdown (title included),
 *  or null to drop the edit and show the generated report again. */
const reportEditSchema = z.object({
  bench: benchSchema,
  markdown: z.string().trim().min(1).max(100_000).nullable(),
});

/** A source's id in <bench>/sources.json ("conicet-179477", "pdf-…"). */
const SOURCE_ID = /^[a-z0-9-]{1,120}$/;
/** A checklist item's id ("respaldo", "it-4f2a…"): kept when the item is renamed. */
const ITEM_ID = /^[a-z0-9-]{1,40}$/;
/** The org's checklist for validating new material: 1–20 items. */
const checklistSchema = z.object({
  items: z
    .array(z.object({ id: z.string().regex(ITEM_ID).optional(), label: z.string().trim().min(1).max(200) }))
    .min(1)
    .max(20),
});
/** The items a member ticked for one source of a benchmark. */
const sourceValidationSchema = z.object({
  bench: benchSchema,
  sourceId: z.string().regex(SOURCE_ID),
  checked: z.array(z.string().regex(ITEM_ID)).max(50),
});

/** The placeholder checklist every org starts with (the issue's three
 *  examples; the concrete list is still to be defined). Migration 0007 seeded
 *  the orgs that existed at deploy; this covers orgs created after. */
const DEFAULT_CHECKLIST = [
  { id: "respaldo", label: "Respaldo editorial o institucional" },
  { id: "formato", label: "Formato legible: PDF con texto seleccionable" },
  { id: "trazabilidad", label: "Trazabilidad de la fuente: autoría, año y procedencia identificables" },
];

function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Who is speaking, sent to Hermes as the turn's ephemeral system message. */
export function speakerLine(user: CurrentUser): string {
  const who = user.name.trim() || user.email;
  return `The researcher speaking is ${who} (${user.email}, user ${user.id}). Address them by name.`;
}

function titleFrom(message: string): string {
  const line = message.replace(/\s+/g, " ").trim();
  return line.length > 60 ? line.slice(0, 57) + "…" : line;
}

/** A finished answer: Hermes writes assistant messages that carry tool calls
 *  while it works, then a final one with content and no tool calls. */
function isFinalAssistant(m: HermesSessionMessage): boolean {
  return (
    m.role === "assistant" &&
    typeof m.content === "string" &&
    m.content.trim().length > 0 &&
    (!Array.isArray(m.tool_calls) || m.tool_calls.length === 0)
  );
}

/** The reply id derived from the user message it answers. Both the normal
 *  Worker path and the recovery path use it, so if the Worker is merely slow
 *  and finishes after a recovery, its insert is a no-op instead of a duplicate. */
function replyIdFor(userMessageId: string): string {
  return `${userMessageId}_reply`;
}

export function createConversationsApp(deps: ConversationsDeps) {
  const { db } = deps;
  const app = new Hono<{ Variables: { user: CurrentUser & { orgId: string } } }>();

  app.use("/api/library/*", authed);
  app.use("/api/conversations/*", authed);
  app.use("/api/conversations", authed);
  app.use("/api/workspace/*", authed);
  app.use("/api/org/*", authed);
  app.use("/api/models", authed);
  app.use("/api/me", authed);
  app.use("/api/activity", authed);

  async function authed(c: any, next: () => Promise<void>) {
    const user = await deps.currentUser(c.req.raw);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    if (!user.orgId) return c.json({ error: "NO_ORG" }, 403);
    c.set("user", user);
    await next();
  }

  app.post("/api/conversations", async (c) => {
    const user = c.get("user");
    const parsed = createSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);

    const agent = await deps.agentFor(user.orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);

    // No Hermes session, no conversation: that row would be unusable.
    let hermesSessionId: string;
    try {
      hermesSessionId = await agent.createSession(user.id);
    } catch (err) {
      return agentFailure(c, err);
    }

    const now = new Date();
    const row = {
      id: newId("conv_"),
      userId: user.id,
      orgId: user.orgId,
      hermesSessionId,
      title: parsed.data.title ?? null,
      bench: parsed.data.bench ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(schema.conversations).values(row);
    return c.json({ id: row.id, title: row.title, bench: row.bench, createdAt: row.createdAt }, 201);
  });

  // The caller's conversations, newest first; ?bench= narrows to one benchmark's.
  app.get("/api/conversations", async (c) => {
    const user = c.get("user");
    const bench = c.req.query("bench");
    if (bench !== undefined && !BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    const rows = await db
      .select({
        id: schema.conversations.id,
        title: schema.conversations.title,
        bench: schema.conversations.bench,
        updatedAt: schema.conversations.updatedAt,
      })
      .from(schema.conversations)
      .where(
        bench === undefined
          ? eq(schema.conversations.userId, user.id)
          : and(eq(schema.conversations.userId, user.id), eq(schema.conversations.bench, bench)),
      )
      .orderBy(desc(schema.conversations.updatedAt))
      .limit(200);
    return c.json({ conversations: rows });
  });

  // Move a conversation to a benchmark (the one the agent just created from "new").
  app.patch("/api/conversations/:id", async (c) => {
    const user = c.get("user");
    const parsed = tagSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
    const updated = await db
      .update(schema.conversations)
      .set({ bench: parsed.data.bench })
      .where(and(eq(schema.conversations.id, c.req.param("id")), eq(schema.conversations.userId, user.id)))
      .returning({ id: schema.conversations.id });
    if (updated.length === 0) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ id: updated[0].id, bench: parsed.data.bench });
  });

  app.get("/api/conversations/:id/messages", async (c) => {
    const user = c.get("user");
    const conversation = await ownConversation(c.req.param("id"), user.id);
    if (!conversation) return c.json({ error: "NOT_FOUND" }, 404);

    const readMessages = () =>
      db
        .select({
          id: schema.conversationMessages.id,
          role: schema.conversationMessages.role,
          content: schema.conversationMessages.content,
          createdAt: schema.conversationMessages.createdAt,
        })
        .from(schema.conversationMessages)
        .where(eq(schema.conversationMessages.conversationId, conversation.id))
        // Insertion order, not createdAt: timestamps are whole seconds, so a
        // question and its reply often share one and would sort by random id.
        .orderBy(asc(sql`rowid`));

    let messages = await readMessages();

    // The Worker can die after Hermes answered but before it wrote the reply:
    // the browser then sees the user's question with no answer. The lock may
    // still be there (hard kill) or already cleared (timeout/error path), so
    // both shapes need reconciliation. With no lock and a trailing assistant
    // message there is nothing to do, and no agent call is made.
    if (conversation.turnStartedAt || messages[messages.length - 1]?.role === "user") {
      try {
        const agent = await deps.agentFor(user.orgId);
        if (agent) {
          const recovery = await recoverBestEffort(conversation, agent);
          if (recovery.recovered) messages = await readMessages();
          // `resolved` also covers a lock whose turn provably never reached
          // the agent (or whose session is gone). There is no answer to wait
          // for, so a page read releases it instead of leaving the user stuck
          // until STALE_TURN_MS.
          if (recovery.resolved && recovery.lock) {
            await clearRecoveredLock(conversation.id, user.id, recovery.lock);
          }
        }
      } catch (err) {
        // A read must keep working even if the agent cannot be reached. The
        // stale-lock path is still there; the turn is not made worse.
        console.error("turn recovery on read failed", err);
      }
    }
    return c.json({ messages });
  });

  /** The opening both turn routes share: recover a dead Worker's answer, take
   *  the per-conversation lock (a second turn gets the 409), insert the user
   *  message and build the speaker line. */
  async function beginTurn(c: any): Promise<
    | {
        ok: true;
        conversation: NonNullable<Awaited<ReturnType<typeof ownConversation>>>;
        agent: HermesClient;
        user: CurrentUser & { orgId: string };
        message: string;
        userMessageId: string;
        lockAt: Date;
        speaker: string;
      }
    | { ok: false; response: Response }
  > {
    const user = c.get("user");
    const parsed = turnSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return { ok: false, response: c.json({ error: "INVALID_BODY" }, 400) };
    const { message } = parsed.data;

    const conversation = await ownConversation(c.req.param("id"), user.id);
    if (!conversation) return { ok: false, response: c.json({ error: "NOT_FOUND" }, 404) };

    const agent = await deps.agentFor(user.orgId);
    if (!agent) return { ok: false, response: c.json({ error: "AGENT_NOT_PROVISIONED" }, 503) };

    // A previous turn may have finished in Hermes while its Worker died
    // before writing the reply. Recover it first: then the conversation is
    // readable and the lock can be taken over even inside STALE_TURN_MS. This
    // also covers the timeout path, which cleared the lock before dying.
    const recovery = await recoverBestEffort(conversation, agent);

    // Take the per-conversation lock atomically; a second turn gets 409.
    // The extra `turnStartedAt = recovered.lock` arm is a compare-and-swap:
    // it takes over only the exact lock whose answer was just recovered, not
    // a different lock another request installed in the meantime.
    const now = new Date();
    // Keep the replacement lock distinguishable from the old one even when
    // both fall in the same whole second: an old Worker finishing late must
    // not clear this turn's lock with its own conditional UPDATE.
    const lockAt =
      recovery.recovered && recovery.lock && now.getTime() <= recovery.lock.getTime() + 1000
        ? new Date(recovery.lock.getTime() + 1000)
        : now;
    const locked = await db
      .update(schema.conversations)
      .set({ turnStartedAt: lockAt })
      .where(
        and(
          eq(schema.conversations.id, conversation.id),
          eq(schema.conversations.userId, user.id),
          or(
            isNull(schema.conversations.turnStartedAt),
            lt(schema.conversations.turnStartedAt, new Date(now.getTime() - STALE_TURN_MS)),
            recovery.resolved && recovery.lock
              ? eq(schema.conversations.turnStartedAt, recovery.lock)
              : undefined,
          ),
        ),
      )
      .returning({ id: schema.conversations.id });
    if (locked.length === 0) return { ok: false, response: c.json({ error: "TURN_IN_PROGRESS" }, 409) };

    const userMessageId = newId("msg_");
    await db.insert(schema.conversationMessages).values({
      id: userMessageId,
      conversationId: conversation.id,
      role: "user",
      content: message,
      createdAt: lockAt,
    });

    // The agent edits these same files with its own tools, where no HTTP gate
    // reaches: so the turn tells it what is frozen, and why.
    let speaker = speakerLine(user);
    if (conversation.bench && conversation.bench !== "new") {
      const frozen = await publishedLock(user.orgId, conversation.bench);
      if (frozen !== null) {
        speaker +=
          `\n\nThe benchmark ${conversation.bench} is published as v${frozen}. Its definition is frozen: do not edit ` +
          `benchmark.yaml, the exam, the questions or their papers, and never write inside ${conversation.bench}/published/. ` +
          `Running evaluations and rewriting the findings report still work. To change the definition, the researcher has ` +
          `to revert the publication in the app first — ask them if that is what the request needs.`;
      }
    } else {
      // A conversation not tied to one benchmark still edits files in the same
      // workspace: name what is frozen there, so the agent reads it before it tries.
      const published = await db
        .select({ bench: schema.benchPublications.bench, version: schema.benchPublications.version })
        .from(schema.benchPublications)
        .where(and(eq(schema.benchPublications.orgId, user.orgId), eq(schema.benchPublications.state, "published")))
        .orderBy(schema.benchPublications.bench)
        .limit(12);
      if (published.length) {
        speaker +=
          `\n\nPublished in this workspace: ${published.map((p) => `${p.bench} (v${p.version})`).join(", ")}. Their ` +
          `definitions are frozen — do not edit their benchmark.yaml, exam, questions or papers, and never write inside ` +
          `their published/ folders. To change one, the researcher has to revert its publication in the app first.`;
      }
    }
    return { ok: true, conversation, agent, user, message, userMessageId, lockAt, speaker };
  }

  /** Clear only our own lock. If a slow turn was reclaimed or recovered by
   *  another request, that newer lock belongs to somebody else. */
  async function releaseLock(conversationId: string, lockAt: Date) {
    await db
      .update(schema.conversations)
      .set({ turnStartedAt: null })
      .where(and(eq(schema.conversations.id, conversationId), eq(schema.conversations.turnStartedAt, lockAt)));
  }

  app.post("/api/conversations/:id/turns", async (c) => {
    const begin = await beginTurn(c);
    if (!begin.ok) return begin.response;
    const { conversation, agent, user, message, userMessageId, lockAt, speaker } = begin;
    try {
      let turn;
      try {
        turn = await agent.chat(conversation.hermesSessionId, user.id, message, speaker);
      } catch (err) {
        return agentFailure(c, err);
      }

      const repliedAt = new Date();
      await db
        .insert(schema.conversationMessages)
        .values({
          id: replyIdFor(userMessageId),
          conversationId: conversation.id,
          role: "assistant",
          content: turn.reply,
          createdAt: repliedAt,
        })
        // A recovery may have persisted this same answer while the agent's
        // HTTP call was finishing. Same id: one row, whichever path gets there.
        .onConflictDoNothing();
      await db
        .update(schema.conversations)
        .set({ updatedAt: repliedAt, title: conversation.title ?? titleFrom(message) })
        .where(eq(schema.conversations.id, conversation.id));
      // The org sees that someone worked with the agent on a benchmark, never what was said.
      if (conversation.bench && conversation.bench !== "new") {
        await log(user, conversation.bench, "agent", "trabajó con el agente");
      }
      return c.json({ reply: turn.reply, usage: turn.usage });
    } finally {
      await releaseLock(conversation.id, lockAt);
    }
  });

  // The same turn, streamed: the agent's event stream passes through to the
  // browser while it works, and the reply lands in D1 when the stream ends —
  // or is reconciled from the session if the browser left mid-turn.
  app.post("/api/conversations/:id/turns/stream", async (c) => {
    const begin = await beginTurn(c);
    if (!begin.ok) return begin.response;
    const { conversation, agent, user, message, userMessageId, lockAt, speaker } = begin;

    let agentRes: Response;
    try {
      agentRes = await agent.chatStream(conversation.hermesSessionId, user.id, message, speaker);
    } catch (err) {
      await releaseLock(conversation.id, lockAt);
      return agentFailure(c, err);
    }
    if (!agentRes.body) {
      await releaseLock(conversation.id, lockAt);
      return agentFailure(c, new HermesError("agent returned no body", 502));
    }

    let settled = false;
    let accumulated = "";
    let completed: string | null = null;
    let buffer = "";
    const decoder = new TextDecoder();

    const persist = async (reply: string | null) => {
      if (reply) {
        await db
          .insert(schema.conversationMessages)
          .values({
            id: replyIdFor(userMessageId),
            conversationId: conversation.id,
            role: "assistant",
            content: reply,
            createdAt: new Date(),
          })
          .onConflictDoNothing();
        await db
          .update(schema.conversations)
          .set({ updatedAt: new Date(), title: conversation.title ?? titleFrom(message) })
          .where(eq(schema.conversations.id, conversation.id));
        if (conversation.bench && conversation.bench !== "new") {
          await log(user, conversation.bench, "agent", "trabajó con el agente");
        }
        return;
      }
      // Nothing usable in the stream: the session itself still holds the last
      // final answer of this turn, if the agent got that far.
      try {
        const recovery = await recoverCompletedTurn({ ...conversation, turnStartedAt: lockAt }, agent);
        if (recovery.recovered && conversation.bench && conversation.bench !== "new") {
          await log(user, conversation.bench, "agent", "trabajó con el agente");
        }
      } catch {
        // Nothing to recover from; the lock is released either way.
      }
    };

    const finish = async (reply: string | null) => {
      if (settled) return;
      settled = true;
      try {
        await persist(reply);
      } finally {
        await releaseLock(conversation.id, lockAt);
      }
    };

    // Frames are blank-line separated; only the reply-carrying events matter
    // here, everything else rides through untouched.
    const handleFrame = (frame: string) => {
      let event = "";
      const dataLines: string[] = [];
      for (const raw of frame.split("\n")) {
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) return;
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
      } catch {
        return;
      }
      if (event === "assistant.delta" && typeof data.delta === "string") accumulated += data.delta;
      else if (event === "assistant.completed" && typeof data.content === "string") completed = data.content;
    };

    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        controller.enqueue(chunk);
        buffer += decoder.decode(chunk, { stream: true });
        let boundary: number;
        while ((boundary = buffer.search(/\n\n|\r\n\r\n/)) >= 0) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + (buffer.startsWith("\r\n", boundary) ? 4 : 2));
          handleFrame(frame);
        }
      },
      flush() {
        return finish(completed ?? (accumulated.trim() ? accumulated : null));
      },
      cancel() {
        // The browser left mid-stream: keep the session's answer if it has one.
        return finish(null);
      },
    });

    agentRes.body
      .pipeTo(writable)
      .catch(() => {
        // The agent's stream broke mid-turn: best-effort reconcile, release.
        void finish(completed ?? (accumulated.trim() ? accumulated : null));
      });

    return c.newResponse(readable, {
      headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
    });
  });

  // The org's workspace — benchmarks are org-visible, so any member may read.
  app.get("/api/workspace/files", async (c) => {
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      return c.json(await agent.listFiles());
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  app.get("/api/workspace/file", async (c) => {
    const path = c.req.query("path");
    if (!path || path.length > 1000) return c.json({ error: "INVALID_PATH" }, 400);
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const file = await agent.readFile(path);
      return file ? c.json(file) : c.json({ error: "NOT_FOUND" }, 404);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // Engine checks for the app, through the org's container (read-only).
  for (const [route, call] of [
    ["/api/workspace/validate", (a: HermesClient, p: string) => a.validate(p)],
    ["/api/workspace/exam", (a: HermesClient, p: string) => a.exam(p)],
    ["/api/workspace/analysis", (a: HermesClient, p: string) => a.analysis(p)],
  ] as const) {
    app.get(route, async (c) => {
      const path = c.req.query("path");
      if (!path || path.length > 1000) return c.json({ error: "INVALID_PATH" }, 400);
      const agent = await deps.agentFor(c.get("user").orgId);
      if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
      try {
        return c.json(await call(agent, path));
      } catch (err) {
        return agentFailure(c, err);
      }
    });
  }

  // The app's editors write benchmark text files (questions, answers, rubric).
  // Any org member may edit; the container refuses run results and anything
  // that is not a benchmark text file, and a file changed since it was read.
  app.put("/api/workspace/file", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { path?: unknown; content?: unknown; baseModified?: unknown } | null;
    const path = body?.path;
    const content = body?.content;
    const baseModified = body?.baseModified;
    if (typeof path !== "string" || !path || path.length > 1000) return c.json({ error: "INVALID_PATH" }, 400);
    if (typeof content !== "string") return c.json({ error: "INVALID_CONTENT" }, 400);
    if (baseModified !== undefined && typeof baseModified !== "number") return c.json({ error: "INVALID_CONTENT" }, 400);
    // A published version's snapshot is never written, and a published
    // benchmark's definition is not written either: only its report and what its
    // grader grades with. The container refuses the same writes; saying it here
    // keeps the app's editors from losing an edit on the way.
    const [benchFolder, ...sub] = path.split("/");
    if (sub.length >= 2 && sub[0] === "published") return c.json({ error: "FORBIDDEN_PATH" }, 403);
    if (sub.length && !MUTABLE_WHEN_PUBLISHED.has(sub[sub.length - 1])) {
      const frozen = await publishedLock(c.get("user").orgId, benchFolder);
      if (frozen !== null) return c.json({ error: "PUBLISHED", bench: benchFolder, version: frozen }, 409);
    }
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const result = await agent.writeFile(path, content, baseModified);
      if (result.status === "conflict") return c.json({ error: "CONFLICT", modified: result.modified }, 409);
      if (result.status === "published") return c.json({ error: "PUBLISHED", bench: benchFolder }, 409);
      if (result.status === "forbidden") return c.json({ error: "FORBIDDEN_PATH" }, 403);
      if (result.status === "too_large") return c.json({ error: "TOO_LARGE" }, 413);
      const [bench, ...rest] = result.path.split("/");
      await log(c.get("user"), bench, "edit", rest.join("/"));
      return c.json({ path: result.path, modified: result.modified });
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // An evaluation runs in the container, not in a conversation: it never
  // waits for the researcher's chat nor blocks it, and its state outlives the page.
  app.get("/api/workspace/evaluation", async (c) => {
    const path = c.req.query("path");
    if (!path || path.length > 1000) return c.json({ error: "INVALID_PATH" }, 400);
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      return c.json(await agent.evaluation(path));
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  app.post("/api/workspace/evaluation", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { path?: unknown; models?: unknown } | null;
    const path = body?.path;
    const models = body?.models;
    if (typeof path !== "string" || !path || path.length > 1000) return c.json({ error: "INVALID_PATH" }, 400);
    if (!Array.isArray(models) || models.length === 0 || models.length > 20 || !models.every((m) => typeof m === "string" && m && m.length <= 100)) {
      return c.json({ error: "INVALID_BODY" }, 400);
    }
    const user = c.get("user");
    const agent = await deps.agentFor(user.orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    // The judge these runs grade with: the benchmark's override, else the
    // org's default, else nothing — the container keeps the benchmark's own
    // scoring.grader (the system's default).
    const judge = await judgeFor(user.orgId, path.split("/")[0]);
    try {
      const result = await agent.startEvaluation(path, models as string[], judge.effective ?? undefined);
      if (result.status === "busy") return c.json({ ...(result.body as object), error: "EVALUATION_RUNNING" }, 409);
      if (result.status === "started") {
        await log(c.get("user"), path.split("/")[0], "evaluate", `evaluó ${models.length === 1 ? "un modelo" : `${models.length} modelos`}: ${models.join(", ")}`);
      }
      return c.json(result.body);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  app.post("/api/workspace/report", async (c) => {
    const path = c.req.query("path");
    if (!path || path.length > 1000) return c.json({ error: "INVALID_PATH" }, 400);
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const result = await agent.startReport(path);
      if (result.status === "busy") return c.json({ ...(result.body as object), error: "EVALUATION_RUNNING" }, 409);
      if (result.status === "started") await log(c.get("user"), path.split("/")[0], "report", "pidió el informe de hallazgos");
      return c.json(result.body);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // The benchmark's findings report as the platform shows and exports it: the
  // edit made by hand here when there is one (the generated report.md stays
  // intact in the workspace), else the generated one. Any org member may read.
  app.get("/api/workspace/report", async (c) => {
    const bench = c.req.query("bench") ?? "";
    if (!BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    const user = c.get("user");
    const [edit] = await db
      .select({ markdown: schema.benchReportEdits.markdown, updatedAt: schema.benchReportEdits.updatedAt })
      .from(schema.benchReportEdits)
      .where(and(eq(schema.benchReportEdits.orgId, user.orgId), eq(schema.benchReportEdits.bench, bench)))
      .limit(1);
    if (edit) return c.json({ bench, source: "edited", markdown: edit.markdown, updatedAt: edit.updatedAt });
    const agent = await deps.agentFor(user.orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const file = await agent.readFile(`${bench}/report.md`);
      return file
        ? c.json({ bench, source: "generated", markdown: file.content, updatedAt: new Date(file.modified * 1000) })
        : c.json({ bench, source: null, markdown: null, updatedAt: null });
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // The hand edit of a benchmark's report: only the latest one is kept (saving
  // again overwrites; null drops the edit and the generated report shows
  // again). The workspace's report.md is never written from here.
  app.put("/api/workspace/report", async (c) => {
    const user = c.get("user");
    const parsed = reportEditSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
    const { bench, markdown } = parsed.data;
    const where = and(eq(schema.benchReportEdits.orgId, user.orgId), eq(schema.benchReportEdits.bench, bench));
    if (markdown === null) {
      await db.delete(schema.benchReportEdits).where(where);
      await log(user, bench, "edit", "volvió al informe generado");
      return c.json({ bench, source: null, markdown: null, updatedAt: null });
    }
    const updatedAt = new Date();
    await db
      .insert(schema.benchReportEdits)
      .values({ orgId: user.orgId, bench, markdown, updatedAt })
      .onConflictDoUpdate({ target: [schema.benchReportEdits.orgId, schema.benchReportEdits.bench], set: { markdown, updatedAt } });
    await log(user, bench, "edit", "editó el informe a mano");
    return c.json({ bench, source: "edited", markdown, updatedAt });
  });

  app.post("/api/workspace/review", async (c) => {
    const path = c.req.query("path");
    if (!path || path.length > 1000) return c.json({ error: "INVALID_PATH" }, 400);
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const report = await agent.review(path);
      await log(c.get("user"), path.split("/")[0], "review", "revisión del juez de las respuestas expertas");
      return c.json(report);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  app.post("/api/workspace/quality", async (c) => {
    const path = c.req.query("path");
    if (!path || path.length > 1000) return c.json({ error: "INVALID_PATH" }, 400);
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const report = await agent.quality(path);
      await log(c.get("user"), path.split("/")[0], "quality", "midió la calidad de las preguntas");
      return c.json(report);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // A benchmark's papers: the sources the agent writes its questions from.
  // Any org member may add or remove one; the container fetches and keeps the text.
  app.post("/api/workspace/sources", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { bench?: unknown; paperId?: unknown } | null;
    if (typeof body?.bench !== "string" || !BENCH.test(body.bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    if (typeof body.paperId !== "number" || !Number.isSafeInteger(body.paperId)) return c.json({ error: "INVALID_BODY" }, 400);
    // A published benchmark's papers are part of what was published.
    const frozen = await publishedLock(c.get("user").orgId, body.bench);
    if (frozen !== null) return c.json({ error: "PUBLISHED", bench: body.bench, version: frozen }, 409);
    const paper = await deps.paper(body.paperId);
    if (!paper) return c.json({ error: "PAPER_NOT_FOUND" }, 404);
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const result = await agent.addSource(body.bench, paper);
      if (result.ok) {
        await log(c.get("user"), body.bench, "paper", `agregó «${paper.title}»`);
        // A library paper is legitimized by its repository (CONICET / BICyT):
        // no pending validation row — only uploaded PDFs go through the checklist.
      }
      return c.json(result);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  app.post("/api/workspace/sources/upload", async (c) => {
    const bench = c.req.query("bench") ?? "";
    const name = (c.req.query("name") ?? "").trim();
    if (!BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    if (!name || name.length > 200) return c.json({ error: "INVALID_BODY" }, 400);
    const declared = Number(c.req.header("content-length") ?? 0);
    if (declared > MAX_PDF_BYTES) return c.json({ error: "TOO_LARGE" }, 413);
    const pdf = await c.req.arrayBuffer();
    if (pdf.byteLength > MAX_PDF_BYTES) return c.json({ error: "TOO_LARGE" }, 413);
    // The header may follow some junk, within the first 1024 bytes (PDF 1.7, 7.5.2).
    const head = new Uint8Array(pdf, 0, Math.min(1024, pdf.byteLength));
    if (!String.fromCharCode(...head).includes("%PDF-")) return c.json({ error: "NOT_PDF" }, 415);
    const frozen = await publishedLock(c.get("user").orgId, bench);
    if (frozen !== null) return c.json({ error: "PUBLISHED", bench, version: frozen }, 409);
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const result = await agent.uploadSource(bench, name, pdf);
      if (result.ok) {
        const user = c.get("user");
        await log(user, bench, "paper", `subió «${result.source.title}»`);
        await markPending(user.orgId, bench, result.source.id);
      }
      return c.json(result);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  app.delete("/api/workspace/sources", async (c) => {
    const bench = c.req.query("bench") ?? "";
    const id = c.req.query("id") ?? "";
    if (!BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    if (!/^[a-z0-9-]{1,120}$/.test(id)) return c.json({ error: "INVALID_BODY" }, 400);
    const frozen = await publishedLock(c.get("user").orgId, bench);
    if (frozen !== null) return c.json({ error: "PUBLISHED", bench, version: frozen }, 409);
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const result = await agent.removeSource(bench, id);
      if (result.ok) {
        const user = c.get("user");
        await log(user, bench, "paper", `quitó ${id}`);
        await db
          .delete(schema.sourceValidations)
          .where(
            and(
              eq(schema.sourceValidations.orgId, user.orgId),
              eq(schema.sourceValidations.bench, bench),
              eq(schema.sourceValidations.sourceId, id),
            ),
          );
      }
      return c.json(result);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // Delete one question from a benchmark: the agent drops the row from
  // exam.jsonl and reindexes the questions saved in runs/ and review.json so
  // they keep pointing at the right question. Older runs keep scoring only the
  // questions that remain and the app flags them as stale (out of date) until a
  // new run is started.
  app.delete("/api/workspace/benchmark/question", async (c) => {
    const bench = c.req.query("bench") ?? "";
    const q = Number(c.req.query("q"));
    if (!BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    if (!Number.isInteger(q) || q < 1 || q > 10_000) return c.json({ error: "INVALID_BODY" }, 400);
    const user = c.get("user");
    const frozen = await publishedLock(user.orgId, bench);
    if (frozen !== null) return c.json({ error: "PUBLISHED", bench, version: frozen }, 409);
    const agent = await deps.agentFor(user.orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const result = await agent.removeQuestion(bench, q);
      if (result.ok) await log(user, bench, "exam", `eliminó la pregunta ${q}`);
      return c.json(result);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // Delete a benchmark: the agent removes its workspace folder (exam, sources,
  // runs, report) and the Worker drops the org's rows about it. Deleting is
  // permanent — the app asks for confirmation before calling this.
  app.delete("/api/workspace/benchmark", async (c) => {
    const bench = c.req.query("bench") ?? "";
    if (!BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    const user = c.get("user");
    const agent = await deps.agentFor(user.orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const result = await agent.removeBenchmark(bench);
      if (result.ok) {
        await db
          .delete(schema.sourceValidations)
          .where(and(eq(schema.sourceValidations.orgId, user.orgId), eq(schema.sourceValidations.bench, bench)));
        await db
          .delete(schema.benchReportEdits)
          .where(and(eq(schema.benchReportEdits.orgId, user.orgId), eq(schema.benchReportEdits.bench, bench)));
        await db
          .delete(schema.benchJudgeOverrides)
          .where(and(eq(schema.benchJudgeOverrides.orgId, user.orgId), eq(schema.benchJudgeOverrides.bench, bench)));
        // Its publication goes with it: the folder held the published copies.
        await db
          .delete(schema.benchPublications)
          .where(and(eq(schema.benchPublications.orgId, user.orgId), eq(schema.benchPublications.bench, bench)));
        await db
          .delete(schema.benchPublicationVersions)
          .where(and(eq(schema.benchPublicationVersions.orgId, user.orgId), eq(schema.benchPublicationVersions.bench, bench)));
        await log(user, bench, "delete", `eliminó el benchmark ${bench}`);
      }
      return c.json(result);
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // Publication. Publishing freezes a benchmark: the container keeps an
  // immutable copy of it in <bench>/published/vN and marks the workspace copy as
  // that version, and this org's row says the same, so the editors and the
  // benchmark list know it without reading the workspace. While the row says
  // "published", the definition — benchmark.yaml, the exam, the questions' notes
  // and design, the papers — is locked; running evaluations and rewriting the
  // findings report still work. Reverting changes nothing that was published:
  // vN stays exactly as it was and the workspace copy becomes an editable draft
  // tied to it (`basedOn`), so the researcher always knows which is the last
  // published version and the next publish is vN+1.
  app.get("/api/workspace/publication", async (c) => {
    const bench = c.req.query("bench") ?? "";
    if (!BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    const orgId = c.get("user").orgId;
    const where = and(eq(schema.benchPublications.orgId, orgId), eq(schema.benchPublications.bench, bench));
    const [row] = await db.select().from(schema.benchPublications).where(where).limit(1);
    const versions = await db
      .select({
        version: schema.benchPublicationVersions.version,
        note: schema.benchPublicationVersions.note,
        publishedAt: schema.benchPublicationVersions.publishedAt,
        userName: schema.benchPublicationVersions.userName,
        manifest: schema.benchPublicationVersions.manifest,
      })
      .from(schema.benchPublicationVersions)
      .where(
        and(
          eq(schema.benchPublicationVersions.orgId, orgId),
          eq(schema.benchPublicationVersions.bench, bench),
        ),
      )
      .orderBy(desc(schema.benchPublicationVersions.version))
      .limit(50);
    return c.json({
      bench,
      state: row?.state ?? "draft",
      version: row?.version ?? 0,
      basedOn: row?.basedOn ?? null,
      at: row?.updatedAt ?? null,
      by: row?.userName ?? null,
      versions: versions.map((v) => ({
        version: v.version,
        note: v.note,
        at: v.publishedAt,
        by: v.userName,
        // The snapshot's file count, from the manifest the container returned.
        files: countFiles(v.manifest),
      })),
    });
  });

  // Where every benchmark of the org stands, for the list: one row each, no versions.
  app.get("/api/workspace/publications", async (c) => {
    const rows = await db
      .select({
        bench: schema.benchPublications.bench,
        state: schema.benchPublications.state,
        version: schema.benchPublications.version,
        basedOn: schema.benchPublications.basedOn,
        updatedAt: schema.benchPublications.updatedAt,
      })
      .from(schema.benchPublications)
      .where(eq(schema.benchPublications.orgId, c.get("user").orgId))
      .limit(500);
    return c.json({ publications: rows });
  });

  app.post("/api/workspace/publication/publish", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { bench?: unknown; note?: unknown } | null;
    if (typeof body?.bench !== "string" || !BENCH.test(body.bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    if (body.note !== undefined && (typeof body.note !== "string" || body.note.length > 500)) return c.json({ error: "INVALID_BODY" }, 400);
    const bench = body.bench;
    const note = typeof body.note === "string" ? body.note.trim() || null : null;
    const user = c.get("user");
    const agent = await deps.agentFor(user.orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    // The container's copy is the record: it is taken from the workspace files
    // themselves, at the moment of publishing, and nothing edits them again.
    try {
      const result = await agent.publish(bench, note, user.name);
      if (!result.ok) return c.json(result);
      const [before] = await db
        .select({ basedOn: schema.benchPublications.basedOn })
        .from(schema.benchPublications)
        .where(and(eq(schema.benchPublications.orgId, user.orgId), eq(schema.benchPublications.bench, bench)))
        .limit(1);
      const publishedAt = new Date(result.publishedAt * 1000);
      await db
        .insert(schema.benchPublicationVersions)
        .values({
          orgId: user.orgId,
          bench,
          version: result.version,
          note,
          manifest: JSON.stringify(result.files),
          publishedAt,
          userId: user.id,
          userName: user.name,
        })
        .onConflictDoUpdate({
          target: [schema.benchPublicationVersions.orgId, schema.benchPublicationVersions.bench, schema.benchPublicationVersions.version],
          set: { note, manifest: JSON.stringify(result.files), publishedAt, userId: user.id, userName: user.name },
        });
      await setPublication(user, bench, "published", result.version, before?.basedOn ?? null);
      await log(user, bench, "publish", `publicó la versión ${result.version}`);
      return c.json({ ok: true, version: result.version, at: publishedAt, files: result.files.length });
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  app.post("/api/workspace/publication/revert", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { bench?: unknown } | null;
    if (typeof body?.bench !== "string" || !BENCH.test(body.bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    const bench = body.bench;
    const user = c.get("user");
    const agent = await deps.agentFor(user.orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const result = await agent.revert(bench, user.name);
      if (!result.ok) return c.json(result);
      // The published version keeps its row and its files; only the working copy
      // unlocks, and it keeps pointing at the version it grew out of.
      await setPublication(user, bench, "editing", result.version, result.version);
      await log(user, bench, "publish", `revirtió la publicación v${result.version} y sigue editando`);
      return c.json({ ok: true, state: "editing", version: result.version });
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // The validation state of a benchmark's sources, newest edits last. A source
  // without a row predates this feature: it counts as validated
  // (grandfathered) — the app shows it as such.
  app.get("/api/workspace/sources/validation", async (c) => {
    const bench = c.req.query("bench") ?? "";
    if (!BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    const rows = await db
      .select()
      .from(schema.sourceValidations)
      .where(and(eq(schema.sourceValidations.orgId, c.get("user").orgId), eq(schema.sourceValidations.bench, bench)));
    return c.json({ validations: rows.map(validationOut) });
  });

  // Ticks of the org's checklist for one source. The source is validated the
  // moment every item of the current checklist is ticked (who and when are
  // kept); once validated it stays validated — unticking later, or editing the
  // checklist after, does not take it back.
  app.put("/api/workspace/sources/validation", async (c) => {
    const user = c.get("user");
    const parsed = sourceValidationSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
    const { bench, sourceId } = parsed.data;
    const items = await checklistFor(user.orgId);
    const known = new Set(items.map((i) => i.id));
    const checked = [...new Set(parsed.data.checked.filter((id) => known.has(id)))];
    const done = items.every((i) => checked.includes(i.id));
    const now = new Date();
    const where = and(
      eq(schema.sourceValidations.orgId, user.orgId),
      eq(schema.sourceValidations.bench, bench),
      eq(schema.sourceValidations.sourceId, sourceId),
    );
    const [existing] = await db.select().from(schema.sourceValidations).where(where).limit(1);
    const firstTime = !existing?.validatedAt && done;
    const row = {
      orgId: user.orgId,
      bench,
      sourceId,
      checked: JSON.stringify(checked),
      validatedAt: existing?.validatedAt ?? (done ? now : null),
      validatedBy: existing?.validatedBy ?? (firstTime ? user.id : null),
      validatedByName: existing?.validatedByName ?? (firstTime ? user.name.trim() || user.email : null),
      updatedAt: now,
    };
    await db
      .insert(schema.sourceValidations)
      .values(row)
      .onConflictDoUpdate({
        target: [schema.sourceValidations.orgId, schema.sourceValidations.bench, schema.sourceValidations.sourceId],
        set: {
          checked: row.checked,
          validatedAt: row.validatedAt,
          validatedBy: row.validatedBy,
          validatedByName: row.validatedByName,
          updatedAt: row.updatedAt,
        },
      });
    return c.json({ validation: validationOut(row) });
  });

  // The org's record of its work: who did what on which benchmark, newest first.
  app.get("/api/activity", async (c) => {
    const user = c.get("user");
    const bench = c.req.query("bench");
    if (bench !== undefined && !BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    const limit = Math.min(Math.max(Number.parseInt(c.req.query("limit") ?? "50", 10) || 50, 1), 200);
    const rows = await db
      .select({
        id: schema.activity.id,
        who: schema.activity.who,
        userId: schema.activity.userId,
        bench: schema.activity.bench,
        kind: schema.activity.kind,
        detail: schema.activity.detail,
        createdAt: schema.activity.createdAt,
      })
      .from(schema.activity)
      .where(
        bench === undefined
          ? eq(schema.activity.orgId, user.orgId)
          : and(eq(schema.activity.orgId, user.orgId), eq(schema.activity.bench, bench)),
      )
      .orderBy(desc(schema.activity.createdAt))
      .limit(limit);
    return c.json({ activity: rows });
  });

  // What only the app knows happened (an approval, an evaluation or a report it asked for).
  app.post("/api/activity", async (c) => {
    const parsed = activitySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
    await log(c.get("user"), parsed.data.bench, parsed.data.kind, parsed.data.detail);
    return c.json({ ok: true }, 201);
  });

  // Semantic search in the library: embed the query through the org's agent,
  // then POST the vector to the library's /api/library/semantic endpoint
  // (handled by the Worker's library app directly — not through this app).
  // This convenience route lets the web UI do semantic search in one call.
  app.post("/api/library/semantic-search", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { q?: unknown; k?: unknown; pdf?: unknown } | null;
    const q = typeof body?.q === "string" ? body.q.trim() : "";
    if (!q) return c.json({ error: "EMPTY_QUERY" }, 400);
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      const vector = await agent.embed(q);
      const k = Math.max(1, Math.min(Number(body?.k) || 20, 100));
      const pdfOnly = body?.pdf === true || body?.pdf === 1;
      // Inline cosine scan — no subrequest, avoids Cloudflare 522 timeout.
      return c.json(await semanticScan(deps.library, vector, k, pdfOnly));
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  app.get("/api/models", async (c) => {
    const agent = await deps.agentFor(c.get("user").orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);
    try {
      return c.json(await agent.models());
    } catch (err) {
      return agentFailure(c, err);
    }
  });

  // The judge model an evaluation grades with. The org's default lives on its
  // row; a benchmark may override it (the override wins); with neither, the
  // benchmark's own scoring.grader judges (the system's default). Any member
  // may read and change both, like the rest of the org's workspace.
  app.get("/api/org/judge", async (c) => {
    const user = c.get("user");
    const [org] = await db
      .select({ judgeModel: schema.orgs.judgeModel })
      .from(schema.orgs)
      .where(eq(schema.orgs.id, user.orgId))
      .limit(1);
    return c.json({ judgeModel: org?.judgeModel ?? null });
  });

  app.put("/api/org/judge", async (c) => {
    const user = c.get("user");
    const parsed = z
      .object({ judgeModel: judgeModelSchema.nullable() })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
    await db.update(schema.orgs).set({ judgeModel: parsed.data.judgeModel }).where(eq(schema.orgs.id, user.orgId));
    return c.json({ judgeModel: parsed.data.judgeModel });
  });


  /** Relative luminance (WCAG). Rejects colors too close to white or too dark. */
  function hexLuminance(hex: string): number {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const srgb = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * srgb(r) + 0.7152 * srgb(g) + 0.0722 * srgb(b);
  }

  // The org's visual identity (issue #5): an accent color and a tagline that
  // reports and publications co-brand with. Either may be null (back to the
  // platform default). Hex only, so the value can never smuggle CSS.
  app.patch("/api/org/branding", async (c) => {
    const user = c.get("user");
    const parsed = z
      .object({
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
        colorSecondary: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
        tagline: z.string().trim().max(120).nullable(),
        logoUrl: z.string().regex(/^https?:\/\//).max(2048).nullable().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
    // Reject colors with extreme luminance (illegible on white paper)
    for (const hex of [parsed.data.color, parsed.data.colorSecondary].filter(Boolean) as string[]) {
      const lum = hexLuminance(hex);
      if (lum > 0.85 || lum < 0.03) return c.json({ error: "COLOR_LOW_CONTRAST", message: "Elegí un color con suficiente contraste sobre blanco." }, 400);
    }
    await db
      .update(schema.orgs)
      .set({ brandColor: parsed.data.color, brandColorSecondary: parsed.data.colorSecondary ?? undefined, brandTagline: parsed.data.tagline, brandLogoUrl: parsed.data.logoUrl ?? undefined })
      .where(eq(schema.orgs.id, user.orgId));
    await log(user, "", "org", parsed.data.color || parsed.data.tagline ? "actualizó la identidad visual de la organización" : "quitó la identidad visual de la organización");
    return c.json({ color: parsed.data.color, colorSecondary: parsed.data.colorSecondary ?? null, tagline: parsed.data.tagline, logoUrl: parsed.data.logoUrl ?? null });
  });

  // One benchmark's judge config: its override, the org's default, and which
  // of them the next evaluation runs with (source: "override" | "org" | "system").
  app.get("/api/workspace/judge", async (c) => {
    const bench = c.req.query("bench") ?? "";
    if (!BENCH.test(bench)) return c.json({ error: "INVALID_BENCH" }, 400);
    return c.json(await judgeFor(c.get("user").orgId, bench));
  });

  app.put("/api/workspace/judge", async (c) => {
    const user = c.get("user");
    const parsed = z
      .object({ bench: benchSchema, judgeModel: judgeModelSchema.nullable() })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
    const { bench, judgeModel } = parsed.data;
    const where = and(eq(schema.benchJudgeOverrides.orgId, user.orgId), eq(schema.benchJudgeOverrides.bench, bench));
    if (judgeModel === null) {
      // No row: the org's default applies again.
      await db.delete(schema.benchJudgeOverrides).where(where);
    } else {
      await db
        .insert(schema.benchJudgeOverrides)
        .values({ orgId: user.orgId, bench, judgeModel, updatedAt: new Date() })
        .onConflictDoUpdate({ target: [schema.benchJudgeOverrides.orgId, schema.benchJudgeOverrides.bench], set: { judgeModel, updatedAt: new Date() } });
    }
    return c.json(await judgeFor(user.orgId, bench));
  });

  // The org's checklist for validating new material before it can be a source.
  // Any member may read or edit it; only the latest version is kept (no
  // history), and editing it never re-validates material that already passed.
  app.get("/api/org/source-checklist", async (c) => {
    return c.json({ items: await checklistFor(c.get("user").orgId) });
  });

  app.put("/api/org/source-checklist", async (c) => {
    const user = c.get("user");
    const parsed = checklistSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "INVALID_BODY" }, 400);
    const ids = parsed.data.items.flatMap((i) => (i.id ? [i.id] : []));
    if (new Set(ids).size !== ids.length) return c.json({ error: "INVALID_BODY" }, 400);
    const now = new Date();
    const items = parsed.data.items.map((it, i) => ({
      orgId: user.orgId,
      id: it.id ?? newId("it-"),
      label: it.label,
      position: i,
      createdAt: now,
    }));
    await db.delete(schema.sourceChecklistItems).where(eq(schema.sourceChecklistItems.orgId, user.orgId));
    await db.insert(schema.sourceChecklistItems).values(items);
    return c.json({ items: items.map((it) => ({ id: it.id, label: it.label })) });
  });

  // Benchmark authorship: who created each benchmark, from the activity record.
  app.get("/api/workspace/authors", async (c) => {
    const user = c.get("user");
    const rows = await db
      .select({
        bench: schema.activity.bench,
        who: schema.activity.who,
        createdAt: schema.activity.createdAt,
      })
      .from(schema.activity)
      .where(
        and(
          eq(schema.activity.orgId, user.orgId),
          eq(schema.activity.kind, "create"),
        ),
      )
      .orderBy(asc(schema.activity.createdAt));
    const authors: Record<string, { name: string; createdAt: string }> = {};
    for (const r of rows) {
      if (r.bench && !authors[r.bench]) {
        authors[r.bench] = {
          name: r.who,
          createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : new Date(r.createdAt as any).toISOString(),
        };
      }
    }
    return c.json({ authors });
  });

  // Backfill question authors for existing benchmarks: for each benchmark,
  // attribute all questions to the 'create' activity's user; if none, to 'Agente'.
  app.post("/api/workspace/authors/backfill", async (c) => {
    const user = c.get("user");
    const agent = await deps.agentFor(user.orgId);
    if (!agent) return c.json({ error: "AGENT_NOT_PROVISIONED" }, 503);

    // All 'create' activities for this org, keyed by bench.
    const creates = await db
      .select({
        bench: schema.activity.bench,
        userId: schema.activity.userId,
        who: schema.activity.who,
      })
      .from(schema.activity)
      .where(
        and(
          eq(schema.activity.orgId, user.orgId),
          eq(schema.activity.kind, "create"),
        ),
      );
    const creatorByBench = new Map<string, { userId: string | null; who: string }>();
    for (const row of creates) {
      if (row.bench && !creatorByBench.has(row.bench)) {
        creatorByBench.set(row.bench, { userId: row.userId, who: row.who });
      }
    }

    let listing: { files: { path: string }[] };
    try {
      listing = await agent.listFiles();
    } catch (err) {
      return agentFailure(c, err);
    }
    const benches = [...new Set(
      listing.files
        .map((f: { path: string }) => f.path.split("/"))
        .filter((parts: string[]) => parts.length === 2 && parts[1] === "benchmark.yaml" && BENCH.test(parts[0]))
        .map((parts: string[]) => parts[0]),
    )];

    let inserted = 0;
    for (const bench of benches) {
      let examResult: unknown;
      try {
        examResult = await agent.exam(`${bench}/benchmark.yaml`);
      } catch {
        continue;
      }
      const exam = examResult as { ok?: boolean; rows?: { input?: unknown; expected?: unknown; status?: string }[] };
      if (!exam || exam.ok !== true || !Array.isArray(exam.rows)) continue;

      const creator = creatorByBench.get(bench);
      let q = 0;
      for (const row of exam.rows) {
        q += 1;
        if (!row || row.status !== "valid") continue;
        const text = firstText(row.input).trim();
        if (!text) continue;
        const hash = await questionHash(text);
        const userName = creator?.who ?? "Agente";
        const userId = creator?.userId ?? null;
        try {
          await db
            .insert(schema.questionAuthors)
            .values({
              orgId: user.orgId,
              bench,
              q,
              qHash: hash,
              userId,
              userName,
              createdAt: new Date(),
            })
            .onConflictDoNothing();
          inserted += 1;
        } catch {
          // skip duplicates
        }
      }
    }
    return c.json({ ok: true, inserted });
  });

  // Who is signed in, and their organization's display name.
  app.get("/api/me", async (c) => {
    const user = c.get("user");
    const [org] = await db
      .select({
        id: schema.orgs.id,
        name: schema.orgs.name,
        slug: schema.orgs.slug,
        brandColor: schema.orgs.brandColor,
        brandColorSecondary: schema.orgs.brandColorSecondary,
        brandTagline: schema.orgs.brandTagline,
        brandLogoUrl: schema.orgs.brandLogoUrl,
      })
      .from(schema.orgs)
      .where(eq(schema.orgs.id, user.orgId))
      .limit(1);
    return c.json({ user: { id: user.id, name: user.name, email: user.email }, org: org ?? null });
  });

    /** Where a benchmark's publication stands: the one row per benchmark, written
   *  by publishing and by reverting, and read by every gate below. */
  async function setPublication(
    user: CurrentUser & { orgId: string },
    bench: string,
    state: "published" | "editing",
    version: number,
    basedOn: number | null,
  ) {
    const updatedAt = new Date();
    await db
      .insert(schema.benchPublications)
      .values({ orgId: user.orgId, bench, state, version, basedOn, updatedAt, userId: user.id, userName: user.name })
      .onConflictDoUpdate({
        target: [schema.benchPublications.orgId, schema.benchPublications.bench],
        set: { state, version, basedOn, updatedAt, userId: user.id, userName: user.name },
      });
  }

  /** The answer a write to a published benchmark's definition gets: the container
   *  keeps its copy frozen, so the app says so too instead of losing the edit. */
  async function publishedLock(orgId: string, bench: string) {
    const [row] = await db
      .select({ state: schema.benchPublications.state, version: schema.benchPublications.version })
      .from(schema.benchPublications)
      .where(and(eq(schema.benchPublications.orgId, orgId), eq(schema.benchPublications.bench, bench)))
      .limit(1);
    return row?.state === "published" ? row.version : null;
  }

  /** One entry in the org's record; the same edit within COALESCE_MS only moves its time. */
  async function log(user: CurrentUser & { orgId: string }, bench: string, kind: string, detail: string) {
    const now = new Date();
    if (kind === "edit" || kind === "agent") {
      const touched = await db
        .update(schema.activity)
        .set({ createdAt: now })
        .where(
          and(
            eq(schema.activity.orgId, user.orgId),
            eq(schema.activity.userId, user.id),
            eq(schema.activity.bench, bench),
            eq(schema.activity.kind, kind),
            eq(schema.activity.detail, detail),
            gt(schema.activity.createdAt, new Date(now.getTime() - COALESCE_MS)),
          ),
        )
        .returning({ id: schema.activity.id });
      if (touched.length) return;
    }
    await db.insert(schema.activity).values({
      id: newId("act_"),
      orgId: user.orgId,
      userId: user.id,
      who: user.name.trim() || user.email,
      bench,
      kind,
      detail,
      createdAt: now,
    });
  }

  async function ownConversation(id: string, userId: string) {
    const [row] = await db
      .select()
      .from(schema.conversations)
      .where(and(eq(schema.conversations.id, id), eq(schema.conversations.userId, userId)))
      .limit(1);
    return row ?? null;
  }

  async function recoverBestEffort(
    conversation: NonNullable<Awaited<ReturnType<typeof ownConversation>>>,
    agent: HermesClient,
  ): Promise<TurnRecovery> {
    try {
      return await recoverCompletedTurn(conversation, agent);
    } catch (err) {
      // The lock logic below still applies; recovery is a bonus, never a
      // reason to make a working read or turn fail.
      console.error("turn recovery failed", err);
      return { recovered: false, resolved: false, lock: conversation.turnStartedAt };
    }
  }

  /**
   * If the Worker died after Hermes answered, the answer is still in the
   * session but not in D1. Find the pending user turn in the latest session
   * page, take the final assistant message before the next user, and persist
   * it with the deterministic reply id. Matching the user text AND requiring
   * it to have arrived after the lock (or, when a failed Worker already
   * cleared the lock, after the D1 user row) is what prevents an older
   * identical prompt from being mistaken for the current one.
   */
  async function recoverCompletedTurn(
    conversation: NonNullable<Awaited<ReturnType<typeof ownConversation>>>,
    agent: HermesClient,
  ): Promise<TurnRecovery> {
    const lock = conversation.turnStartedAt;
    const lastTwo = await db
      .select({
        id: schema.conversationMessages.id,
        role: schema.conversationMessages.role,
        content: schema.conversationMessages.content,
        createdAt: schema.conversationMessages.createdAt,
      })
      .from(schema.conversationMessages)
      .where(eq(schema.conversationMessages.conversationId, conversation.id))
      .orderBy(desc(sql`rowid`))
      .limit(2);
    const last = lastTwo[0];
    if (lock && last?.role === "assistant") {
      // A previous recovery already persisted this exact deterministic reply;
      // only its lock clear may have been lost. Do not re-read the session.
      const parent = lastTwo[1];
      if (
        lockIsAbandoned(lock) &&
        parent?.role === "user" &&
        last.id === replyIdFor(parent.id) &&
        last.createdAt.getTime() >= lock.getTime() - CLOCK_SKEW_S * 1000
      ) {
        return { recovered: true, resolved: true, lock };
      }
      // No user row follows the assistant: either this reply belongs to the
      // previous turn or the Worker died between taking the lock and writing
      // the current one. Only the old-lock case is safe to take over.
      return { recovered: false, resolved: lockIsAbandoned(lock), lock };
    }
    if (!last || last.role !== "user") {
      return {
        recovered: false,
        resolved: lock ? lockIsAbandoned(lock) : false,
        lock,
      };
    }

    // With no lock, the D1 user row is the only reference for when this turn
    // started. A Worker that timed out clears the lock but the agent may still
    // finish; the row stays as the anchor for recovering that answer.
    const reference = lock ?? last.createdAt;
    const referenceSeconds = reference.getTime() / 1000 - CLOCK_SKEW_S;

    // Ask for the largest page the API allows. If it comes back full we cannot
    // prove the current user message is absent, so the caller stays on the
    // stale-lock fallback instead of racing a turn with a long tool history.
    const sessionMessages = await agent.sessionMessages(conversation.hermesSessionId, 500);
    const completePage = sessionMessages.length < 500;

    // Newest matching user message: a repeated prompt must not resolve to the
    // previous occurrence, which may have an answer while this turn is running.
    let userIndex = -1;
    for (let i = sessionMessages.length - 1; i >= 0; i--) {
      const m = sessionMessages[i];
      if (m.role !== "user" || typeof m.timestamp !== "number" || m.timestamp < referenceSeconds) continue;
      const content = typeof m.content === "string" ? m.content : "";
      if (content === last.content || content.endsWith(last.content)) {
        userIndex = i;
        break;
      }
    }
    if (userIndex < 0) {
      // No user message reached Hermes after this reference. If the page is
      // complete and the lock is old enough, the turn never reached the agent
      // (or its session is gone) and may be retried without waiting 26 min.
      return {
        recovered: false,
        resolved: lock ? completePage && lockIsAbandoned(lock) : false,
        lock,
      };
    }

    // Only the answer to THIS turn: stop at the next user message. A final
    // assistant message is the last one with no tool calls before that.
    let reply: HermesSessionMessage | null = null;
    for (let i = userIndex + 1; i < sessionMessages.length; i++) {
      const m = sessionMessages[i];
      if (m.role === "user") break;
      // The answer has to belong to this reference, not to an identical
      // earlier prompt that happened to finish just before it.
      if (
        isFinalAssistant(m) &&
        typeof m.timestamp === "number" &&
        m.timestamp >= referenceSeconds
      ) {
        reply = m;
      }
    }
    // The user message is in Hermes, so the turn did reach the agent. No
    // final answer yet means it is still running: never steal this lock.
    if (!reply) return { recovered: false, resolved: false, lock };

    const repliedAt =
      typeof reply.timestamp === "number" && Number.isFinite(reply.timestamp)
        ? new Date(reply.timestamp * 1000)
        : new Date();
    await db
      .insert(schema.conversationMessages)
      .values({
        id: replyIdFor(last.id),
        conversationId: conversation.id,
        role: "assistant",
        content: reply.content as string,
        createdAt: repliedAt,
      })
      .onConflictDoNothing();
    await db
      .update(schema.conversations)
      .set({ updatedAt: repliedAt, title: conversation.title ?? titleFrom(last.content) })
      .where(eq(schema.conversations.id, conversation.id));
    return { recovered: true, resolved: lock !== null, lock };
  }

  function lockIsAbandoned(lock: Date): boolean {
    return Date.now() - lock.getTime() >= ABANDONED_TURN_MS;
  }

  /** Release only the lock we proved finished; never a newer one installed by
   *  another request since it was read. */
  async function clearRecoveredLock(conversationId: string, userId: string, lock: Date) {
    await db
      .update(schema.conversations)
      .set({ turnStartedAt: null })
      .where(
        and(
          eq(schema.conversations.id, conversationId),
          eq(schema.conversations.userId, userId),
          eq(schema.conversations.turnStartedAt, lock),
        ),
      );
  }

  /** The judge for one benchmark's next evaluation, always within the caller's
   *  org: the benchmark's override, else the org's default, else null — the
   *  benchmark's own scoring.grader ("system"). */
  async function judgeFor(orgId: string, bench: string) {
    const [override] = await db
      .select({ judgeModel: schema.benchJudgeOverrides.judgeModel })
      .from(schema.benchJudgeOverrides)
      .where(and(eq(schema.benchJudgeOverrides.orgId, orgId), eq(schema.benchJudgeOverrides.bench, bench)))
      .limit(1);
    const [org] = await db.select({ judgeModel: schema.orgs.judgeModel }).from(schema.orgs).where(eq(schema.orgs.id, orgId)).limit(1);
    const orgDefault = org?.judgeModel ?? null;
    if (override) return { override: override.judgeModel, orgDefault, effective: override.judgeModel, source: "override" as const };
    if (orgDefault) return { override: null, orgDefault, effective: orgDefault, source: "org" as const };
    return { override: null, orgDefault, effective: null, source: "system" as const };
  }

  /** The org's checklist, materializing the placeholder one on first read
   *  (orgs created after migration 0007 seeded theirs). */
  async function checklistFor(orgId: string) {
    const existing = await db
      .select({ id: schema.sourceChecklistItems.id, label: schema.sourceChecklistItems.label })
      .from(schema.sourceChecklistItems)
      .where(eq(schema.sourceChecklistItems.orgId, orgId))
      .orderBy(asc(schema.sourceChecklistItems.position));
    if (existing.length) return existing;
    const now = new Date();
    await db
      .insert(schema.sourceChecklistItems)
      .values(DEFAULT_CHECKLIST.map((it, i) => ({ orgId, id: it.id, label: it.label, position: i, createdAt: now })))
      .onConflictDoNothing();
    return DEFAULT_CHECKLIST.map((it) => ({ id: it.id, label: it.label }));
  }

  /** An uploaded PDF starts pending: it passes the org's checklist before the
   *  agent writes questions from it (a library paper is legitimized by its
   *  repository and never gets a row). Re-adding one that was removed starts
   *  it over. */
  async function markPending(orgId: string, bench: string, sourceId: string) {
    const now = new Date();
    await db
      .insert(schema.sourceValidations)
      .values({ orgId, bench, sourceId, checked: "[]", validatedAt: null, validatedBy: null, validatedByName: null, updatedAt: now })
      .onConflictDoUpdate({
        target: [schema.sourceValidations.orgId, schema.sourceValidations.bench, schema.sourceValidations.sourceId],
        set: { checked: "[]", validatedAt: null, validatedBy: null, validatedByName: null, updatedAt: now },
      });
  }

  function validationOut(r: typeof schema.sourceValidations.$inferSelect) {
    let checked: string[] = [];
    try {
      const v = JSON.parse(r.checked) as unknown;
      if (Array.isArray(v)) checked = v.filter((x): x is string => typeof x === "string");
    } catch {
      // Our own writes are JSON; a corrupted row reads as nothing ticked.
    }
    return { sourceId: r.sourceId, checked, validatedAt: r.validatedAt, validatedByName: r.validatedByName };
  }

  function agentFailure(c: any, err: unknown) {
    if (err instanceof HermesError) {
      console.error(`agent call failed: ${err.message}`);
      return c.json({ error: err.status === 504 ? "AGENT_TIMEOUT" : "AGENT_UNAVAILABLE" }, err.status);
    }
    throw err;
  }

  return app;
}
