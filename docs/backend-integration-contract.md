# Benchy backend: integration contract

Written for an engineer or agent building a new backend subsystem (the benchy
engine, or the benchy agent) on top of the identity foundation that already
exists in this repo. It assumes no prior context on this codebase.

Status as of 2026-10-12: **the whole platform is built and deployed** for the
first organization (SURUS). Read "As built" below first — it supersedes the
plan-era sections it names. The rest of this document is the reasoning and
the reference behind it; where the two disagree, "As built" and the code win.

## As built (2026-10-15)

**Stack.** Cloudflare (Pages + Worker `benchy-api` + D1) for the web tier and
every authorization decision; **one Hermes container per organization on
Railway**; **inference on AWS Bedrock only** — Together AI was dropped.

```
browser ──► getbenchy.lat (Pages) ──/api/*──► Worker benchy-api ──► D1 benchy-db
                                                   │  │                (session → user → orgId → orgAgentEndpoints)
                                                   │  └──► D1 benchy-library (CONICET Digital, full-text search)
                                                   ▼  Bearer AGENT_KEY_<ORG>
                         agent-<org>-production.up.railway.app :8080
                           benchy_proxy.py ── /benchy/* (workspace, engine checks, edits, review, papers)
                                 │                  papers: PDF from huggingface.co (UNRN/ri-conicet) → text
                                 └──────────► Hermes API server 127.0.0.1:8642
                                                 ├─ Bedrock (Kimi K3)      the agent's own model
                                                 └─ MCP stdio: benchy_mcp.py ─► benchy engine ─► Bedrock
                                                    (benchy_validate / benchy_run / benchy_review / benchy_models)
                         volume /opt/data: Hermes home, memory, org skills, workspace/
```

| Piece | Where | Notes |
|---|---|---|
| Agent image | `apps/agent/` | Unmodified Hermes v0.21.7, pinned by digest. Configured, not patched. |
| Engine | `surus-lat/benchy` main at a pinned commit (`BENCHY_ENGINE_REF`), installed into Hermes's venv | Exposed only as the MCP server `apps/agent/mcp/benchy_mcp.py`; paths confined to `/opt/data/workspace`. |
| Engine transport | `surus-lat/llm-client` (private) | Vendored as a wheel by `apps/agent/prepare-vendor.sh`; never committed (this repo is public). |
| Core skills | `apps/agent/skills/benchy-*` | Root-owned, read-only in the image (`skills.external_dirs`). `.github/CODEOWNERS` gates the path. They also carry the authoring contract: `benchy-evaluation-criteria` defines `<slug>/design.json` — the learning goal (purpose, construct, failureModes, notes) plus the item design questions are written against (claim, evidence, shortcuts, contrast, coverage, decision) — and the rubric rules; `benchy-author-benchmark` defines the item acceptance list every question passes before it enters `exam.jsonl`. |
| Pinned config | `apps/agent/config.yaml`, `SOUL.md` | Copied over `$HERMES_HOME` on every boot by `rootfs/etc/cont-init.d/03-benchy-setup`. |
| Public port | `apps/agent/proxy/benchy_proxy.py` (s6 longrun) | Only thing on `0.0.0.0`; Hermes listens on loopback. Same bearer key for both. |
| Worker routes | `apps/api/src/conversations.ts`, `hermes.ts` | `/api/conversations*` (`?bench=` and `PATCH {bench}`: a conversation belongs to a benchmark, so it follows the researcher across devices), `/api/workspace/{files,file,validate,exam,analysis}`, `PUT /api/workspace/file`, `POST /api/workspace/review`, `GET/POST /api/workspace/evaluation` and `POST /api/workspace/report` (409 `EVALUATION_RUNNING` while one runs), `POST/DELETE /api/workspace/sources`, `POST /api/workspace/sources/upload`, `GET/POST /api/activity`, `GET/PUT /api/org/judge` and `GET/PUT /api/workspace/judge` (the judge model config: the org's default, each benchmark's override), `/api/models`, `/api/me`, all authenticated. Writes are limited to benchmark text files inside a benchmark folder (never `runs/`), and refused with 409 `CONFLICT` if the file changed after the caller read it. `GET /api/workspace/publication`, `GET /api/workspace/publications`, `POST /api/workspace/publication/publish` and `POST /api/workspace/publication/revert` keep the published state; writes that would change a published benchmark are refused with 409 `PUBLISHED`. |
| Publicación y versiones | `apps/agent/mcp/benchy_publication.py`, proxy `GET /benchy/publication`, `POST /benchy/{publish,revert}` | Publishing copies the benchmark's folder to `<slug>/published/vN/` (temp folder + atomic rename, `.publish.lock` around it), writes `manifest.json` with every file's size and mtime and the version's note, and leaves `<slug>/publish.json` saying `published` / `editing` with `version` and `basedOn`. Same-benchmark writes go through `refuses_write()`, and `benchy_sources` refuses to add, remove or re-store papers for a published benchmark; `list_files` hides `published/` so the app lists benchmarks, not their frozen copies. The Worker mirrors `publish.json` in D1 (`benchPublications` and `benchPublicationVersions`, in the Tables row below), because the workspace itself has no state the app could list. |
| Paper library | `apps/api/src/library.ts`, `apps/api/library/` | D1 `benchy-library`: CONICET Digital's 263k publications from the `UNRN/ri-conicet` dataset (SURUS + CITA-UNRN), plus researchers' BICyT records that are not in the repository (`bicyt.py` → `external.json`, PDFs in the `LIBRARY_FILES` KV namespace; R2 is not enabled on the account), FTS5 over title, authors, subjects and abstract; an author search lists that author's papers first. `GET /api/library/{search,papers/:id,stats,files/*}` for anyone signed in and for each org's agent, which authenticates with its own `AGENT_KEY_<ORG>` (`agent-auth.ts`). Refresh: `uv run --with duckdb apps/api/library/build.py metadata.parquet out.sql [--since <ISO>]`, then `wrangler d1 execute benchy-library --remote --file out.sql` (a full import is ~10,600 statements, under 2 minutes). |
| Results analysis and report | `apps/agent/mcp/benchy_analysis.py`, skill `benchy-report-findings` | From the newest run of each model: criteria met, score by topic and by paper, every answer with its missed criteria. One implementation for the app (`GET /benchy/analysis`) and the agent (`benchy_analysis`). An evaluation runs in the container, not in a chat (`benchy_evaluation.py`, `POST /benchy/evaluation`): the models two at a time, each run the same as the agent's `benchy_run`, then the findings report, which the agent writes in a session of its own (never a researcher's conversation, so it neither waits nor blocks); its state is `<slug>/evaluation.json`, polled by the app, so it survives a reload, and a state left `running` by a restart reads `interrupted`. Rewriting the report keeps the last one as `report.previous.md`. The agent writes `<slug>/report.md`; the app renders it on the SURUS letterhead ("SURUS × <org>") at `/app/b/:slug/informe`, printable to PDF, with result tables built from the analysis. A published benchmark lives at `getbenchy.lat/b/<org>/<benchmark>` (the org's slug). |
| A benchmark's papers | `apps/agent/mcp/benchy_sources.py` | `<slug>/sources.json` plus `<slug>/sources/<id>.md`: metadata, abstract and the PDF's text with `[p. N]` markers (pypdfium2), written by the container when the app adds a library paper (it fetches the open PDF from Hugging Face) or an uploaded PDF. No open PDF, or a scan: the abstract only. Adding a library paper is asynchronous: the entry lands in `sources.json` right away with `status: "reading"`, the proxy answers at once, and a background task fills the entry in (drops `status`, sets `text`/`pages`/`chars`) or leaves it `status: "failed"` with `error {code,message}`; entries still reading after a container restart are swept to failed at proxy startup (`reconcile_reading`), and the agent's `benchy_add_paper` waits for the read since it writes from the text. The app shows the paper from the moment it is clicked, and re-asks the workspace listing every few seconds while a read or a batch is in flight. The agent writes questions from them and cites `<id> p. N` in `questions.json`. |
| Tables | `packages/db` migrations `0002`, `0004`, `0019` | `orgAgentEndpoints`, `conversations` (with `bench`), `conversationMessages`, `activity`: the org's record of who did what on which benchmark (creation, edits, deleted questions, papers, reviews, approvals, evaluations, reports, work with the agent — never what was said to it), shown on the home page. `benchPublications` (one row per benchmark: `published` or `editing`, its version, and the version a working copy grew out of) and `benchPublicationVersions` (one row per published version, with its note, its `manifest.json` and who published it) are what the app reads: the published state lives in the container's files, and these rows mirror it. |
| UI | `apps/web/src/pages/platform/` | `/app`: benchmarks home; `/app/b/:slug/:stage` one benchmark as two windows, A · Interfaz (autoría, revisión, evaluación, publicación) and B · Agente, ⌘J swaps them (`workspace.tsx`, design "Plataforma AB v3"); `/app/biblioteca` the paper library (`library.tsx`), also inside each benchmark as its Papers drawer; `/app/nuevo` a new benchmark without the agent: name, field and language; the app writes `benchmark.yaml` (open questions, a starting three-criterion rubric), an empty `exam.jsonl` and `questions.json` (only if the folder is new: `baseModified: 0`) and opens it in A, with the agent in B as always (`new-bench.tsx`; `?paper=<id>` adds a library paper right after), `/app/cuenta`; `/app/v1/b/:slug/:tab` is the previous tabbed view with its chat with the agent, **deprecated** (2026-10-15) and to be deleted next release (`bench.tsx`); `/app/chat` keeps the first chat + files view. The agent is always optional, in B: no flow starts with it. An exam is "listo" when it compiles and every question has the grader's review of its current text and the researcher's approval. |

**Models.** The agent itself runs on `us.moonshotai.kimi-k3` (only invocable
through that inference profile), which is also the rubric grader. Benchmarks
may name, as `ai-system: {type: model, provider: bedrock, model: …}`, the
models in `CATALOG` (`apps/agent/mcp/benchy_shared.py`), chosen by region so
a field can see how labs from each answer it — Norteamérica:
`nvidia.nemotron-super-3-120b`, `google.gemma-3-27b-it`; Europa:
`mistral.mistral-large-3-675b-instruct`; China: `us.moonshotai.kimi-k3`,
`qwen.qwen3-next-80b-a3b`, `qwen.qwen3-32b-v1:0`, `deepseek.v3.2`,
`zai.glm-5`. One per region is the default selection. Enforced twice:
`BENCHY_MODELS`/`CATALOG` in the MCP server and the IAM policy. Every one was
run through the engine (Bedrock's chat-completions endpoint with structured
output) before being added; the ones left out and why are in the comment
above `CATALOG` (Converse-only models such as Llama 4 and Nova need Converse
support in llm-client; OpenAI's, xAI's and Anthropic's models are not
available to the AWS account, 354918377724). No Latin American model is
served by Bedrock. The judge is configurable: an org picks its default judge
and any benchmark may override it, both chosen from this same catalog (no
free field) and kept in D1 (`orgs.judgeModel`, `benchJudgeOverrides`;
`GET/PUT /api/org/judge`, `GET/PUT /api/workspace/judge`). The Worker resolves
override → org default → the benchmark's own `scoring.grader`, and the choice
travels as `grader_model` on `POST /benchy/evaluation`, judging that
evaluation's runs only.

**Credentials.** One secret per org container for inference:
`AWS_BEARER_TOKEN_BEDROCK`, a long-term Bedrock API key (365 days; rotated 2026-10-12, next due
before 2027-10-12) of IAM user `benchy-agent-bedrock` (rotate with `apps/agent/rotate-bedrock-key.sh`; zero downtime), whose inline policy allows
`bedrock:InvokeModel*` on the four models only, plus
`bedrock:CallWithBearerToken`. botocore (Hermes) and Bedrock's
OpenAI-compatible endpoint (the engine) both accept it. The stdio MCP child
gets a minimal environment, so `config.yaml` passes it explicitly.

**Security posture, verified on a running container.** API key required on
every route (401 otherwise); toolset exactly `file, skills, todo, memory`
plus the `benchy` MCP server — no `terminal`, no `session_search`; core
skill edits fail at the filesystem; `read_file` refuses `/proc/*/environ`;
s6's per-variable environment files (world-readable by default, readable via
`read_file`) are made root-only at boot, and the container refuses to start
if they are not.

