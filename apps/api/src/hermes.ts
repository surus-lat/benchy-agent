// Client for one org's Hermes API server (apps/agent, on Railway). The Worker
// is its only caller: the browser never sees a Hermes URL, session id or key.

import type { Paper } from "./library";

export type HermesTurn = { reply: string; usage: unknown };
export type WorkspaceFile = { path: string; size: number; modified: number };
export type WorkspaceFileContent = WorkspaceFile & { truncated: boolean; content: string };

export interface HermesClient {
  /** Start a Hermes session; returns its id. */
  createSession(userId: string): Promise<string>;
  /** One synchronous agent turn in an existing session. */
  chat(sessionId: string, userId: string, message: string, speaker: string): Promise<HermesTurn>;
  /** One streaming agent turn: the agent's event stream, to pass through as-is. */
  chatStream(sessionId: string, userId: string, message: string, speaker: string): Promise<Response>;
  /** The latest messages of a session, for recovering a turn whose Worker
   *  died after Hermes answered but before it persisted the reply. */
  sessionMessages(sessionId: string, limit?: number): Promise<HermesSessionMessage[]>;
  /** The org workspace (benchmarks, exams, runs), via the container's /benchy routes. */
  listFiles(): Promise<{ files: WorkspaceFile[]; truncated: boolean }>;
  /** One workspace file, or null if it does not exist. */
  readFile(path: string): Promise<WorkspaceFileContent | null>;
  /** Compile a benchmark.yaml with the engine: ok, or the exact error. */
  validate(path: string): Promise<unknown>;
  /** Every exam row of a benchmark checked against its program. */
  exam(path: string): Promise<unknown>;
  /** The results beyond the score: criteria, topics, papers, each model's answers. */
  analysis(path: string): Promise<unknown>;
  /** The models a benchmark may run. */
  models(): Promise<unknown>;
  /** Write one benchmark text file; refused if it changed after `baseModified`. */
  writeFile(path: string, content: string, baseModified?: number): Promise<WriteResult>;
  /** Grade a rubric benchmark's expert answers with its grader (writes review.json). */
  review(path: string): Promise<unknown>;
  /** Score each question on the fixed quality criteria with its grader (writes quality.json). */
  quality(path: string): Promise<unknown>;
  /** Add a library paper to a benchmark: the container fetches its PDF and keeps the text. */
  addSource(bench: string, paper: Paper): Promise<SourceResult>;
  /** Add a PDF the researcher uploaded to a benchmark. */
  uploadSource(bench: string, filename: string, pdf: ArrayBuffer): Promise<SourceResult>;
  /** Take a paper out of a benchmark (questions that cite it keep the citation). */
  removeSource(bench: string, id: string): Promise<{ ok: boolean }>;
  /** Delete a benchmark: the whole workspace folder and everything it produced. */
  removeBenchmark(bench: string): Promise<{ ok: boolean }>;
  removeQuestion(bench: string, q: number): Promise<{ ok: boolean }>;
  /** Where a benchmark stands in the workspace: no publication, published (frozen), or a reverted draft. */
  publication(bench: string): Promise<PublicationInfo>;
  /** Freeze the benchmark as <bench>/published/vN; its definition stops being editable. */
  publish(bench: string, note: string | null, by: string): Promise<PublishedResult>;
  /** Unlock the working copy again, as a draft based on the published version. */
  revert(bench: string, by: string): Promise<RevertedResult>;
  /** The whole workspace as a .tar.gz, for the daily backup. */
  backup(): Promise<ArrayBuffer>;
  /** A benchmark's last evaluation: each model's run, then the report. */
  evaluation(path: string): Promise<unknown>;
  /** Run a benchmark with these models in the container, then write its report; returns at once.
   *  `graderModel`, when given, is the judge these runs grade with (the org's
   *  config), instead of the benchmark's own scoring.grader. */
  startEvaluation(path: string, models: string[], graderModel?: string): Promise<StartResult>;
  /** (Re)write a benchmark's findings report from the results there are; returns at once. */
  startReport(path: string): Promise<StartResult>;
  /** Embed a query string with the agent's EmbeddingGemma-2 model, returning its 768-d vector. */
  embed(q: string): Promise<number[]>;
}

/** Started; busy (one is already running, its state in `body`); or refused by the engine (why in `body`). */
export type StartResult = { status: "started" | "busy" | "refused"; body: unknown };

/** One message of a Hermes session. The API returns the latest page in
 *  chronological order; tool calls and tool results are messages too, so a
 *  finished answer is an assistant message with no tool_calls. */
