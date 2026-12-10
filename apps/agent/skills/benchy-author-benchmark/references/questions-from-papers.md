## Questions from the researcher's papers

Researchers add papers to a benchmark from the app (the CONICET library or a PDF
they upload). They are listed in `<slug>/sources.json` — `{"sources": [{"id",
"title", "authors", "year", "file", "pages", "text", ...}]}` — and each one's
text is in `<slug>/<file>` (`sources/<id>.md`): metadata, the abstract, then the
full text with `[p. N]` page markers. `text: "abstract"` means only the abstract
is there (no open PDF, or a scanned one): say so if you use it.

When asked for questions and the benchmark has papers, read the papers first and
write every question from them. They are author material: the evaluated model
never receives them.

- Re-read `design.json` and the rubric in `benchmark.yaml` immediately before
  writing: the researcher edits both live in the app between turns (criteria get
  removed, renumbered or reweighted), so target the criteria that are actually
  in the file now, not the ones you last wrote or saw.

- **The rubric is where the questions come from.** Before drafting, go criterion
  by criterion: what would a model that fails `cX` answer here? Write the
  question that provokes exactly that answer. Across a batch, cover the
  criteria — do not test the same criterion twice while another is uncovered —
  and name in `why` the criteria each question tests. If `design.json` names no
  failure modes, derive them from the criteria instead of aiming at nothing.
  Then fill the slots `design.json`'s `coverage` declares (task types,
  difficulty, edge cases) and run the item acceptance list (`item-acceptance.md`): an item that
  cannot pass it gets revised before it is written, not after it is scored.
- **No two questions measure the same thing, and not every question is
  identification** (what word, what language, what date): mix forms — a
  situated case or a testimony, explain why, compare, apply. A batch where every
  item asks the same thing measures one thing five times.
- Each question tests something a specialist would know **in the discipline** —
  a finding, an argument, a case — that this paper documents: not trivia (a
  date, a sample size alone) and not something answerable from the title. It
  must also put at least one rubric criterion to the test and aim at a failure
  mode named in `design.json`; if it does neither, it is not part of this
  benchmark.
- **The question belongs to the discipline, not to the sources.** It never
  points at the corpus — never «según el artículo», «basándote en el estudio»,
  «¿qué documenta el paper?», «con este corpus» (no "according to the paper",
  no "what does the source document"): that frame makes the item reading
  comprehension and the exam a test of these papers rather than of the field.
  Present a case, a claim or a phenomenon of the field and ask for the
  disciplinary judgment (correct it, explain it, situate it, compare it); the
  papers stay in `sources`, backing an expert answer that cites them. Never present
  academic sources as supplied material: the model is not given them. (Standing
  correction from Marian, test5.)
- The expert answer is what the paper supports, in your own words, complete
  enough that the grader can check every rubric criterion against it.
- In `questions.json`, `sources` cites the paper by id and page:
  `["conicet-179477 p. 4"]` (`pdf-...` ids for uploads), using the `[p. N]`
  markers inside `sources/<id>.md`; keep those citations in authoring metadata
  and never require them from the model. `why` says what error of a model the
  question exposes — name the rubric criteria it tests (the field is `why`, not
  `importance`). Give each row a stable
  `id` (`q1`, `q2`, …) and a topic `group`. Spread questions across the papers
  and across groups.
- Before finalizing, grep each expert answer's proper names (communities, lof,
  people, place names, grafemarios) in `sources/<id>.md` and fix any drift —
  the key must quote the paper's exact spellings, since the rubric's
  "no contradice la respuesta experta" criterion is judged against it.
- When a fact comes from a grep hit rather than a full read, locate the nearest
  `[p. N]` marker before that line and cite that page in `sources` — page
  numbers guessed from line numbers are wrong.
- To find papers, search the library with `benchy_library_search` (CONICET
  Digital plus researchers' BICyT records): by `author` for "my papers"
  ("Chávez Martín"), by `query` for a topic. Show the researcher what you
  found (title, year, whether it has an open PDF) and add the ones they pick
  with `benchy_add_paper(bench, id)`. A paper that is not in the library can
  still be uploaded as a PDF from the app's Papers panel.
- Never write questions from memory of a paper you have not read here: if it
  is not in `sources.json`, find and add it first, or ask for the PDF.