**Sign-in.** Magic link (always) plus Google and Microsoft, each enabled only
when its Worker secrets exist (`GOOGLE_CLIENT_ID/SECRET`,
`MICROSOFT_CLIENT_ID/SECRET`); `GET /api/auth-providers` tells the login page
which buttons to show. OAuth redirect URIs:
`https://getbenchy.lat/api/auth/callback/google` and `…/callback/microsoft`.
All three pass the invite gate; account linking joins them on a verified
email. An org may also own an email domain (`orgDomains`: `surus.lat` →
SURUS): any verified address there signs in without an invite and joins that
org; an invite, when there is one, decides the org instead. Microsoft is multi-tenant (`common`), so its unverified `email` claim
is never trusted (nOAuth): see `apps/api/src/social-providers.ts`.

**Conversations.** Per user (a colleague's id is a 404); the org always comes
from the session; turns serialized per conversation by an atomic conditional
UPDATE (409 while one is in flight; a lock older than 15 minutes is
reclaimable); every turn carries the researcher's name as the ephemeral
system message and `X-Hermes-Session-Key: user:<id>`. Messages are returned
in insertion order (`createdAt` is whole seconds). Benchmarks live in the org
workspace on the volume and are visible to every member of the org.

**Known limits, deliberately not solved yet.**
- **Open questions are graded by a model.** The engine's `answer` task
  (ontology 1.1, merged into surus-lat/benchy main) grades each answer against the expert answer with the
  benchmark's rubric; the grader is `scoring.grader`, Kimi K3 on Bedrock —
  unless the org set its own judge or the benchmark overrides it (`grader_model`
  on `POST /benchy/evaluation`; see **Models**). A
  run costs one model call plus two grader calls per question. The app's
  editors expect binary criteria (`levels {0, 1}`) weighted 1–5, one to ten of
  them, which the researcher adds, rewords and removes in A (a new one is named
  after the highest `c<n>`), and per-question notes in `<slug>/questions.json`
  (the engine rejects extra keys in a row), sources included, also editable in A.
  `POST /benchy/review` grades the expert answers themselves into
  `<slug>/review.json`, which records the criteria and their wording: the app
  counts a review only for the rubric it was made with. Deleting a question
  removes its row from both files; reviews follow their text, not their
  position. Nobody has yet checked the grader against a professor. Everything
  the agent can do to an exam can also be done in A: the agent adds, it never
  gates.
- **Publishing a benchmark freezes it, and keeps its results.** Publicar makes a
  verbatim copy of the benchmark's whole folder in `<slug>/published/vN/` (its
  `manifest.json` says what the version held, and the note the researcher wrote)
  and records the version in D1. From then on the definition is locked: writing
  `benchmark.yaml`, `exam.jsonl`, `questions.json`, `design.json` or a paper,
  and deleting a question, are answered 409 `PUBLISHED` by the Worker and refused
  by the container as well; a published version's own files are never written
  (403). Evaluation, `review.json`, `quality.json` and `report.md` keep working,
  so a published benchmark is still run and cited. Revert unlocks the same folder
  and leaves `vN` frozen; the row keeps `basedOn: N`, which is what the app shows
  as "borrador de vN", and the next publish is vN+1. What still has no backend:
  the public board at `/b/<org>/<slug>`, the downloadable package and DOIs.
- **The library is CONICET's open repository plus the BICyT records we add.**
  52% of the repository's records have no open PDF (the agent then has only
  the abstract; researchers can upload the PDF). BICyT records are added by
  hand with `bicyt.py` for now. Search is lexical (FTS5); the dataset's
  embeddings cover too few papers for semantic search yet.
- **Each org's workspace lives on one Railway volume.** Railway's own
  backups need its Pro plan (the workspace is on Hobby), so the Worker backs
  every workspace up itself: a cron at 06:17 UTC asks each agent for
  `GET /benchy/backup` (a .tar.gz of `/opt/data/workspace`) and keeps it 35
  days in the `BACKUPS` KV namespace (`apps/api/src/backup.ts`, restore steps
  there). Hermes's own home (sessions, memory) is not in it. D1 has
  Cloudflare's 30-day point-in-time recovery.
- **Turns are synchronous.** A very long benchmark run could hit the 14-minute
  turn timeout; results still land in `runs/`. Streaming
  (`/chat/stream`) or async runs are the next step if that bites.
- **Users have no name** (magic-link signup collects none); the agent falls
  back to the email.

### Deploying

