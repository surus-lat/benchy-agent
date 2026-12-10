---
name: benchy-evaluation-criteria
description: Decide what a benchmark sets out to evaluate before writing any questions — the learning goal and the item design in design.json (the claim a high score would support, the evidence for it, the shortcuts it must rule out, the diagnostic contrast, the coverage and the decision rule) plus the library searches, and the rubric criteria the judge will apply to every answer. Use at the start of an open-question benchmark, when the researcher asks what to evaluate, or when the criteria need to be rewritten, reweighted or made checkable.
---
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

A single JSON object, read and written by the app and by you:

```json
{
  "purpose": "What question the benchmark answers.",
  "construct": "What a model that masters the subject should be able to do.",
  "failureModes": "The errors or blind spots the exam should expose.",
  "notes": "What the score captures and what it leaves out.",
  "claim": "What a high score would let a reader conclude, and what it would not.",
  "evidence": "The observable feature of an answer that supports that claim.",
  "shortcuts": "What could earn credit without the capability.",
  "contrast": "The pair of cases that separates the capability from those shortcuts.",
  "coverage": "Task types, difficulty levels and edge cases the items must represent.",
  "decision": "What result would change the conclusion, and what would leave it undecided.",
  "keywords": ["reciprocidad ritual andina", "domesticidad andina", "intercambio ceremonial"],
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

- **purpose** is the researcher's question, in their words: one or two sentences.
  If they say "I want to know if models understand X", ask what would count as
  understanding and what would count as only sounding plausible. Write it so the
  whole design fits one sentence — *queremos averiguar si **[qué sistemas]**
  pueden **[capacidad observable]** en **[qué tipo de tareas]**, bajo **[qué
  condiciones: datos en la consigna, nunca el corpus]**, lo suficiente como para
  **[qué decisión o comparación sostiene]**.* Not every benchmark states all five
  before writing items, but the missing parts are questions to ask, not blanks
  to fill with a topic.
- **construct** is an observable capability, not a topic: solve a new case,
  situate it, distinguish positions, choose a method and justify it with the
  question's data and disciplinary knowledge. Avoid "knows the bibliography"
  and never present the academic sources as available to the model.
- **failureModes** are the wrong answers the exam should catch — the *negative
  evidence*: confusing the author's thesis with a commentator's, inventing a
  citation or page, mixing traditions, answering from the title,
  overgeneralising a local case.
- **notes** are the limits: what the score does not measure (style, originality,
  writing quality) and what a reader should not conclude from it. This is the
  second half of `claim`: what a high score would **not** let anyone say.
- **claim** is the conclusion a high score would support, in the form someone
  would quote it: "models change their answer when the supplied evidence
  changes — under these conditions, not a claim about their internal
  reasoning about the case's data". Start here: an item designed before the claim
is an item nobody can interpret. The claim may say that the model applies the
distinctions of a source-backed expert key; it may not say that the model
consulted those sources.
- **evidence** is what would have to be visible in an answer for that claim to
  hold: the observable feature the criteria will check (uses the decisive data,
  distinguishes the two positions, justifies the choice with the case, and does
  not invent support). A claim whose evidence nobody can point to in a text is
  not checkable yet.
- **shortcuts** are the alternative explanations for a high score that are not
  the capability: memorisation, guessing, a cue in the wording or option
  structure, a grader's preference for a style. Write them down so the rubric
  and the items can be checked against them instead of assumed clean.
- **contrast** is the pair of cases that separates the capability from one of
  those shortcuts: changing one decisive fact should change the answer, changing
  irrelevant wording should not. Questions that come in matched pairs make an
  acierto into evidence instead of luck; a single correct answer does not.
- **coverage** is the blueprint the questions have to fill: task types,
  difficulty levels, edge cases, and the rare failure modes that must stay
  visible as their own slice. What is not listed here cannot be claimed from
  the score later, and a topic that is over-represented in the bank shows up as
  an over-represented score.
- **decision** is the rule, written *before* any result exists: what score or
  pattern would sustain the conclusion, what would refute it, and what outcome
  would leave you unable to decide at all. It is what stops any number being
  read in favour of the conclusion afterwards.

- **keywords** are 5–8 short library searches that follow from the design, one to
  four words each, written in the language the field publishes in. They are what
  a researcher would type in the library's box, not criteria and not the
  benchmark's title: the app puts them in 02 · Fuentes as the first search, and
  you search them one by one when you look for papers yourself. Prefer the
  field's own terms over general ones: "reciprocidad ritual andina" beats
  "cultura andina".

The app folds `failureModes` and `notes` under "Afinar el diseño" and the six
item-design fields under "Cómo se pone a prueba"; all eight are optional
there. Write the ones you can derive from what the researcher said, ask for the
rest, and never invent them: a `contrast` you made up is worse than none.

Ask, do not invent. A useful sequence:

1. "¿Qué querés averiguar sobre los modelos en tu campo?"
2. "¿Qué debería poder hacer uno que realmente domina el tema, que uno que solo
   repite?"
3. "¿Qué error te haría desconfiar de una respuesta?"
4. "¿Qué no mide este examen, aunque alguien pueda leerlo así?"
5. "¿Qué diría un puntaje alto, y qué no te dejaría decir?"
6. "¿Cómo sabrías que la respuesta apoya esa conclusión y no es solo
   convincente?"
7. "¿Se le puede sacar la respuesta al modelo por suerte, de memoria o leyendo
   la pregunta? ¿Qué pareja de casos lo mostraría?"
8. "¿Qué puntaje te haría concluir algo, cuál te lo descartaría y cuál te
   dejaría sin poder decidir?"
9. "¿Con qué palabras buscarías los papers de esto en la biblioteca?"

Write their answers into `design.json` and read them back for correction. When
the app has already filled some fields, keep the researcher's wording: edit what
is missing or unclear, do not replace the whole design.

Write `keywords` in the same pass as the criteria. The criteria say what an
answer has to show; the keywords are the searches that find the material where
that is documented, and both come out of one reading of the design. Written
apart, a benchmark ends up with papers that test nothing in the rubric.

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

### What each criterion has to pin down

A criterion is a claim about an answer a grader can apply without inventing
what counts. Write it so these four are decided *before* any answer exists:

- **Correctness** — the conclusion it requires, the equivalents that also earn
  credit, and the errors that disqualify it outright. "Menciona las dos
  posiciones" leaves the equivalent phrasings open on purpose; "usa la
  terminología exacta del paper" does not.
- **Grounding** — which claims inside the answer need support from the
  question's data or disciplinary knowledge, and what counts as support.
  Academic papers back the expert key and stay on the author's side of the
  closed-book boundary: the evaluated model never receives them. An answer can
  be right and poorly grounded; if that matters here, it needs its own
  criterion, not a note.
- **Completeness** — the points an answer must cover. An answer can make only
  true claims and still omit the main point, so list what cannot be missing.
- **Uncertainty handling** — what to do when the question as posed cannot be
  answered from its data: answer directly, state the assumption, give a
  conditional answer, ask for clarification, or abstain. If the exam wants
  abstention to earn credit, say so in the criterion; a grader that cannot
  abstain will grade a guess.

Two rules follow. Binary levels mean one idea per criterion: a criterion that
would need "partially" is two criteria. And weights are an aggregation, not a
second opinion — a criterion that re-punishes an error an earlier criterion
already caught double-counts it; drop one of the two.

### Check the criteria against the shortcuts

Before calling the rubric done, run it against `design.json`'s `shortcuts` and
`contrast`:

- For each shortcut (memorised answer, guess, cue in the wording, style the
  judge likes), name the criterion that would fail if only the shortcut were
  used. No criterion fails for it → the rubric cannot tell the capability apart
  from the shortcut: rewrite a criterion or say plainly that the design is not
  measurable this way yet.
- If `contrast` describes matched pairs, say so when the rubric is handed
  over: the score of a single item is weak evidence, and the pair (both
  versions right, or the answer following the fact and not the wording) is the
  claim the benchmark can actually support.

### Auditing existing criteria against the design

When the researcher asks you to check whether the criteria are checkable and
what is missing:

- Take each description in turn and ask: could the judge decide sí/no by
  reading the model answer against the expert answer, without inventing what
  counts? If not, rewrite the description to name the concrete claim, term or
  attribution to compare — keep the criterion name and tune the weight, don't
  renumber.
- If the researcher rewrote `design.json` to a new topic, look for template
  leftovers from the old one: criterion wording that references the previous
  domain's notions ("autores, período" in a linguistics design) and a stale
  `domain:` in the `benchmark:` header. Propose fixing the header metadata
  together with the criteria.
- Split criteria that mix distinct failure modes into separate ones (e.g.
  contradicting the key vs inventing sources/etymologies) — they catch
  different errors and the model that commits only one should fail only one.
- If the exam file is still empty, say plainly that the audit can only judge
  wording, not the keys; `benchy_review` verification happens once questions
  with expert answers exist.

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

### Validate the judge, not just the keys

A review that agrees with the expert answer is one data point: the judge can
agree for the wrong reason. Before trusting a rubric across a whole exam:

1. Take an answer that passed and make controlled variants of it: a paraphrase
   that changes no meaning, the same answer with the support for one claim
   removed, one with a factual error inserted, one padded with length that adds
   nothing. Run them against the same rubric. Only the criterion whose evidence
   you changed should move: if padding lifts the score, or the factual error
   passes, the criterion is worded wrong — fix the criterion, not the answer.
2. Label every disagreement before fixing it: **question wording**, **answer
   key**, **rubric**, or **grader application**. Each has a different repair;
   arguing the score without the label just moves the same problem somewhere
   else.
3. Two readers scoring the same pilot answers is the test that a criterion is
   specific enough. If they point at different evidence in the same text, the
   description does not name the concrete claim, term or attribution yet —
   rewrite it until both can point at the same thing.
4. The rubric wording and the judge model travel with the review (the app only
   counts a review made for the exact rubric it holds). After a material change
   to either, review again before comparing anything with what came before.

**Release gate.** Decide what result would sustain the conclusion — `decision`
in `design.json` — before looking at any run. If the pilot cannot tell the
capability apart from a shortcut the design names, or if graders disagree on
the decisions that matter, revise the items or narrow the claim: adding more of
the same items solves neither. Say which of the two you did.

**Pilot first, with more than one system.** A small run across two different
systems is what shows whether the items separate anything: items every system
passes and items every system fails separate nothing — keep one only when its
role is clear (a baseline check, a known failure mode you want visible). Report
the slices `coverage` declares, not just the average: a failure mode that only
shows up in one slice is still the benchmark's finding, and a score nobody can
break down is a score nobody can interpret.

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

## 6. Where the method comes from

For their design and validation methods, not for their question banks:

- *Evidence-centered design* (ETS): work backward from a capability claim to
  the observable evidence and the task that would elicit it.
- *Measuring What Matters* (arXiv:2511.04703): what a score has to rule out to
  mean the capability instead of merely correlating with it.
- *NBME item-writing guide* and *Fantastic Bugs and Where to Find Them in AI
  Benchmarks* (arXiv:2511.16842): defensible keys, plausible distractors,
  accidental cues, and a post-authoring audit of flawed items.
- *Unanswerable Questions for SQuAD* and *CheckList*: when abstention earns
  credit, and behaviour that must stay put under harmless rewrites while moving
  under meaningful ones.
- *HealthBench*, *FActScore*, *MT-Bench / Chatbot Arena* and *A Judge Should
  Know What Changed* (arXiv:2608.24419): criteria for open answers, claim-level
  support without confusing it with completeness, judge biases, and controlled
  edits to check that a judge notices the right change.
- *The Hitchhiker's Guide to Testing Statistical Significance in NLP* and
  *LiveBench*: uncertainty around score differences, and time-based refresh as
  a way to manage exposure and grading variability.
