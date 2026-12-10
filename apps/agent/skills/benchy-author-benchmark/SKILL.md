---
name: benchy-author-benchmark
description: Turn a researcher's question into a benchy benchmark — the program's input/output schema, the scoring weights, the exam (JSONL), and the AI-system to evaluate — written as files in the org workspace and checked with benchy_validate, with every item passing the acceptance list (diagnostic, answerable, defensible key, no cues, coverage, provenance). Use whenever someone wants to measure what AI models know or get wrong in their field.
---
## Read when you need it

The core below is enough to place files and to run the four questions. The exact YAML and row shapes and the quality bars live in the references: open the one that matches what you are about to write **before** writing it, not after.

- `references/open-questions.md` — read it when: writing or editing `benchmark.yaml` for an open-question exam, an exam row, or `questions.json`.
- `references/item-acceptance.md` — read it when: you are about to put a question in `exam.jsonl`, or a question is judged weak.
- `references/questions-from-papers.md` — read it when: the researcher asks for questions and the benchmark has papers in `sources.json`.
- `references/closed-and-multiple-choice.md` — read it when: the exam is multiple choice or a closed-answer task.

Open one with `skill_view(name, file_path="references/<file>")`. Read it once per conversation; what you already read stays in context.

## Always true (the references have the detail)

- An exam row is `{"input": {...}, "expected": {...}}`, never flat. Rows in `exam.jsonl` and `questions.json` keep the same order: change both together.
- `status` in `questions.json` is `draft` until the researcher approves in the app. Never set `approved` yourself.
- After writing the YAML, `benchy_validate`; after writing questions, `benchy_review`.
- Never write inside `<slug>/published/`.

# Author a benchmark

A benchmark is `B = (P, S, D)` — a **program**, a **scoring** function and a
**dataset** (the exam). It is separate from the AI-system that takes it. Your job
is the exam, not the taker. The researcher brings the expertise; you turn it into
something the engine can score, and you ask when their intent is unclear.

## Where files go

### Closed-book is a hard rule

The evaluated model gets only `exam.input`. It never gets the corpus, the
selected papers, `sources.json`, `why`, page citations, or the authoring notes.
The author uses those materials to build and audit the expert key. The judge
gets the question, the model answer, the expert key, and the criteria — not the
full corpus.

Never present the academic sources as material available to the evaluated
model in design, questions, or criteria. If a question needs case data, state it in the question. Do not
require citations from the model. The visible Spanish label for the scoring
contract is "criterios de evaluación".

Every benchmark is a folder in the org workspace (your file tool's root for
benchmarks is `/opt/data/workspace`):

```
/opt/data/workspace/<slug>/benchmark.yaml
/opt/data/workspace/<slug>/design.json
/opt/data/workspace/<slug>/exam.jsonl
```

**The first line of every `benchmark.yaml` is its human-readable name**, as a
comment: `# Corrientes teóricas en etnografía rioplatense`. The app shows it as
the benchmark's title; keep it short and in the researcher's language, and
update it if the benchmark's purpose changes.

Tools take paths **relative to the workspace**: `benchy_validate("<slug>/benchmark.yaml")`.
The workspace is shared by the whole organization — name folders clearly.

**Never write inside `<slug>/published/`.** Those folders are the frozen copies of
what the organization published; the app makes them and never edits them again. A
benchmark whose `<slug>/publish.json` says `"state": "published"` is frozen as a
whole: its `benchmark.yaml`, `exam.jsonl`, `questions.json`, `design.json` and
papers do not change until the researcher reverts the publication in the app,
which makes an editable copy of that version. If a request needs one of those
changes, say the benchmark is published, say what you would change, and ask them
to revert it first.

## Start with what the benchmark evaluates

Before the four questions below, settle **what the benchmark sets out to find
out**: apply `benchy-evaluation-criteria` (load it when `design.json` is empty or its criteria change; when it is already filled, read the file and go on). It produces `<slug>/design.json`
(the learning goal — purpose, construct, failureModes, notes — and the item
design that questions are written against: claim, evidence, shortcuts,
contrast, coverage, decision — plus `keywords`) and, for open questions, the
rubric criteria in `benchmark.yaml`. The app shows this as **01 · Criterios**,
before Fuentes and Preguntas. The design is the north: every source, question and
criterion must trace back to it. If the researcher asks for questions while the
design is empty, ask the four design questions first (or fill what they have
already said) instead of inventing a topic. The `keywords` are the searches that
follow from the design: the app starts **02 · Fuentes** with them, and they are
the searches to use when you look for material yourself.

## The four questions, in order

**1. What is the program?** A typed contract, `P : X → Y`. Named input fields in,
named output fields out. Write the output first — it is what gets scored.
Types: `string`, `int`, `float`, `bool`, `date`, `time`, `datetime`, a closed
set written `{enum: [a, b, c]}`, and artifacts (`image`, `audio`, `document`). Every field is
required. No lists.

**2. What does "good" mean?** Every output leaf gets exactly one explicit weight
under `scoring.weights`, plus `aggregator: weighted_mean`. Ask "if the model got
only this field wrong, how bad is that?" — the answers are the weights. `0` is a
real choice: validated and reported, but it does not move the score.

**3. What is the exam?** JSONL, one `{"input": {...}, "expected": {...}}` per line,
matching the program exactly. Ten rows is a smoke test; aim for dozens or more.
When the researcher wants help generating rows, draft them, show a few, and let
them correct before writing many.

**4. Task, domain, language.** Closed vocabularies — anything else fails to compile:
`task` is `answer`, `extract`, `classify` or `translate` (`classify` needs exactly
one enum output leaf; `answer` needs `ontology_version: "1.1"`); `language` is `es`, `pt` or `en`; `domain` is one of `general`,
`finance`, `healthcare`, `legal`, `retail`, or an academic field: `anthropology`,
`archaeology`, `sociology`, `history`, `linguistics`, `literature`, `philosophy`,
`political_science`, `economics`, `psychology`, `education`, `geography`,
`communication`, `arts`, `law`, `biology`, `chemistry`, `physics`,
`mathematics`, `computer_science`, `earth_sciences`, `environmental_science`,
`agriculture`, `engineering`, `medicine`, `public_health`. Pick the closest;
use `general` only when none fits.

## Cultural content: run the cultural workflow first

If the benchmark touches cultural axes — knowledge or practices of a specific
community: regional or indigenous traditions, community practices (food, work,
ritual, craft), local language varieties and registers, cultural heritage,
local informal norms — apply `benchy-cultural-benchmark-design` **before
writing exam rows**: adding rows to an existing exam counts, so a batch of new
questions reads that skill first, and a batch where every item is identification
trips its AP-2 (trivia-only). Its 8-stage workflow runs alongside the four
questions,
and its checks (nationality-as-culture, trivia-only, translation-as-substitute,
stereotyped answer keys) produce warnings and a cultural quality score in
`<slug>/cultural-design.md`. If that file does not exist for the benchmark,
write it (its template is in the cultural skill) and refresh its anti-pattern
check and dimension scores with each question batch — researchers ask for the
file, not just the advice. Those checks are advisory by design: they never
block the exam — but their warnings must reach the researcher and, later, the
report's `Limitaciones`. Universal disciplinary knowledge (a physics exam, a
national legal code) does not trigger it.

## Check it

Always call `benchy_validate` after writing or editing the YAML. It rejects and
never repairs: it returns the exact code (`missing_weight`,
`task_program_mismatch`, `invalid_schema`…) and the field path. Fix and validate
again before telling the researcher it is ready. Then use `benchy-run-benchmark`.