A push to `main` deploys it (`.github/workflows/deploy.yml`): tests, then
D1 migrations and the Worker if `apps/api` or `packages/` changed, the site if
`apps/web` changed, and the agent image on every `agent-*` service, SURUS
first, if `apps/agent` changed. Run it by hand from the Actions tab
("Deploy", choose a part). Repo secrets: `CLOUDFLARE_API_TOKEN`,
`RAILWAY_TOKEN` (project token, `benchy-agent` / production),
`LLM_CLIENT_DEPLOY_KEY` (read-only deploy key of `surus-lat/llm-client`);
variable `CLOUDFLARE_ACCOUNT_ID`. Do not deploy from a laptop: production
would then run code that is not on `main`.

By hand, only if CI is down:

```bash
pnpm deploy:api && pnpm deploy:web                     # Cloudflare
apps/agent/prepare-vendor.sh                            # once per llm-client bump
cd apps/agent && railway up . --path-as-root --service agent-<org> --detach
```

Railway project `benchy-agent` (workspace "gradiente.sur's Projects").
Railway's builder supports only cache mounts — no secret or bind mounts —
which is why the build needs no secret at all.

### Provisioning a new organization (runbook)

1. `pnpm invite --org "<Name>" --email <first researcher>` — creates the org
   (or insert the `orgs` row first and invite later: the invite reuses it by slug).
   To let a whole email domain in instead, `INSERT INTO orgDomains (domain,
   orgId, createdAt)` with the domain lowercased and without the `@`.
2. Railway service `agent-<slug>` in project `benchy-agent`, with variables
   `API_SERVER_KEY` (`openssl rand -hex 32`), `AWS_BEARER_TOKEN_BEDROCK` (the
   shared scoped key), `PORT=8080`, `BENCHY_ORG=<slug>`; set secrets with
   `railway variable set KEY --stdin`; a volume at `/opt/data` (link the
   service first: `railway service agent-<slug>`, then
   `railway volume add --mount-path /opt/data`; relink `agent-surus` after);
   deploy as above; `railway domain --service agent-<slug> --port 8080`.
   Add `agent-<slug>` to the agent matrix in `.github/workflows/deploy.yml`,
   so every image deploy reaches it.
3. `wrangler secret put AGENT_KEY_<SLUG>` with the same `API_SERVER_KEY`.
4. `INSERT INTO orgAgentEndpoints (orgId, baseUrl, apiKeyRef, createdAt)`
   with the org id, the Railway URL, and `AGENT_KEY_<SLUG>`.

Until step 4, that org's `/app` shows "el agente de tu organización todavía no
está activo" (503 `AGENT_NOT_PROVISIONED`).

Sections below written before this was built and now **superseded** where
they conflict: the Together AI parts of "Runtime topology", the terminal and
toolset details under "How the per-org Hermes is configured" (now the MCP
engine plus `memory`), "Provisioning a new organization", and "Deployment
status (2026-09-18)".

## Running it

```bash
pnpm install                                  # repo root
pnpm --filter @benchy/api db:migrate:local    # apply migrations to local D1
pnpm --filter @benchy/api dev                 # Worker on :8787
pnpm --filter @benchy/web dev                 # frontend on :21707
pnpm --filter @benchy/api test                # Workers suite
pnpm --filter @benchy/api test:scripts        # Node-side suite
```

And one local Hermes instance, so the agent path can be exercised end to end
without Railway (the image is the one you build under `apps/agent/`; see the
per-org configuration section for what it must contain):

```bash
docker build -t benchy-agent apps/agent
docker run --rm -p 8642:8642 \
  -v benchy-dev-org:/opt/data \
  -e API_SERVER_ENABLED=true -e API_SERVER_HOST=0.0.0.0 -e API_SERVER_PORT=8642 \
  -e API_SERVER_KEY=dev-key-change-me \
  -e TOGETHER_API_KEY=... \
  benchy-agent
curl -s -H "Authorization: Bearer dev-key-change-me" http://localhost:8642/v1/toolsets
```

Then point the local Worker at it: `wrangler secret put AGENT_KEY_DEV`
(value `dev-key-change-me`, or add it to `.dev.vars`) and insert an
`orgAgentEndpoints` row for your dev org with `baseUrl =
"http://localhost:8642"` and `apiKeyRef = "AGENT_KEY_DEV"`.


## Where your code goes

Add backend routes to the existing Worker at `apps/api`. Do not stand up a
second Worker unless you have a reason the team has agreed on — one Worker
keeps the session cookie, CORS, and D1 binding in one place.

```
apps/api/src/
  index.ts        Hono app. Mounts auth at /api/auth/*, /health. Add routes here.
  auth.ts         better-auth config. Read it; avoid editing it.
  invite-gate.ts  Invite-only enforcement. Don't touch.
packages/db/src/
  schema.ts       Drizzle schema. Your new tables go here.
packages/db/migrations/  Generated SQL. Committed. Never hand-edit.
apps/agent/              (you create this) the Hermes image: Dockerfile,
  skills/                core benchy skills (source of /opt/benchy/skills)
  config.yaml            pinned Hermes config baked into the image
  entrypoint-pre.sh      boot guards, runs as root before the privilege drop
```

## Authenticating a request

`auth.api.getSession` takes the raw request headers and returns the session or
`null`. The canonical Hono middleware:

```ts
import { createMiddleware } from "hono/factory";
import { auth } from "./auth";

type SessionEnv = {
  Variables: { session: typeof auth.$Infer.Session | null };
};

export const sessionMiddleware = createMiddleware<SessionEnv>(
  async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    c.set("session", session);
    await next();
  },
);
```

Then, on any route that needs a user:

```ts
app.post("/api/runs", sessionMiddleware, async (c) => {
  const session = c.get("session");
  if (!session) return c.json({ error: "unauthorized" }, 401);

  const userId = session.user.id;
  const orgId = (session.user as { orgId?: string | null }).orgId;
  if (!orgId) return c.json({ error: "no organization" }, 403);
  // ...
});
```

Two things to know about that snippet:

- The `orgId` cast is required. `orgId` is a better-auth `additionalFields`
  entry, so it is not in the client's inferred user type.
- `orgId` is declared `input: false` in `auth.ts`. That is a deliberate
  tenant-isolation control: it means a client cannot set its own org through
  better-auth's update-user API. Only server code assigns it, at signup, from
  the invite. Do not add a route that lets a user write their own `orgId`.

## The identity model

- `user.id` — opaque text primary key, better-auth generated. This is the
  stable foreign key for everything you build.
- `user.orgId` — nullable text FK to `orgs.id`. **One org per user**, modeled
  as a plain column, not a join table. In practice it is always set, because
  signup is gated on an invite that carries the org — but it is nullable in
  the schema, so handle null rather than assuming.
- `orgs` — one row per university. Created only by the admin CLI
  (`pnpm invite --org "Stanford" --email someone@stanford.edu`). There is no
  org-creation endpoint and no admin role in the app; the authorization
  boundary is "can run that script with Cloudflare credentials".
- Sign-up needs an invite, or a verified address in a domain the org owns
  (`orgDomains`), and is enforced in `databaseHooks.user.create.before`,
  which covers every creation path including Google OAuth. You do not need to
  re-check invites in your own routes; if a session exists, that user was
  let in.

## Adding tables

Everything you persist should hang off `user.id`, and usually `orgs.id` too.