export type HermesSessionMessage = {
  id?: number | string;
  role?: string;
  content?: string | null;
  timestamp?: number;
  tool_calls?: unknown[] | null;
};

/** A paper in a benchmark, as the container lists it in <bench>/sources.json.
 *  A library paper lands there with status "reading" while the container is
 *  still fetching and extracting its PDF ("failed" if that did not work);
 *  until then text/pages/chars are not filled in. */
export type Source = {
  id: string;
  origin: "conicet" | "upload";
  title: string;
  authors: string[];
  year: number | null;
  url: string | null;
  pdf_url: string | null;
  file: string;
  pages?: number;
  chars?: number;
  /** "abstract" when there was no PDF or no text in it: only the abstract is kept. */
  text?: "full" | "abstract";
  added: number;
  status?: "reading" | "failed";
  error?: { code: string; message: string };
};

export type SourceResult = { ok: true; source: Source } | { ok: false; error: { code: string; message: string } };

export type WriteResult =
  | { status: "ok"; path: string; modified: number }
  | { status: "conflict"; modified: number }
  | { status: "forbidden" }
  | { status: "too_large" }
  /** The benchmark is published (or the file is inside a published snapshot). */
  | { status: "published" };

/** Where a benchmark stands: never published (state null), published as vN
 *  (its definition is frozen in the workspace), or a draft reverted from vN. */
export type PublicationState = {
  state: "published" | "editing";
  version: number;
  basedOn: number | null;
  updatedAt: number;
  by: string | null;
  note: string | null;
};

export type PublishedVersion = { version: number; publishedAt: number | null; by: string | null; note: string | null; files: number };

export type PublicationInfo =
  | { ok: true; state: PublicationState | null; versions: PublishedVersion[] }
  | { ok: false; error: { code: string; message: string } };

export type PublishedResult =
  | { ok: true; version: number; publishedAt: number; path: string; files: { path: string; size: number; modified: number }[] }
  | { ok: false; error: { code: string; message: string } };

export type RevertedResult =
  | { ok: true; version: number; updatedAt: number; state: "editing" }
  | { ok: false; error: { code: string; message: string } };

export class HermesError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** A turn may read the skills and the papers, write a batch of questions (and
 *  the cultural design), or run a whole benchmark (one model call per exam
 *  row): on a slow model that is well past ten minutes. The lock that guards
 *  the conversation (STALE_TURN_MS) has to outlive it. */
const TURN_TIMEOUT_MS = 25 * 60 * 1000;
const SESSION_TIMEOUT_MS = 90 * 1000;
/** Reading a session to reconcile a dead Worker's turn: never hold a page or
 *  a new turn hostage to a slow agent. */
const RECOVERY_TIMEOUT_MS = 10 * 1000;
/** Fetching a PDF and extracting its text: an upload is still read inside the
 *  request; a library paper only waits for its entry to be claimed. */
const SOURCE_TIMEOUT_MS = 2 * 60 * 1000;

