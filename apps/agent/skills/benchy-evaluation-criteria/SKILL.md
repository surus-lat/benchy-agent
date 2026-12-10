---
name: benchy-evaluation-criteria
description: Decide what a benchmark sets out to evaluate before writing any questions — the learning goal and the item design in design.json (the claim a high score would support, the evidence for it, the shortcuts it must rule out, the diagnostic contrast, the coverage and the decision rule) plus the library searches, and the rubric criteria the judge will apply to every answer. Use at the start of an open-question benchmark, when the researcher asks what to evaluate, or when the criteria need to be rewritten, reweighted or made checkable.
---
## Read when you need it

The shape of a criterion is below. The references hold the design fields, how to word criteria so a judge can apply them, how to audit existing ones, how to validate the judge, and where the method comes from.

- `references/design-fields.md` — read it when: `design.json` is empty or has missing fields, or the researcher asks to rewrite what the benchmark evaluates.
- `references/criteria-wording.md` — read it when: writing or rewriting criteria, before handing the rubric over.
- `references/audit-criteria.md` — read it when: the researcher asks whether the criteria are checkable or what is missing.
- `references/validate-the-judge.md` — read it when: trusting a rubric across a whole exam, a pilot, or a disagreement between the judge and the key.
- `references/method-sources.md` — read it when: the researcher asks where a method or a rule comes from.

Open one with `skill_view(name, file_path="references/<file>")`. Read it once per conversation; what you already read stays in context.

# Evaluation criteria: decide what the benchmark measures

The researcher's expertise decides *what is worth finding out*; you turn it into
an explicit design and a rubric the judge can apply. Never start by writing
questions. A question written before the criteria is a question nobody can score.

## Closed-book rule

The evaluated model receives only `exam.input`: the question and the case data
inside it. It never receives `sources/`, `sources.json`, `why`, page citations,
or authoring notes. Academic sources are for the author: they build, support,
and audit the expert key. The judge receives the question, the model answer,
the expert key, and the criteria; it does not receive the corpus either.

Write design, questions, and criteria accordingly. Never present the academic
sources as material available to the evaluated model, and do not require
citations or page numbers. If a question needs case data, put it in the question. The visible
Spanish label for `rubric` is "criterios de evaluación".

The app shows this as **01 · Criterios**. Two files carry the result:

```
<workspace>/<slug>/design.json      what we want to find out (both edit it)
<workspace>/<slug>/benchmark.yaml   the rubric the judge applies
```

The workspace root varies per deployment (e.g. `/opt/data/workspace/` in the
hosted app, `<hermes-home>/workspace/` locally). Don't hardcode it: if a
workspace path fails to read, locate the slug with a file search for
`benchmark.yaml` under the user home before concluding the benchmark is missing.

## 1. The design (`design.json`)

One JSON object that both you and the app read and write: `purpose`, `construct`, `failureModes`, `notes`, `claim`, `evidence`, `shortcuts`, `contrast`, `coverage`, `decision` and `keywords`. The researcher decides what is worth finding out; you ask for what is missing and never invent a field. If the design is already filled, read it and keep the researcher's wording. What each field means, how to word it and the sequence of questions to ask are in `references/design-fields.md`: open it when the design is empty or incomplete, or the researcher asks to rewrite what to evaluate.

## 2. The criteria (`benchmark.yaml`)

For the open-question shape (`task: answer`, `metric: rubric`) the criteria live
under `scoring.field_metrics.answer.params.criteria`:

```yaml
criteria:
  c1:
    weight: 5
    description: Distingue la tesis del autor de la del comentarista.
    levels: { 0: No lo cumple, 1: Lo cumple }
  c2:
    weight: 3
    description: Sitúa el caso en su contexto histórico y regional.
    levels: { 0: No lo cumple, 1: Lo cumple }
```

- One checkable sentence per criterion. It must be possible to decide *yes* or
  *no* by reading the expert answer. Bad: "Buen nivel de análisis". Good:
  "Menciona al menos dos posiciones y dice en qué se diferencian."
- `weight` is 1–5 and only matters as a *proportion*: the app shows each
  criterion as a share of the final score (weight 3 of 5/3/2 → 30%). All five
  criteria at 5 is the same exam as all at 1, so never leave them all at the
  top — spread them to say what actually matters more. Every criterion is
  applied to every question; a low weight is not "optional".
- Names are `c1`, `c2`, … A new criterion takes the number after the highest
  (`c4` after `c1`–`c3`, even if `c2` was removed). Keep the names stable: the
  app and `review.json` refer to them.
- The app allows one to ten criteria. Fewer, sharper criteria beat ten vague
  ones. If two criteria would always be met together, merge them.
- The researcher can delete every criterion and leave `criteria` empty. The
  engine still validates that file, so it is the app that blocks evaluating and
  publishing until there is at least one — never "fix" an empty rubric by
  leaving it empty, and never write it empty yourself.
- Derive each criterion from the design: purpose → what must be shown;
  construct → what the answer must do; failureModes → what the answer must not
  do; evidence → the observable feature the answer has to show; claim → the
  conclusion the score will be read as supporting. If a criterion cannot be
  traced to the design, question it. The reverse
  coverage also must hold: every declared failureMode needs at least one
  criterion that catches it. A bias failureMode (substituting another
  language/region/tradition for the one asked) needs a *negative* criterion —
  "no atribuye X a otra lengua/región" — because positive criteria never expose
  substitution.

## 3. Verify the key, then let the researcher approve

After writing or changing criteria, call `benchy_review("<slug>/benchmark.yaml")`
(pass the slug-relative path; the tool resolves the workspace root itself).
The grader applies the rubric to every **expert answer** (the key), not to the
models. An answer that misses a criterion means one of two things:

- the expert answer is incomplete → improve it;
- the criterion is worded too strictly → rewrite it.

Say which, and never mark a question approved yourself: approval is the
researcher's, in the app. A review only counts for the exact rubric it was made
with; after any change, review again.

- If `benchy_review` (or a run) fails with `adapter_not_bound` / "AWS_REGION is
  not set", the bedrock grader or AI-system needs the AWS region exported in the
  engine's environment — get it set, or have the researcher run the review from
  the app, which carries its own config, and re-run after any rubric change.
  Report the blocker plainly; never substitute your own manual grading for
  review results.

Then call `benchy_quality("<slug>/benchmark.yaml")` to score the questions
themselves (claridad, relevancia, respaldo, calibre, discriminacion). It
informs; it does not gate approval.

## 4. Multiple choice and closed answers

Multiple-choice benchmarks (`metric: casefold_strip`) and the other closed tasks
are scored by exact match: there is no rubric and no judge. The design still
matters — it says what the questions should probe and what the distractors must
catch — but do not add criteria to their YAML. Say so plainly if the researcher
expects a rubric.

## 5. What to tell the researcher

- "Los criterios no son una lista de temas: son las pruebas que el juez aplica a
  cada respuesta."
- "Verificar la clave es comprobar que la respuesta experta cumple los
  criterios; aprobar la pregunta es una decisión tuya, y viene después."
- "Si cambiás un criterio, hay que volver a verificar todas las claves."
- "Un acierto solo se vuelve evidencia si el contraste muestra que no fue
  suerte: cambiar el dato decisivo cambia la respuesta, cambiar la redacción no."
- "La regla de decisión se escribe antes de ver los números: es lo que evita
  que cualquier resultado se lea a favor de la conclusión."