1. Add your tables to `packages/db/src/schema.ts`, following the existing
   conventions there: text primary keys, **camelCase column names** (they
   match better-auth's field names one-for-one, do not switch to snake_case),
   and `integer("...", { mode: "timestamp" })` for dates — note that is
   **unix seconds, not milliseconds**.
2. `pnpm --filter @benchy/db generate` — drizzle-kit writes a new migration
   under `packages/db/migrations/`. Commit it.
3. `pnpm --filter @benchy/api db:migrate:local` to apply locally.

The full benchmark and run model belongs to the engine spec, which does not
exist yet. The agent needs only this minimum to exist now — a benchmark a
conversation can be *about*:

```ts
export const benchmarks = sqliteTable("benchmarks", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull().references(() => user.id),   // author
  orgId: text("orgId").notNull().references(() => orgs.id),     // read scope
  title: text("title").notNull(),
  // Recommended from day one (see the visibility rule below); not yet a
  // product decision. Filter reads on it if you include it.
  status: text("status", { enum: ["draft", "published"] })
    .notNull()
    .default("draft"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
});
```

Follow the same shape — text id, `userId` for attribution, `orgId` for
scope, unix-second timestamps — for every table you add.

### Visibility rule: org-wide (decided)

**Benchmarks, runs, and datasets are visible to the whole organization**, not
just their author. An org is a university or any other institution.

So the read scope is the org, and the author is attribution:

```ts
// `orgId` is the value resolved by the guard in "Authenticating a request"
// (cast + null check) — `session.user.orgId` alone does not typecheck.

// Reads: scope by org.
.where(eq(benchmarks.orgId, orgId))

// Writes: stamp both.
{ userId: session.user.id, orgId, ... }
```

Store `userId` on every row anyway — you need it for "who made this", for
audit, and for any future per-user view. But no read path should filter on
`userId` alone.

**Every query must be scoped by `orgId`.** There is no row-level security
here; a missing `where orgId = ?` is a cross-tenant leak, and with org-wide
reads that is the only barrier between two universities' data.

One consequence worth deciding on early: org-wide visibility means there is no
private or draft state — a half-finished benchmark is visible to colleagues the
moment it exists. If researchers should be able to work before publishing to
their org, add a `status` (`draft` / `published`) column now and filter on it,
rather than bolting privacy on later.

## The agent is user-specific and conversation-specific

Avoid the word "session" for anything the agent owns — it already means the
login cookie here, and conflating the two causes real bugs. Use
**conversation**.

- A **session** is authentication state: a row in better-auth's `session`
  table, carried by a cookie, rotating and expiring on its own schedule, one
  per browser. It answers only "who is this request from".
- A **conversation** is one chat thread with the agent. A user can have many,
  and starts a new one whenever they want a fresh thread. It outlives any
  login session.

So: **never key conversation state on the session id.** Sessions rotate,
expire, and multiply across devices; a researcher's chat history would scatter
or silently vanish. Key on `user.id`, and give conversations their own ids.

The model the product wants:

- The agent always knows *which user* is asking — from `session.user.id`.
- The agent always knows *which conversation* it is in — from the conversation
  id on the request.
- A new chat is a new conversation row, same user.
- The agent may read that user's other conversations when it needs broader
  context — that is allowed, because it is the same person. It is a
  deliberate product choice, not an accident of the schema.

Shape to follow:

```ts
export const conversations = sqliteTable("conversations", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull().references(() => user.id),
  orgId: text("orgId").notNull().references(() => orgs.id),
  // Set when the chat is about a specific benchmark; null for a general chat.
  benchmarkId: text("benchmarkId").references(() => benchmarks.id),
  // The session id inside the org's Hermes instance that this conversation
  // maps to. Created via Hermes's sessions API when the conversation starts.
  hermesSessionId: text("hermesSessionId"),
  title: text("title"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
});

export const conversationMessages = sqliteTable("conversationMessages", {
  id: text("id").primaryKey(),
  conversationId: text("conversationId")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  role: text("role", {
    enum: ["user", "assistant", "system", "tool"],
  }).notNull(),
  content: text("content").notNull(),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
});
```

Two scoping rules, and they are different on purpose:

- **Conversations are per-user.** Load them with
  `where(eq(conversations.userId, session.user.id))`. One researcher does not
  read a colleague's chats, even inside the same org.
- **The benchmarks the agent reasons over are per-org** (see the visibility
  rule above). The agent acting for user X may read any benchmark belonging to
  X's org — and must never read another org's.

`orgId` is still stamped on `conversations` so that a chat can be traced to an
institution and cleaned up if a user moves or an org is removed. It is not the
read filter for conversations.

Long benchmark runs are a separate problem and do not belong in a request
handler at all: a Worker request's wall-clock budget is far below a real
benchmark. Treat the engine's execution model as its own design decision.

### Which system owns conversation state

This matters more than the hosting question, and it is easy to get wrong,
because Hermes ships its own memory system — sessions, FTS5 session search,
skills, user modeling. Our D1 schema also wants to own conversations. Two
systems both believing they are the source of truth for "what did this user
say" will hurt.

The split:

- **D1 owns the conversation record** — id, owner, org, title, which benchmark
  it is about. This is what the UI lists, and what has to be multi-tenant-safe.
- **Hermes owns its internal working memory** for a conversation, under the
  Hermes `session_id` that the row's `hermesSessionId` points at.
- **Do not try to reconcile the two memory models before launch.**

If that split turns out wrong, you have duplicated a little storage, which is
cheap. The reverse — letting Hermes own the multi-tenant data — puts org
isolation inside a system that was not designed around our org model, which is
not cheap.

## Where the agent runs, and why not the Cloudflare Agents SDK

Cloudflare publishes an Agents SDK (`agents`) — persistent, stateful agents on
Durable Objects. It is a good product and it is **not** the right choice here,
for a reason that is not about quality:

- The Agents SDK is **TypeScript**, running inside Workers on Durable Objects.
- Hermes is **Python** (`requires-python >=3.11,<3.14`, Rust-backed
  transitives like pydantic-core, a Dockerfile and docker-compose).

They are alternatives, not complements. Nothing runs Hermes "inside" the
Agents SDK. Workers' Python support is Pyodide-based and will not run Hermes
either — it needs real wheels, a filesystem, and subprocesses. Choosing the
Agents SDK therefore means rewriting the agent in TypeScript and giving up the
reason Hermes was chosen: its skills system, learning loop, and
provider-agnostic model switching.

The Agents SDK would be the right answer for an agent written from scratch in
TypeScript. That is not this project.

**So: the Worker is the front door; Hermes runs as a container behind it.**
The Worker already owns authentication, D1, and CORS. It authenticates the
request, then calls Hermes over plain HTTP.

### The rule that keeps this reversible

Make the boundary **plain authenticated HTTP from the Worker to Hermes**:
the Worker chooses *which org's instance* to call, addresses *which Hermes
session* in the URL, and carries speaker attribution in a per-turn
`system_message`. Nothing else crosses it. Keep that boundary clean and
*where* Hermes runs stays a deployment decision you can revisit — not an
architecture you are married to.

Concretely, that means: Hermes does not talk to D1 directly, does not read the
session cookie, and does not make authorization decisions. The Worker has
already established who the caller is and which org they belong to; it passes
that down as trusted input. Hermes is a compute service, not a second security
boundary.

### Runtime topology: Cloudflare + Railway + Together AI (superseded: Bedrock only — see "As built")

This is decided. Build against it.

```
Browser (researcher)
  │  ONE origin: https://benchy-agent.pages.dev today,
  │  https://getbenchy.lat once its nameservers point at Cloudflare
  ▼
Cloudflare Pages (apps/web)          serves the SPA; a Pages Function proxies
  │  /api/* → the Worker over a Service Binding (apps/web/functions/api/[[path]].ts)
  ▼
Cloudflare Worker `benchy-api` (apps/api, Hono)   no public URL of its own
  • better-auth: magic link (Google off until real OAuth creds), invite-only
  • D1 `benchy-db`: users, orgs, invites, conversations, benchmarks
  • THE ONLY authorization boundary
  │
  │  server-to-server HTTPS, per-org bearer key, never from the browser
  │  routed to THAT ORG's instance; body carries message + speaker attribution
  ▼
Hermes, one container PER ORGANIZATION (Railway)
  • unmodified Hermes in API-server mode (`hermes gateway`)
  • full skills / memory / learning loop, scoped to the org
  • holds NO authorization logic; Worker picks the org's instance
  │
  │  HTTPS, OpenAI-compatible, Bearer TOGETHER_API_KEY
  ▼
Together AI                          https://api.together.xyz/v1
  (later: AWS Bedrock — see the swap procedure below)
```

Four components, four owners:

| Component | Runs on | Owns | Must never |
|---|---|---|---|
| `apps/web` | Cloudflare Pages (project `benchy-agent`) | UI, `/api/*` proxy function | Call Hermes directly |
| `apps/api` | Cloudflare Worker `benchy-api` (reachable only via that proxy) | Auth, authorization, D1, conversation records | Run agent logic |
| Hermes (one per org) | Railway | The agent loop, org-scoped memory & skills, model calls | Decide who may see what; be reachable by anything but the Worker |
| Together AI | Together | Inference | — |

#### Why Railway and not AWS

The decision criterion was **simplicity**, explicitly not cost.

AWS App Runner is the least-complex AWS container option, and it still costs
you: an ECR repository plus the docker login/tag/push cycle to get an image
into it, an IAM instance role, secrets via plain env vars or Secrets Manager
with another IAM grant, logs in CloudWatch as a separate console with its own
log-group model, and ACM certificate validation for a custom domain. Three or
four AWS subsystems before the first deploy. Railway is: point it at the repo
or Dockerfile, get HTTPS, set env vars in a UI, read logs in the same place,
roll back in one click.

Starting on Together rather than Bedrock removes the one complication Railway
carried — AWS credentials would otherwise have to live in Railway as
long-lived static IAM keys. With Together it is a single API key.

The complexity budget for this project belongs to the core skills, the
per-org image, and the provisioning runbook — not to the host. Pick the host
that disappears.

Cloudflare compute was evaluated and cannot host this at all: Workers have no
process model (Hermes has ~1,391 subprocess call sites), Python Workers are
Pyodide/WebAssembly and cannot load Hermes's Rust-backed wheels
(`pydantic==2.13.4`, `numpy==2.4.3`), and there is no persistent filesystem
for `HERMES_HOME`. Durable Objects, Pages Functions and Workers for Platforms
are all the same runtime. Cloudflare Containers could run it but is in beta
with no SLA. So the agent tier lives off Cloudflare; the web tier stays on it.

#### Together AI configuration in Hermes

Hermes has **no dedicated Together plugin**. It does have a `custom` provider
(`plugins/model-providers/custom/`) for any OpenAI-compatible endpoint, and
Together's API is OpenAI-compatible. So this is configuration, not code. The
keys are the ones Hermes's own Docker guide uses for OpenAI-compatible
endpoints (`website/docs/user-guide/docker.md:677-680`, `model.base_url` also
read at `hermes_cli/runtime_provider.py:47-74`):

```yaml
# in the image's config.yaml
model:
  provider: custom
  default: "<exact Together model id — resolve at build time, see below>"
  base_url: https://api.together.xyz/v1
  api_key: "__TOGETHER_API_KEY__"   # placeholder, templated at boot — read on
```

**The API key has no environment variable of its own.** The `custom`
provider declares `env_vars=()` — "No fixed key — custom endpoint"
(`plugins/model-providers/custom/__init__.py:65`) — so unlike the named
providers it will not pick the key up from the environment; it has to be in
`model.api_key`. Do not bake it into the image. Set `TOGETHER_API_KEY` as a
Railway service variable and have the entrypoint pre-step substitute it into
the profile's `config.yaml` at boot (a one-line `sed` on the placeholder,
into the copy under `$HERMES_HOME`, never into the image layer). Whether
Hermes expands `${VAR}` syntax inside `model.api_key` is **not** verified —
Hermes's docs only show literal values there — so do not rely on it.

