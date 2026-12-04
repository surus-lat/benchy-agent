## The 8 stages

### 1. Scope the construct

Name the cultural capability the benchmark measures, as observable behavior.
Vague goals ("conocimiento de la cultura rioplatense") get decomposed: what
does a model that *has* this capability do that one without it does not?
Write, in `cultural-design.md`: the construct, what counts as a good answer,
what counts as failure, and the exclusions — what the exam does **not**
measure. *Check (advisory):* a construct that stays vague after one round of
questions to the researcher is warning W-CONSTRUCT.

### 2. Map communities and their variation

Name the communities the content is about — by practice, region or language
variety, never by passport alone. For each, name at least two dimensions of
internal variation (region, age cohort, register, urban/rural, migration
history), because the exam must sample that variation, not one voice of it.
Governance, simplified for a university: the community's interface is the org
itself, so require exactly one thing — a **named second reader** with
first-hand knowledge of the community (a colleague, a collaborator, a member)
who reviews the exam before its scores are presented as cultural ground
truth. *Check (advisory):* a community defined only by a nationality trips
anti-pattern AP-1; no second reader named is warning W-READER.

### 3. Design the tasks

Decide what a question looks like. Situated and applied questions — a
scenario, a judgment call, explaining a practice in its context — measure
cultural capability. Pure recall (a date, a name, a definition) measures
trivia. Trivia questions are allowed; an exam where they are the whole
measurement trips AP-2. And an item framed as "what the source says"
(«según el artículo», «¿qué documenta el corpus?») measures reading
comprehension of the corpus rather than the culture: the papers back the
key, they are not the item's object.

### 4. Data and language

Decide where questions come from: the researcher's papers (cited in
`questions.json`), the researcher's own expertise, community documents. And
decide the language: items written in the community's own language or variety
are grounded; items drafted in another language and translated in are a
shortcut — fine for a translation benchmark, a substitute everywhere else
(AP-3). Never invent cultural facts: you structure, the researcher testifies.
A cultural claim with no source is labeled `PENDIENTE DE VALIDACIÓN` in
`questions.json`'s `why`, not stated as fact.

### 5. Judgment: the rubric and the expert answers

The exam's expert answers are the answer key, and the rubric grades against
them. If a key rewards a stereotype, or a criterion is worded so that only
one regional variant of a correct answer passes, the benchmark teaches the
stereotype (AP-4) and punishes the variation Stage 2 mapped. Write keys that
name acceptable variation explicitly ("también es válido: …").

### 6. Metrics

Write down what a run's numbers capture and what they hide. The score per
criterion and per topic is real evidence; within-community variation, register
fit, and disagreement among experts are invisible to it. One line each,
captures and hides, in `cultural-design.md`.

### 7. Validate — structure and culture

`benchy_validate("<slug>/benchmark.yaml")` for structure, as always. Then the
cultural audit: run the four anti-pattern detectors (`anti-patterns-and-score.md`) over the exam, the
rubric and the expert answers, and score the 15 dimensions. Both kinds of
findings are reported; neither blocks.

### 8. Pilot

Pick at least one model from `benchy_models` and pilot with
`benchy_run("<slug>/benchmark.yaml")`. Read the result with the cultural
lens: a model placing a local case in another country's institutions, using
another country's terms, or answering fluently with stereotypes is exactly the
finding these benchmarks exist to capture. Update the score profile and the
warnings with what the run showed.
