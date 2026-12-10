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
  condiciones: datos en la consigna, nunca el corpus]**, lo suficiente como para **[qué
  decisión o comparación sostiene]**.* Not every benchmark states all five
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
