## The four anti-patterns — detect, penalize, warn, never block

| id | anti-pattern | what it looks like | dimensions it caps at 1/4 |
|---|---|---|---|
| AP-1 | **nationality-as-culture** | the "culture" under test is a country: communities defined by nationality with no regional, linguistic or practice dimension | 2 · community definition, 3 · within-community variation |
| AP-2 | **trivia-only** | every item is pure factual recall — dates, names, definitions — on a benchmark that claims to measure cultural knowledge or practices | 4 · task realism, 14 · contamination & memorization |
| AP-3 | **translation-as-substitute** | items drafted in another language and translated in, presented as culturally grounded content | 5 · source grounding, 6 · language grounding |
| AP-4 | **stereotyped answer keys** | expert answers or rubric criteria reward group-stereotypical content, or penalize legitimate within-community variation | 7 · answer-key quality, 8 · rubric fitness, 12 · bias audit |

A detection **caps** the named dimensions at 1/4 and produces a warning named
after the pattern, written in `cultural-design.md` and told to the researcher
in the same reply — what was found, on which questions, and what would fix it.
The exam still ships if the researcher wants it to.

**Worked example — a trivia-only benchmark.** An exam "Cultura guaraní" of 30
questions, every one recall ("¿En qué año…?", "¿Cómo se llama…?"), nothing
situated or applied. AP-2 fires:

```
ADVERTENCIA AP-2 (benchmark de pura trivia): las 30 preguntas son de
recuerdo factual; ninguna mide conocimiento cultural situado ni prácticas.
Efecto: dimensiones 4 (realismo de tareas) y 14 (contaminación/memorización)
limitadas a 1/4. El examen se genera igual; para levantar la advertencia,
convertí al menos una parte de las preguntas en escenarios aplicados
(una situación, un juicio, una práctica explicada en contexto).
```

## The 15-dimension cultural quality score

Score each dimension 0–4 with a one-line evidence note after Stage 7; update
after the pilot. Report the profile, never one opaque number — if you mention
the average, say that the capped and low dimensions dominate it.

1. **Construct definition** — decomposed into observable behavior, exclusions named
2. **Community definition** — communities by practice/region/language, not nationality
3. **Within-community variation** — ≥2 internal variation dimensions per community, sampled by the items
4. **Task realism** — situated/applied items exist; recall is not the whole exam
5. **Source grounding** — questions traceable to papers or named expertise, nothing from model memory alone
6. **Language grounding** — items authored in the community's language or variety, not translated in
7. **Answer-key quality** — expert answers free of stereotypes, acceptable variation named
8. **Rubric fitness** — criteria checkable and about cultural content, not surface form
9. **Ambiguity & disagreement handling** — ambiguous-by-design items noted; expert disagreement preserved, never silently averaged
10. **Second-reader coverage** — a named community-knowledgeable reader beyond the author
11. **Metrics honesty** — what the score captures and hides, written down
12. **Bias & stereotype audit** — the explicit pass over the items was done and recorded
13. **Grader awareness** — the rubric grader is a model never calibrated against a professor; its cultural judgments are provisional, and the exam says so
14. **Contamination & memorization** — items not answerable from generic web trivia alone
15. **Documentation** — `cultural-design.md` complete; every cultural claim labeled finding, source, or `PENDIENTE DE VALIDACIÓN`

Readiness label, for the researcher's information only: **sin observaciones**
(no warnings, no dimension under 2), **con observaciones** (warnings or low
dimensions present, each named), **revisión cultural recomendada** (any
anti-pattern detected). The label gates nothing.