export function hermesClient(baseUrl: string, apiKey: string): HermesClient {
  const root = baseUrl.replace(/\/+$/, "");

  async function call(path: string, userId: string, body: unknown, timeoutMs: number) {
    let res: Response;
    try {
      res = await fetch(root + path, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          // Scopes Hermes's long-term memory per researcher where a memory
          // provider supports it; harmless with the default file memory.
          "x-hermes-session-key": `user:${userId}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new HermesError("agent unreachable", 502);
    }
    if (!res.ok) {
      throw new HermesError(`agent returned ${res.status}`, 502);
    }
    return (await res.json()) as Record<string, any>;
  }

  async function get(path: string, timeoutMs = SESSION_TIMEOUT_MS): Promise<Response> {
    try {
      return await fetch(root + path, {
        headers: { authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new HermesError("agent unreachable", 502);
    }
  }

  async function json(res: Response): Promise<unknown> {
    if (!res.ok) throw new HermesError(`agent returned ${res.status}`, 502);
    return res.json();
  }

  async function started(res: Response): Promise<StartResult> {
    if (res.status === 409) return { status: "busy", body: await res.json() };
    if (res.status === 400) return { status: "refused", body: { ok: false, error: { code: "bad_request", message: "bad request" } } };
    const body = (await json(res)) as { ok?: boolean };
    return { status: body.ok ? "started" : "refused", body };
  }

  async function send(method: string, path: string, init: { body?: BodyInit; type?: string }, timeoutMs: number): Promise<Response> {
    const headers: Record<string, string> = { authorization: `Bearer ${apiKey}` };
    if (init.type) headers["content-type"] = init.type;
    try {
      return await fetch(root + path, { method, headers, body: init.body, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      throw new HermesError(timedOut ? "agent timed out" : "agent unreachable", timedOut ? 504 : 502);
    }
  }

  return {
    async listFiles() {
      const res = await get("/benchy/files");
      if (!res.ok) throw new HermesError(`agent returned ${res.status}`, 502);
      return (await res.json()) as { files: WorkspaceFile[]; truncated: boolean };
    },
    async readFile(path) {
      const res = await get(`/benchy/file?path=${encodeURIComponent(path)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new HermesError(`agent returned ${res.status}`, 502);
      return (await res.json()) as WorkspaceFileContent;
    },
    async validate(path) {
      return json(await get(`/benchy/validate?path=${encodeURIComponent(path)}`));
    },
    async exam(path) {
      return json(await get(`/benchy/exam?path=${encodeURIComponent(path)}`));
    },
    async analysis(path) {
      return json(await get(`/benchy/analysis?path=${encodeURIComponent(path)}`));
    },
    async models() {
      return json(await get("/benchy/models"));
    },
    async writeFile(path, content, baseModified) {
      let res: Response;
      try {
        res = await fetch(root + "/benchy/file", {
          method: "PUT",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({ path, content, base_modified: baseModified }),
          signal: AbortSignal.timeout(SESSION_TIMEOUT_MS),
        });
      } catch {
        throw new HermesError("agent unreachable", 502);
      }
      if (res.status === 409) {
        const body = (await res.json()) as { modified?: number; error?: string };
        // 409 is either "changed since you read it" or "this benchmark is published".
        if (body.error === "published" || body.error === "frozen") return { status: "published" };
        return { status: "conflict", modified: body.modified ?? 0 };
      }
      if (res.status === 403 || res.status === 400) return { status: "forbidden" };
      if (res.status === 413) return { status: "too_large" };
      const body = (await json(res)) as { path: string; modified: number };
      return { status: "ok", ...body };
    },
    async review(path) {
      let res: Response;
      try {
        res = await fetch(root + `/benchy/review?path=${encodeURIComponent(path)}`, {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(TURN_TIMEOUT_MS),
        });
      } catch (err) {
        const timedOut = err instanceof Error && err.name === "TimeoutError";
        throw new HermesError(timedOut ? "agent timed out" : "agent unreachable", timedOut ? 504 : 502);
      }
      return json(res);
    },
    async quality(path) {
      let res: Response;
      try {
        res = await fetch(root + `/benchy/quality?path=${encodeURIComponent(path)}`, {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}` },
          signal: AbortSignal.timeout(TURN_TIMEOUT_MS),
        });
      } catch (err) {
        const timedOut = err instanceof Error && err.name === "TimeoutError";
        throw new HermesError(timedOut ? "agent timed out" : "agent unreachable", timedOut ? 504 : 502);
      }
      return json(res);
    },
    async addSource(bench, paper) {
      const res = await send("POST", "/benchy/sources", { body: JSON.stringify({ bench, paper }), type: "application/json" }, SOURCE_TIMEOUT_MS);
      return (await json(res)) as SourceResult;
    },
    async uploadSource(bench, filename, pdf) {
      const q = `bench=${encodeURIComponent(bench)}&name=${encodeURIComponent(filename)}`;
      const res = await send("POST", `/benchy/sources/upload?${q}`, { body: pdf, type: "application/pdf" }, SOURCE_TIMEOUT_MS);
      return (await json(res)) as SourceResult;
    },
    async removeSource(bench, id) {
      const res = await send("DELETE", `/benchy/sources?bench=${encodeURIComponent(bench)}&id=${encodeURIComponent(id)}`, {}, SESSION_TIMEOUT_MS);
      return (await json(res)) as { ok: boolean };
    },
    async removeBenchmark(bench) {
      const res = await send("DELETE", `/benchy/benchmark?bench=${encodeURIComponent(bench)}`, {}, SESSION_TIMEOUT_MS);
      return (await json(res)) as { ok: boolean };
    },
    async removeQuestion(bench, q) {
      const res = await send(
        "DELETE",
        `/benchy/benchmark/question?bench=${encodeURIComponent(bench)}&q=${q}`,
        {},
        SESSION_TIMEOUT_MS,
      );
      return (await json(res)) as { ok: boolean };
    },
    async publication(bench) {
      const res = await get(`/benchy/publication?bench=${encodeURIComponent(bench)}`);
      return (await res.json()) as PublicationInfo;
    },
    async publish(bench, note, by) {
      // Copying the benchmark into its snapshot is local and quick; the whole
      // workspace is a few megabytes.
      const res = await send(
        "POST",
        `/benchy/publish?bench=${encodeURIComponent(bench)}`,
        { body: JSON.stringify({ note, by }), type: "application/json" },
        SOURCE_TIMEOUT_MS,
      );
      return (await json(res)) as PublishedResult;
    },
    async revert(bench, by) {
      const res = await send(
        "POST",
        `/benchy/revert?bench=${encodeURIComponent(bench)}`,
        { body: JSON.stringify({ by }), type: "application/json" },
        SESSION_TIMEOUT_MS,
      );
      return (await json(res)) as RevertedResult;
    },
    async backup() {
      const res = await send("GET", "/benchy/backup", {}, SOURCE_TIMEOUT_MS);
      if (!res.ok) throw new HermesError(`agent returned ${res.status}`, 502);
      return res.arrayBuffer();
    },
    async evaluation(path) {
      return json(await get(`/benchy/evaluation?path=${encodeURIComponent(path)}`));
    },
    async startEvaluation(path, models, graderModel) {
      // grader_model only when set: no key, and the container keeps the benchmark's own grader.
      const body = graderModel ? { path, models, grader_model: graderModel } : { path, models };
      return started(await send("POST", "/benchy/evaluation", { body: JSON.stringify(body), type: "application/json" }, SESSION_TIMEOUT_MS));
    },
    async startReport(path) {
      return started(await send("POST", `/benchy/report?path=${encodeURIComponent(path)}`, {}, SESSION_TIMEOUT_MS));
    },
    async embed(q) {
      const res = await send("POST", "/benchy/embed", { body: JSON.stringify({ q }), type: "application/json" }, SESSION_TIMEOUT_MS);
      if (!res.ok) throw new HermesError(`agent returned ${res.status}`, 502);
      const data = (await res.json()) as { vector?: number[] };
      if (!Array.isArray(data.vector)) throw new HermesError("agent returned no vector", 502);
      return data.vector;
    },
    async createSession(userId) {
      const data = await call("/api/sessions", userId, {}, SESSION_TIMEOUT_MS);
      const id = data.session?.id ?? data.session_id ?? data.id;
      if (typeof id !== "string") throw new HermesError("agent returned no session id", 502);
      return id;
    },
    async chat(sessionId, userId, message, speaker) {
      const data = await call(
        `/api/sessions/${encodeURIComponent(sessionId)}/chat`,
        userId,
        { message, system_message: speaker },
        TURN_TIMEOUT_MS,
      );
      const reply = data.message?.content;
      if (typeof reply !== "string") throw new HermesError("agent returned no reply", 502);
      return { reply, usage: data.usage ?? null };
    },
    async chatStream(sessionId, userId, message, speaker) {
      let res: Response;
      try {
        res = await fetch(root + `/api/sessions/${encodeURIComponent(sessionId)}/chat/stream`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
            "x-hermes-session-key": `user:${userId}`,
          },
          body: JSON.stringify({ message, system_message: speaker }),
          signal: AbortSignal.timeout(TURN_TIMEOUT_MS),
        });
      } catch (err) {
        const timedOut = err instanceof Error && err.name === "TimeoutError";
        throw new HermesError(timedOut ? "agent timed out" : "agent unreachable", timedOut ? 504 : 502);
      }
      // The body is only handed over once the agent accepted the turn: a
      // refused start is an error here, not an empty stream.
      if (!res.ok) throw new HermesError(`agent returned ${res.status}`, 502);
      return res;
    },
    async sessionMessages(sessionId, limit = 250) {
      const path = `/api/sessions/${encodeURIComponent(sessionId)}/messages?limit=${Math.max(1, Math.min(500, limit))}&order=latest`;
      const res = await get(path, RECOVERY_TIMEOUT_MS);
      // A session can be gone (older container/profile). There is nothing to
      // recover from it; the stale-lock path remains the fallback.
      if (res.status === 404) return [];
      const body = (await json(res)) as { data?: unknown };
      if (!Array.isArray(body.data)) return [];
      return body.data.filter(
        (m): m is HermesSessionMessage => !!m && typeof m === "object" && !Array.isArray(m),
      );
    },
  };
}