- provider: `custom`
- base URL: `https://api.together.xyz/v1`
- API key: `TOGETHER_API_KEY` (Railway variable) → templated into
  `model.api_key` at boot
- model: `model.default`; see the note immediately below

**Model choice (decided): Qwen 3.8, or Kimi K3.** Pick on quality now.
Those are family names, not API strings — resolve the exact Together model id
from Together's model list when you build the image, and put it in the
`model.default` config value / its environment override, never in code.

Be aware of what that defers. Bedrock carries Anthropic, Meta, Mistral and
Amazon models — not Qwen or Kimi. So prompts tuned against these will need
re-tuning when the provider swaps, rather than the swap being a config change.
The team has accepted that knowingly; it is a real future cost, not an
oversight, and whoever does the Bedrock migration should budget prompt work
rather than assuming an afternoon.

If that cost later looks unattractive, the escape hatch is to move to a Llama
or Mistral model on Together first, verify the prompts still behave, and only
then switch provider — turning one risky migration into two safe ones.

Keep model ids in configuration. Never hardcode a model id, a provider name,
or a base URL in agent logic. The whole swap should be reachable by changing
environment variables.

#### The Worker → Hermes call

The Worker authenticates the researcher, then calls that researcher's org's
Hermes. Hermes trusts what the Worker tells it, because the Worker has already
done the work.

- **Transport:** HTTPS, server-to-server only. The browser never calls
  Hermes. Do not expose any instance URL to the frontend.
- **Authentication between them:** a per-org bearer key. Each org's Hermes
  is started with its own `API_SERVER_KEY`; the Worker holds each key as a
  Worker secret and looks up which one to use from the `orgAgentEndpoints`
  table (below). Hermes rejects mismatches in constant time
  (`api_server.py:897-919`). This is the only thing standing between the
  public internet and an org's agent, since Railway services get a public URL
  by default.
- **Payload:** the Worker sends the user's message plus a per-turn
  `system_message` carrying speaker attribution, to the Hermes session that
  the D1 `conversations` row maps to. The org (and therefore the instance) and
  the researcher's identity come from the verified session, never from the
  client's request body.
- **What Hermes must not do:** no session-cookie parsing, no D1
  access, no authorization decisions, no deciding which org a user belongs to.
  It is a compute service, not a second security boundary. If it ever needs to
  know something about the user beyond those fields, the Worker passes it.

- **Response shape (decided): one response, not a stream.** For v1 the Worker
  POSTs, waits for the agent to finish its turn, and returns JSON. No SSE, no
  WebSocket, no chunked proxying. This is the simplest contract that works and
  it is what to build against.

  The cost is latency the UI has to absorb: an agent turn doing tool calls can
  take 10-60 seconds, during which the researcher sees nothing but a pending
  state. Make that pending state good — it is the whole perceived
  responsiveness of the feature.

  If streaming is added later it should be a *separate* endpoint rather than a
  change to this one. Workers proxy streaming responses fine, so the ceiling is
  not a platform limit; keeping the non-streaming path intact just means the
  simple case stays simple.

A consequence worth internalising: Hermes has no notion of *which*
researcher is calling beyond the attribution string the Worker writes, so
anyone holding an org's `API_SERVER_KEY` can read and drive every conversation
in that org and claim to be anyone in it. Treat each org key with the same
care as the auth secret, never let it near the frontend bundle, and rotate it
if a Railway collaborator leaves.

#### Railway service shape

- **One service per organization**, all from one shared image. Not one per
  researcher (the cost model to avoid) and not one for everyone (Hermes is
  single-tenant per instance — see the section below). Cost scales with the
  number of universities, not researchers.
- Deployed from a Dockerfile built on Hermes's own, with benchy's curated
  skills added under `/opt/benchy/skills` and a pinned `config.yaml`.
- A Railway **volume per service**, mounted at `$HERMES_HOME` — `/opt/data`
  in Hermes's image (`Dockerfile:290`). It holds the org's memory,
  self-written skills, and Hermes's SQLite state. D1 remains the
  record of which conversations exist and who owns them; the volume is what
  makes the org's agent get better over time.
- Environment variables per service: `API_SERVER_ENABLED`, `API_SERVER_KEY`
  (fresh per org), `API_SERVER_HOST`, `API_SERVER_PORT`, `TOGETHER_API_KEY`.
  Set them as Railway service variables — Hermes reads `API_SERVER_*` from
  the process environment (`api_server.py:745-750`), so no `.env` file needs
  to exist on the volume.
- Plan: Pro ($20/month minimum usage) for the 99.99% availability target.

#### Swapping Together → Bedrock later

When the AWS requirement becomes concrete:

1. Confirm the target Bedrock model is the counterpart of the Together model
   the prompts were tuned against. If it is not, budget prompt work.
2. Create an IAM principal with `bedrock:InvokeModel` scoped to the specific
   model ARNs — nothing broader.
3. If the service is still on Railway, that means an IAM user and a static
   access key pair in Railway's environment. Rotate on a schedule. If the
   service has moved to AWS App Runner by then, use an instance role instead
   and skip static keys entirely.
4. Switch Hermes's provider from `custom` to `bedrock`
   (`plugins/model-providers/bedrock/`, a first-class provider that
   authenticates through the AWS SDK credential chain).
5. Note that AWS credits typically expire. "In a few months" should not drift
   past the expiry date, or the sponsorship is wasted.

### Hermes is single-tenant per instance — deploy one per organization

