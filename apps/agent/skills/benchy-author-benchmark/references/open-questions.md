## Open questions: the `answer` task with a rubric (the default for exams)

Most university exams are open questions whose answers a professor grades
against criteria. That is the `answer` task: input `question: string`, output
`answer: string`, and the `answer` field scored by a **rubric** that a grader
model applies to every answer, comparing it with the expert answer in the exam.

Use this shape exactly — the app's question editor and rubric editor read it:

```yaml
# Etnografía andina: reciprocidad y trabajo
version: "1.0"
ontology_version: "1.1"
benchmark: { task: answer, domain: anthropology, language: es }
program:
  input:  { question: string }
  output: { answer: string }
scoring:
  weights: { answer: 1 }
  aggregator: weighted_mean
  field_metrics:
    answer:
      metric: rubric
      params:
        criteria:
          c1:
            weight: 5
            description: Identifica las posiciones o elementos centrales de la respuesta experta.
            levels: { 0: No lo cumple, 1: Lo cumple }
          c2:
            weight: 3
            description: Sitúa el caso en su contexto histórico y regional.
            levels: { 0: No lo cumple, 1: Lo cumple }
  grader: { type: model, provider: bedrock, model: global.amazon.ergo-1.0 }
data:
  path: ./exam.jsonl
ai-system:
  type: model
  provider: bedrock
  model: global.amazon.ergo-1.0
  parameters: { temperature: 0, max_tokens: 4096 }
```

- **Criteria** are named `c1`, `c2`, … in order, each with `levels {0: No lo
  cumple, 1: Lo cumple}` and a `weight` from 1 to 5 that only matters as a
  proportion — the app shows each criterion's share of the final score, and all
  criteria at 5 is the same exam as all at 1, so spread them instead of maxing
  them. Write
  each `description` as one checkable sentence, derived from `design.json`. The
  researcher decides how many (one to ten: the app allows up to ten, and adds and
  removes them too); the same rubric applies to every question. A new criterion
  takes the next number after the highest (`c4` after `c1`–`c3`, even if `c2` was
  removed). After any change to the rubric, run `benchy_review` again: the app
  counts a review only for the rubric it was made with. The full workflow is in
  `benchy-evaluation-criteria`.
- **Exam rows** are `{"input": {"question": "..."}, "expected": {"answer": "..."}}`:
  the expected answer is the expert answer — the key the grader compares with.
  Always write those nested keys exactly; never flat `{"question": …, "answer": …}`
  rows (the app may silently normalize them but the researcher will ask for the
  exact shape, as happened in test5).
- **Question notes** go in `<slug>/questions.json`, never in the exam (the
  engine rejects extra keys in a row): `{"rows": [{"why": "...", "sources":
  ["..."], "tags": ["..."], "status": "draft", "by": "agente"}]}`, one entry per
  exam row, **in the same order**. `why` says what the question tests; `sources`
  are citations; `status` is `draft` until the researcher approves it in the app
  (`approved`) — never set `approved` yourself. When you add, remove or reorder
  rows, update both files together.
- After writing, call `benchy_review("<slug>/benchmark.yaml")`: the grader grades
  every expert answer with the rubric. An expert answer that misses a criterion is
  a weak key or a criterion worded too strictly; tell the researcher which.
- Call `benchy_quality("<slug>/benchmark.yaml")` too: the grader scores each
  question (not its answer) on five fixed criteria — claridad, relevancia,
  respaldo, calibre, discriminacion — into `quality.json`. A question that misses
  one is weakly asked, unbackable, or answerable without the capability; tell the
  researcher which, but the score only informs: approval is always theirs.
