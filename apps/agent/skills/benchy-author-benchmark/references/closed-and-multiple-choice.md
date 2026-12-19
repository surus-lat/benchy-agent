## Multiple choice: the `answer` task with options and exact match

The app can create a multiple-choice exam (issue: multiple choice). Its YAML is
the open-question shape with two changes: `program.input` declares
`options: { a: string, b: string, c: string, d: string }` (the engine has no
array type; every row must carry exactly a, b, c, d) and the `answer` field is
scored by `metric: casefold_strip` — no `params`, no `grader`. Each exam row is
`{"input": {"question": "…", "options": {"a": "…", "b": "…", "c": "…", "d": "…"}},
"expected": {"answer": "<exact text of the correct option>"}}`: the answer is
the option's exact text (the metric only folds case and accents), and the
distractors stay plausible and clearly wrong. Distractors should catch the
failure modes named in `design.json`. When the researcher's benchmark is
this shape, write MC rows, not open questions.

## Closed answers: exact match

For the other tasks, a field is right or wrong by exact match, so prefer `enum`,
numbers, dates and short canonical strings:

```yaml
# Conceptos de antropología andina
version: "1.0"
ontology_version: "1.0"
benchmark: { task: classify, domain: anthropology, language: es }
program:
  input:  { question: string }
  output: { answer: { enum: [a, b, c, d] } }
scoring:
  weights: { answer: 1 }
  aggregator: weighted_mean
data:
  path: ./exam.jsonl
ai-system:
  type: model
  provider: bedrock
  model: global.amazon.ergo-1.0
  parameters: { temperature: 0, max_tokens: 4096 }
```

`benchy_models` lists the models an AI-system may name. To compare models, keep
the benchmark and change only `ai-system` (one file per model is fine).