An audit of Hermes (https://github.com/NousResearch/hermes-agent — every
`file:line` citation in this document is against commit `2c6e266e8`,
2026-06-19; re-check line numbers if you are on a newer checkout) found that **one Hermes instance cannot safely
serve multiple isolated principals.** Conversations are keyed by session id in
SQLite, but memory, skills, cron, config and the terminal sandbox all root at
a single filesystem home, resolved as ContextVar → `HERMES_HOME` →
`~/.hermes` (`hermes_constants.py:53-108`). Upstream's own answer to multiple
users is one profile per user, each running its own gateway with its own
`API_SERVER_KEY` (`website/docs/user-guide/features/api-server.md`, "Multi-User
Setup with Profiles"; `hermes_cli/profiles.py`).

**Decision: the isolation unit is the organization.** One Hermes container per
university, never one per researcher, never one shared by all. This is a
product decision the team has made explicitly — benchmarks are already
org-visible, so an org-scoped agent memory is consistent with everything else.
It also means **no fork and no stripped-down embedding**: each container runs
the full, unmodified Hermes — skills, memory, learning loop — configured
through its own `.env` and `config.yaml`.

Read the audit findings with that grain in mind. Each was a *per-user* leak
inside one shared home; at org grain most stop being leaks:

- **Memory is shared and goes into every prompt** (`memories/MEMORY.md`,
  `USER.md`, snapshotted per turn — `tools/memory_tool.py:55-57, 150-170`).
  Per org, this is the org's memory. Acceptable. The cost is that Hermes
  models "the user" as a composite of the org's researchers; see "speaker
  attribution" below for the mitigation.
- **Session search spans all messages** (`hermes_state.py:601-624`;
  `search_messages` filters only by source/role, `:3273-3283`). At org grain
  it would let one researcher's agent read a colleague's chats — which
  **conflicts with the per-user conversation rule** above. Resolution: the
  `session_search` toolset is **not** in the API server's pinned toolset, so
  the agent has no tool that crosses conversations. Do not add it back; if
  cross-conversation recall is ever wanted, it must be built on the Worker
  side, filtered by `userId`.
- **Session search can read *other profiles'* databases** via a `profile=`
  argument (`tools/session_search_tool.py:36-40, 134-175`). **Closed by
  topology:** each container holds exactly one profile, so there is nothing
  else on that filesystem to read. Do not co-locate two orgs' homes on one
  disk, or this reopens.
- **Skills are a shared writable directory** (`tools/skills_tool.py:93-94`,
  `skill_manager_tool.py:559-834`). Per org, they are the org's skills and the
  self-improvement loop is the point. See "skills" below for how benchy's
  curated skills coexist with them.
- **The terminal sandbox is one container** for all top-level agents
  (`tools/terminal_tool.py:1002-1034`). Per org this is arbitrary code
  execution shared by an org's researchers — stronger than "can read a
  colleague's benchmark." **Decided: the terminal tool is disabled in every
  org container; see below.**
- **No per-user authorization; single bearer key; `GET /api/sessions` lists
  every session** (`gateway/platforms/api_server.py:750, 1362-1389`). Per
  org: one key per org, held only by the Worker, which is the sole caller and
  already knows which researcher it is acting for. The Worker presents each
  researcher only their own conversations from D1 (conversations are
  per-user; see above). Hermes never sees a browser.

What remains true regardless of grain: Hermes must never be reachable from
anything but the Worker, and the Worker must never let one org's request
reach another org's instance. Both are routing rules, stated concretely below.

### How the per-org Hermes is configured (all configuration, no code)

**HTTP surface.** The API server is a first-class Hermes feature. Set, as
Railway service variables (a profile `.env` works too — same keys):

```
API_SERVER_ENABLED=true
API_SERVER_KEY=<a long random per-org secret>
API_SERVER_HOST=0.0.0.0
API_SERVER_PORT=8642
```

Start with `hermes gateway`. It refuses to start without a key, and checks
`Authorization: Bearer` in constant time (`api_server.py:897-919`). Leave
`API_SERVER_CORS_ORIGINS` unset — no browser ever talks to it.

**The endpoint to use:** `POST /api/sessions/{session_id}/chat` — one
synchronous agent turn, returns
`{"session_id", "message": {"role": "assistant", "content"}, "usage"}`
(`api_server.py:1544-1599`). Create the session first with
`POST /api/sessions` (`api_server.py:4178`), and store the returned Hermes
`session_id` on the D1 `conversations` row as `hermesSessionId`. This
is the non-streaming contract decided above. `POST
/api/sessions/{id}/chat/stream` (SSE) exists for later.

**Speaker attribution within an org.** The chat body has no user field; it
accepts `message` plus an optional ephemeral `system_message` (a.k.a.
`instructions`) applied to that turn only (`api_server.py:1561-1563`). The
Worker passes the researcher's identity there on every turn, e.g.
`"The researcher speaking is Ana Pérez (user_01H…). Address them by name."`
This is how Hermes tells org members apart in the moment.

**Also send `X-Hermes-Session-Key: user:<userId>` on every call.** Hermes
defines this header as "a stable per-channel identifier that scopes long-term
memory," independent of the transcript session id
(`api_server.py:936-960`; `api-server.md`, "Long-term memory scoping"). With
the default file-based memory (`MEMORY.md` / `USER.md`) it changes nothing —
that memory stays org-scoped. But with the Honcho memory provider it derives
a **per-researcher** memory scope inside the org's instance, which is exactly
the "composite user" cost accepted elsewhere in this document — so pass it
from day one, and the fix becomes enabling a provider rather than a
migration. Hermes requires API-key auth for the header, so no caller can
guess into another user's scope. Max 256 chars, no control characters.

**Custom skills (benchy's, plus the org's own).** `config.yaml`:

```yaml
skills:
  external_dirs:
    - /opt/benchy/skills      # baked into the image; read-only
```

Per the config reference: external dirs are read-only, skill creation always
writes to the profile's `~/.hermes/skills/`, and local skills take precedence
on a name collision (`agent/skill_utils.py:416`, `cli-config.yaml.example:578`).
So benchy ships its curated skills (edit benchmark YAML, generate synthetic
datasets, run an eval, …) in the image, updates them by rebuilding the image,
and each org's Hermes still grows its own on top. Do not write benchy's skills
into `~/.hermes/skills/` — that directory is the org's, and an image update
must not clobber it. **Who may change which tier, and how that is enforced,
is the next item — read it; the config-level "read-only" is not sufficient.**

**Core skills: benchy-wide, owner-only (decided).** Two tiers of skills, with
different owners and different enforcement:

| Tier | Lives in | Who can change it | How |
|---|---|---|---|
| **Core benchy skills** — manage a benchmark, edit its YAML, generate synthetic data, run an eval | `/opt/benchy/skills` in the image | **Only the system owner** | Edit the source in this repo, rebuild the image, redeploy every org service |
| **Org skills** — whatever an org's Hermes learns or a researcher asks it to save | `$HERMES_HOME/skills` on the org's volume | That org's Hermes, at its users' direction | Hermes's normal skill creation / self-improvement |

Core skills are identical across every org, and no researcher can alter them
through chat. The org tier is untouched — the learning loop stays fully on.

*Why filesystem permissions, not Hermes config.* The config reference calls
`external_dirs` "read-only", but in source that only means **creation goes
local**. `skill_manager`'s `edit`, `patch`, `delete` and `write_file` resolve a
skill's root across local *and* external dirs (`tools/skill_manager_tool.py:
115-134`, `_containing_skills_root`) and carry no external-dir refusal — if
the process can write the file, the agent can edit a core skill. Hermes's
`pinned` flag is not the answer either: it guards **deletion only** and
explicitly permits edits and patches (`skill_manager_tool.py:211-234`). And
the `file` tool has no path denylist beyond device files
(`tools/file_tools.py:69, 286`). So enforcement has to be at the OS:

1. **In the image:** `COPY --chown=root:root skills/ /opt/benchy/skills/`
   then `chmod -R a-w /opt/benchy/skills && chmod -R a+rX /opt/benchy/skills`
   (directories `0555`, files `0444`).
2. **Run as non-root.** Hermes's own Dockerfile already does this: it creates
   `hermes` (uid 10000) and the entrypoint wrapper drops to it via
   `s6-setuidgid` for every subcommand, `gateway` included
   (`docker/main-wrapper.sh:22`). **Never override the entrypoint or start
   command on Railway** — that is the one way to end up root and void this.
3. **Fail fast at boot** with a tiny pre-start check in the image: exit
   non-zero if `id -u` is `0`, or if `test -w /opt/benchy/skills` succeeds.
   A misconfigured container should refuse to serve, not serve unprotected.
4. `terminal` is already disabled (above). Even if it weren't, uid 10000 has
   no `sudo_password` configured and cannot `chmod` root-owned files.

With that, every write into the core tree — from `skill_manager`, from the
`file` tool, from anything — fails with `EACCES` regardless of how Hermes's
tool logic evolves.

*Protections Hermes gives you for free, verified in source:*

- **Name squatting is refused.** `_create_skill` looks the name up across local
  and external dirs and refuses with "A skill named 'X' already exists at …"
  (`skill_manager_tool.py:559-626`, via `_find_skill`). A researcher cannot
  create a local `benchy-eval` to shadow the core one.
- **Ambiguity is refused, not guessed.** If two skills ever share a bare name
  across tiers, loading by that name errors out with the candidate paths
  (`tools/skills_tool.py:1000-1105`) rather than silently picking one.

*Conventions to adopt:*

- Prefix every core skill `benchy-` and reserve the prefix; it makes the tier
  obvious in listings and in the collision error text.
- Core skills are source in this monorepo (default: `apps/agent/skills/`,
  next to the agent image's Dockerfile), so "only the owner" is enforced by
  the repo — branch protection on `main` and a `CODEOWNERS` entry for that
  path (neither exists yet: the builder adds `.github/CODEOWNERS` when
  creating `apps/agent/`; the owner enables branch protection) — and every
  change is a reviewed commit. Rebuilding the image is the
  only path from source to the containers.
- Rebuild-and-redeploy replaces the core tree wholesale and leaves each org's
  volume untouched, so an image update never clobbers what an org has learned.

*On "global" vs "local" skills — Hermes has no such tier.* The only place
"global" appears in Hermes's skills code is `skills.disabled` — a skill can be
disabled *globally* (every platform) or per platform
(`agent/skill_utils.py:381-388`, `hermes_cli/skills_config.py:5-42`). That is
an on/off scope for a skill name, not a storage location and not an ownership
level. Hermes's actual two storage tiers are the ones above:

- **local** — `~/.hermes/skills/`, "primary, read-write", where creation goes
  (`website/docs/user-guide/features/skills.md:278`) → **the org tier**;
- **external** — `skills.external_dirs` → **the core tier**.

So the mapping is the one already specified, and the direction matters: core
= external, org = local. Do not put core skills in `~/.hermes/skills/` — that
is the writable tier by definition.

The docs also state the in-place-edit behaviour plainly, which is why the
tier alone is precedence and not protection (`skills.md:269`): "Existing
skills are modified where they are found, **including skills under
`external_dirs`**, when the agent uses `skill_manage` actions such as `patch`,
`edit`, `write_file`, `remove_file`, or `delete`." Filesystem permissions
remain the control.

*One residual vector, and its guard.* `skill_manage create` refuses a name
that exists in any tier, but the generic `file` tool has no path denylist
(`tools/file_tools.py:69, 286`). If `file` is in the API server's toolset, a
researcher can ask the agent to write `~/.hermes/skills/benchy-eval/SKILL.md`
directly, bypassing `create`. Result: not a silent replacement — bare-name
loading then hits the ambiguity refusal (`skills_tool.py:1085-1105`) — but the
core skill becomes unloadable by name for that org, and the shadow is loadable
by explicit path. Org-local and self-inflicted, but cheap to prevent:

1. **Reserve the names on the volume.** In the benchy image's entrypoint
   pre-step (runs as root, before the wrapper drops to `hermes`), for every
   core skill name create `$HERMES_HOME/skills/<name>/` as an **empty,
   root-owned, mode `0555`** directory if nothing is there yet. Hermes ignores
   a skill dir with no `SKILL.md`, so it causes no collision — and the agent
   cannot write into it. The core skill names are known at image build time,
   which is exactly the set you control.
2. **Sweep legacy-flat shadows at boot.** Hermes also treats any
   `<name>.md` under the skills tree as a candidate (`skills_tool.py:1075-
   1083`). In the same pre-step, remove any file under `$HERMES_HOME/skills`
   whose stem matches a core skill name, and log it. Combined with the
   `benchy-` prefix, "any `benchy-*` name under the org tier" is the rule.

If the agent builder decides the API server does not need the `file` tool at
all (benchmarks edited through a core skill that calls the Worker's API
rather than local files), the vector disappears and the guards are belt and
braces. Either way, implement both — they cost a few lines.

*What this does not protect, so nobody assumes it does:*

- **The model's compliance.** Permissions protect the file, not whether the
  agent follows it. A researcher can still talk the agent into ignoring a
  core skill's instructions in a given turn. That is a prompt-injection
  surface, not a filesystem one, and it is the same for every agent product.
- **Runtime-loaded copies.** Hermes reads core skills into context; a
  researcher can ask the agent to *show* them. They are instructions, not
  secrets — do not put credentials or anything confidential in a skill.

**Terminal tool — DECIDED: disabled.** Omit `terminal` from the API server's
toolset in the image's `config.yaml`. The agent edits YAML and generates
datasets through its own file and skill tools; it does not get a shell. This
is the same for every org container. If a shell is ever needed, the way back
is the sandbox path below — not `backend: local`.

For the record, the backend is configuration
(`cli-config.yaml.example:169-290`): `local`, `ssh`, `docker`, `singularity`,
`modal`, `daytona`. On Railway, `local` would run researchers' commands inside
the org's own container, and `docker` needs docker-in-docker, which Railway
does not offer. **The only acceptable way to re-enable a shell later** is a
cloud sandbox backend — `terminal: { backend: modal }` or `daytona`, Hermes's
native options, each an optional extra in `pyproject.toml` — and it would have
to be the same for every org container. This is a security posture, not a
per-customer preference.

**Toolsets (verified in source).** The API server resolves its tools from
`platform_toolsets.api_server` in `config.yaml`
(`gateway/platforms/api_server.py:1025, 1044` —
`_get_platform_tools(user_config, "api_server")`). So the image's
`config.yaml` pins:

```yaml
platform_toolsets:
  api_server: [file, skills, todo, web]
  # no terminal (disabled, see above). no session_search (would read across
  # researchers' conversations; conversations are per-user). 'file' REQUIRES
  # the boot guards in "Core skills"; drop it if benchmarks are edited via a
  # core skill that calls the Worker instead of local files.
```

`GET /v1/toolsets` on a running instance returns the toolset surface it is
actually exposing (`api_server.py:1237-1268`) — use it to confirm the pin took
effect before the first org goes live, rather than trusting the file.

**Model provider.** As decided above: the `model:` block under "Together AI
configuration in Hermes" — provider `custom`, base URL
`https://api.together.xyz/v1`, key templated into `model.api_key` at boot
from the `TOGETHER_API_KEY` variable, `model.default` set to the resolved
Together id for Qwen 3.8 or Kimi K3. Identical across all org containers.

### The Worker side: routing a request to the right org's Hermes

Add a table in `packages/db/src/schema.ts`:

```ts
export const orgAgentEndpoints = sqliteTable("orgAgentEndpoints", {
  orgId: text("orgId").primaryKey().references(() => orgs.id),
  baseUrl: text("baseUrl").notNull(),     // e.g. https://stanford-agent.up.railway.app
  apiKeyRef: text("apiKeyRef").notNull(), // name of the Worker secret holding this org's API_SERVER_KEY
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
});
```

Do not store the org's `API_SERVER_KEY` in D1. Store the *name* of a Worker
secret and resolve it at request time, so a D1 read never yields a credential.

**Routes and payloads (browser ↔ Worker).** All under the existing Hono app,
all behind `sessionMiddleware`, all JSON. The frontend never sees a Hermes
URL, session id, or key.

| Method & path | Request body | Response |
|---|---|---|
| `POST /api/conversations` | `{ "benchmarkId"?: string, "title"?: string }` | `201 { "id", "title", "benchmarkId", "createdAt" }` |
| `GET /api/conversations` | — | `200 { "conversations": [{ "id", "title", "benchmarkId", "updatedAt" }] }` (caller's own only) |
| `GET /api/conversations/:id/messages` | — | `200 { "messages": [{ "id", "role", "content", "createdAt" }] }` |
| `POST /api/conversations/:id/turns` | `{ "message": string }` | `200 { "reply": string, "usage": {...} }` · `409` if a turn is already in flight · `503` if the org has no provisioned instance |

`benchmarkId`, when given, must belong to the caller's org — check it, or a
researcher can attach a chat to another university's benchmark id.

**Creating a conversation** (`POST /api/conversations`, authenticated):

1. Resolve the researcher and `orgId` from the session; 401/403 as above.
2. Look up `orgAgentEndpoints` for the org (see step 4 below for the
   not-provisioned case).
3. `POST {baseUrl}/api/sessions` with `Authorization: Bearer <key>` and
   `X-Hermes-Session-Key: user:<userId>`; take `session_id` from the response.
4. Insert the `conversations` row with `userId`, `orgId`, optional
   `benchmarkId`, and `hermesSessionId = session_id`. If the Hermes call
   failed, do not insert — return the error; a conversation without a Hermes
   session is not a valid state.

**Sending a turn** — the request path, in order, every time:

1. `sessionMiddleware` resolves the researcher; 401 if none.
2. Read `orgId` from the session — never from the request body.
3. Load the `conversations` row by id **and** assert `conversation.userId ===
   session.user.id`; 404 otherwise. (Conversations are per-user.)
4. Look up `orgAgentEndpoints` by that `orgId`; resolve its key from the
   Worker secret it names. A missing row means the org has not been
   provisioned — return a clear error, do not fall back to any default
   instance.
5. `POST {baseUrl}/api/sessions/{conversation.hermesSessionId}/chat` with
   `Authorization: Bearer <key>` and `X-Hermes-Session-Key: user:<userId>`,
   body `{ message, system_message: "<speaker attribution>" }`.
6. Persist the user message and the assistant reply to
   `conversationMessages`; return the reply.

Serialize turns per conversation — two concurrent POSTs to one Hermes session
race (`api_server.py` holds no per-session lock). Either reject a second turn
while one is in flight (return 409 to the client) or queue it; do not let two
through.

### Request Access: the public intake (live)

The only unauthenticated route in the API. A university asks to be onboarded
here; the owner approves by minting an invite. It never creates an org or an
invite itself.

- **Table** `accessRequests` — `id, orgName, email (lowercased, unique), name,
  message, status (pending | invited | declined), createdAt`.
- **`POST /api/access-requests`** — body `{ orgName, email, name?, message?,
  turnstileToken }`, zod-validated. Turnstile is verified **server-side in the
  Worker** (`apps/api/src/turnstile.ts`) against
  `challenges.cloudflare.com/turnstile/v0/siteverify`; secret is the Worker
  secret `TURNSTILE_SECRET_KEY`. Responses: `400 INVALID_JSON | INVALID_BODY`,
  `403 TURNSTILE_FAILED`, otherwise **`200 {ok:true}` — always**, including on
  a repeat email (silent no-op), so the endpoint cannot be used to learn who
  has applied.
- **Owner notification** to `OWNER_NOTIFY_EMAIL` (Worker var) on each *new*
  request, best-effort: a failed send never fails the request. It comes from a
  days-old domain and will land in spam for a while, which is why:
- **`pnpm access-requests`** lists pending requests straight from production
  D1 (`--all` for every status). **Approve with `pnpm invite --org "<Org>"
  --email <email>`**, which now also flips the request to `invited`.
- **Turnstile widget** `benchy-agent (getbenchy.lat)`, managed mode, hostnames
  `getbenchy.lat` + `www.getbenchy.lat`. Public site key in
  `apps/web/.env.production`; the form renders the widget explicitly in
  interaction-only mode (`apps/web/src/pages/landing/use-turnstile.ts`), so it
  is invisible unless a challenge is needed. Locally and in tests, Cloudflare's
  documented test pair is used (`.env` / `.dev.vars`), so no real widget is
  needed and the tests hit the real siteverify endpoint.
- **The landing form sends only `email` + `orgName`** (the designed page has
  two inputs); `name` and `message` stay optional in the API for later.
- **Routes:** `/` public landing (rioplatense Spanish, the default) and `/en`
  (English) — one layout, copy in `apps/web/src/pages/landing/copy.ts`, design
  source in `docs/design/landing-page-handoff/`; `/login`, `/accept-invite`
  (sign-in prefilled), `/app` and below behind `AuthGate`. Magic links land on
  `/app`; failures on `/login`. The landing never shows an "Open app" entry —
  the only way in is "Log in", and `/login` redirects to `/app` when a session
  already exists.

Not done, deliberately: Turnstile on the magic-link request itself. The invite
gate already refuses strangers, but anyone can trigger sign-in emails to an
*existing* user's address; a Turnstile check on `/api/auth/sign-in/magic-link`
would close that. Cheap; do it before opening to more orgs.

### Provisioning a new organization

Creating an org now has a second step beyond the invite CLI. Add to the
runbook:

1. `pnpm invite --org "Stanford" --email …` creates the org row (existing).
2. Create the org's Hermes service on Railway from the shared image, with its
   own volume mounted at `/opt/data`, and env vars: `API_SERVER_*` (fresh
   random key) and `TOGETHER_API_KEY`.
3. `wrangler secret put AGENT_KEY_<ORG_SLUG>` with that key.
4. Insert the `orgAgentEndpoints` row (`baseUrl`, `apiKeyRef =
   "AGENT_KEY_<ORG_SLUG>"`).

Do this by hand for the first universities; automate through Railway's CLI /
GraphQL API once the shape is stable. The image is shared across orgs; the
volume and the secrets are what differ.

### What this costs, honestly

- One always-on Python container per university. At five to twenty
  organizations this is a modest, load-independent floor on Railway; it does
  not scale with researcher count. Revisit around thirty orgs — options then
  include a scale-to-zero host for dormant orgs.
- Composite within-org user model with the default memory backend
  (accepted; removable later by enabling the Honcho provider, since the
  Worker already sends a per-user `X-Hermes-Session-Key`).
- A per-org provisioning step (above).
- No shell for the agent (terminal disabled).

## Gotchas that will cost you an afternoon

- `compatibility_flags: ["nodejs_compat"]` is required in `wrangler.jsonc` —
  better-auth uses `AsyncLocalStorage`. It is already set; don't remove it.
- Bindings are read at module scope via `import { env } from "cloudflare:workers"`.
  That is intentional and is the pattern better-auth's own Cloudflare docs use.
- `BETTER_AUTH_SECRET` has an explicit fail-fast guard in `auth.ts`. Keep it.
  Without it, better-auth silently falls back to a **publicly known constant
  secret** whenever the variable is unset, and its own guard only fires when
  `NODE_ENV === "production"`, which is never set in a deployed Worker. That
  would mean forgeable sessions with no error.
- Tests run in the Workers runtime via `@cloudflare/vitest-plugin` (NOT the
  older `@cloudflare/vitest-pool-workers`), with `cloudflareTest`,
  `readD1Migrations`, `applyD1Migrations`, and `exports.default.fetch(...)`.
  vitest is pinned to `^4.1.11` — the plugin peer-requires v4 and vitest 5
  breaks it.
- `apps/api/vitest.config.ts` sets `test.include` to `test/**` on purpose.
  Without it the Workers pool swallows the Node-side `scripts/*.test.ts` files
  and runs them in the wrong runtime.
- `invites.email` must be stored lowercased. The lookup lowercases its input
  but nothing normalizes the column, so a mixed-case invite silently never
  matches and locks the researcher out. The CLI enforces this; any new writer
  must too.
- `benchy.example` throughout the codebase is a stand-in for a domain that has
  not been chosen. It is a valid hostname on purpose — better-auth parses
  `baseURL` at startup and an angle-bracket placeholder crashes the Worker.

## Deployment status (2026-09-18)

Live, single origin **https://getbenchy.lat** (cut over 2026-09-22;
`benchy-agent.pages.dev` now 301s there) — verified end to end through the
public URL: SPA served, `/api/*` proxied to the Worker (`/api/health` is the
external liveness check), and an uninvited magic-link request refused with
`403 NO_PENDING_INVITE`.

Done:
- Cloudflare account **Gradiente Sur** (`625b40d3…`). D1 `benchy-db`
  (`20b0613c-7ce4-4131-9c38-e69c524773e1`, region ENAM) created, bound,
  migrated — 6 app tables live.
- Worker `benchy-api` deployed with secrets `BETTER_AUTH_SECRET` (fresh,
  never recorded), `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (placeholders;
  Google sign-in hidden in the UI). `workers_dev` and preview URLs are off:
  the proxy is the only entry.
- Pages project `benchy-agent`, production branch `main`, deployed from
  `apps/web/dist/public` with the proxy function and `_redirects`.

Done since: nameservers moved to Cloudflare (zone `getbenchy.lat` active),
custom domain attached to the Pages project, `BETTER_AUTH_URL` flipped to
`https://getbenchy.lat`, `pages.dev` → `getbenchy.lat` redirect live.
Email Sending is enabled on `getbenchy.lat` (sender `auth@getbenchy.lat`,
invites from `invites@getbenchy.lat`). The first invite — org `SURUS`,
`francis@surus.lat` — was created and sent on 2026-09-22 via
`pnpm invite`; that run also verified the CLI's `wrangler d1 execute --json`
parsing against real output. That sign-in completed the same day — user row
with `orgId → surus`, invite `accepted`, live session. **Auth is verified end
to end in production.**

Also live since 2026-09-22: the public **Request Access** intake (below) at
`POST /api/access-requests`, Turnstile-gated, with the app moved under `/app`,
and the designed **landing page** at `/` (ES, default) and `/en` (EN),
recreated from the claude.ai/design handoff in React
(`apps/web/src/pages/landing/`).

Preview deployments (`<hash>.benchy-agent.pages.dev`) serve the app but
**cannot complete sign-in**: their origin is not in `trustedOrigins`, so
better-auth rejects the `callbackURL` with `INVALID_CALLBACK_URL`. Test auth
on the production alias.

Everything under "Provisioning a new organization" (Railway, Together, the
first org's Hermes) is still to do.
