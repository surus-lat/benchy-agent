## Item acceptance: what a question has to show before it enters the exam

An item belongs in the exam only if you can say what it measures, why its key is
defensible, and what a pass or a failure would tell you. Work through this list
before a row goes into `exam.jsonl`; a question that fails one of them is
revised or dropped, and the reason goes to the researcher — never into a score.

- **Maps to the design.** It names the criterion it puts to the test (say so in
  `why`) and fills a slot `design.json` declares: a failure mode, a coverage
  category, a difficulty or an edge case. Two questions measuring the same thing
  while another criterion stays uncovered is one question too many.
- **Diagnostic.** Success has to supply evidence for the capability, so check
  the item against `design.json`'s `shortcuts`: could it be passed by a
  memorised answer, a guess, a cue in the wording or a style the judge likes?
  If one of those would pass, the item is wrong — do not hope the rubric catches
  it later.
- **Answerable.** The prompt plus the allowed sources are enough for the
  expected answer. If the evidence is intentionally insufficient, the rubric
  defines what earns credit: abstain, state the assumption, or answer
  conditionally.
- **Interpretation.** The wording is clear about what is being asked; where
  more than one reading is possible on purpose, `why` (or the key) says which
  responses earn credit and why.
- **Defensible key.** The expert answer is independently checked against the
  source — the proper-name and page grep you do anyway — and accepts equivalent
  wording. It is evidence for the rubric, not the only phrasing that is right.
- **No unintended cues.** Nothing in the wording, the option structure or the
  source artifact gives the key away. MC distractors are plausible but
  defensibly wrong, and each one catches a failure mode the design names.
- **Coverage contribution.** It fills a planned slot instead of adding another
  item to an over-represented topic, source or template.
- **Provenance.** `sources` carries the paper id and page, `why` says what error
  of a model the question exposes, and the row keeps its stable `id` and
  `group`.

### Matched pairs when the design asks for a contrast

If `design.json` has a `contrast`, a batch is not complete until the pair is in
it: one item where changing the decisive fact changes the expected answer, and
one where changing only the irrelevant wording leaves it unchanged. Give the two
the same `group`, name both in `why`, and treat the pair as one claim — the
claim rests on the model handling **both** versions, not on either item alone.
A single correct answer never says which of the two happened.
