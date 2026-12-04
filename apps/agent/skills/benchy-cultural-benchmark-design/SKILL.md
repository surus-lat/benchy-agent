---
name: benchy-cultural-benchmark-design
description: Design a culturally grounded benchmark — one that measures knowledge or practices of a specific human community — with an 8-stage workflow, four anti-pattern detectors and a 15-dimension cultural quality score, all advisory by design — they lower the score and write explicit warnings, never block the exam. Use when a benchmark to create or edit touches cultural axes (regional or indigenous traditions, community practices, local language varieties and registers, cultural heritage, local informal norms), before writing exam rows.
---
## Read when you need it

The one rule and the file you produce are below. The references hold the 8 stages, the four anti-pattern detectors and the 15-dimension score.

- `references/stages.md` — read it when: doing the cultural design, stage by stage.
- `references/anti-patterns-and-score.md` — read it when: checking an exam for anti-patterns or computing the cultural quality score.

Open one with `skill_view(name, file_path="references/<file>")`. Read it once per conversation; what you already read stays in context.

# Design a culturally grounded benchmark

Universities use benchy to measure what AI models know about *their* culture —
local knowledge, practices, language varieties. A benchmark about culture can
be wrong in ways `benchy_validate` cannot see: it compiles, and it still
reduces a living culture to trivia, to stereotypes, or to a country's flag.
This skill is the cultural review that runs alongside `benchy-author-benchmark`:
an 8-stage workflow, four anti-pattern detectors, and a 15-dimension quality
score, ported from SURUS's `cultural-benchmark-design` and adapted to the
benchy tool contract.

## The one rule: advisory, never blocking

Every gate, anti-pattern and score in this skill is **advisory**. No failed
check ever stops you from writing or editing the exam, ever refuses a
`benchy_validate` or a `benchy_run`, and ever tells the researcher they cannot
proceed. A failed check does exactly two things:

1. lowers the affected dimensions of the cultural quality score, and
2. adds an explicit, named warning — in `<slug>/cultural-design.md`, in your
   reply to the researcher, and later in the findings report's `Limitaciones`.

The researcher decides; you inform, with specifics. `benchy_validate` remains
the only structural gate, and this skill changes nothing about it. Do not
soften this rule and do not strengthen it: warnings that block would make the
agent a censor over someone else's culture; checks without teeth would make
this skill decoration.

## When it applies

Apply it when the benchmark touches cultural axes — knowledge or practices of
a specific human community: regional or indigenous traditions, community
practices (food, work, ritual, craft), local language varieties and registers,
cultural heritage, local institutions and their informal norms. A benchmark of
universal disciplinary knowledge (a physics exam, a national legal code) does
not need it. When in doubt, apply it — with little cultural content the
workflow degrades to a short note, not to overhead.

## What you work with

Your tools are the file tool rooted at `/opt/data/workspace` and the benchy
MCP: `benchy_validate`, `benchy_run`, `benchy_models`. There is no terminal
and no web access in this container. Everything this workflow produces lives
in one file next to the exam:

```
/opt/data/workspace/<slug>/cultural-design.md
```

Write it in the researcher's language (Spanish by default), and keep it
current as the exam evolves.

## What goes in `cultural-design.md`

```markdown
# Diseño cultural — <benchmark name>
## Constructo y alcance            (stage 1)
## Comunidades y variación         (stage 2, second reader named here)
## Diseño de tareas y datos        (stages 3–4)
## Criterios de evaluación y respuestas experta    (stage 5)
## Qué mide y qué oculta el score  (stage 6)
## Advertencias                    (AP-*, W-*; "ninguna" if none)
## Perfil de calidad cultural      (15 dimensions, score + evidence each)
## Piloto                          (stage 8: model, run date, what it showed)
```

## What goes in the findings report

When `report.md` is written (`benchy-report-findings`), the cultural warnings
and the dimensions under 2 belong in its `Limitaciones`, named and verbatim
enough that a reader can act on them — they are part of what the benchmark's
scores mean.
