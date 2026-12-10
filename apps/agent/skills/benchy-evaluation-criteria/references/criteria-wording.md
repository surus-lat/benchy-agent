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
