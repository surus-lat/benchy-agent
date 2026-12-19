// A new benchmark, made by the app without the agent: the wizard asks only
// for the benchmark itself — the folder, a benchmark.yaml whose exam mixes
// open and multiple-choice questions (the kind is chosen per question, when it
// is written), an empty exam and its notes — and the researcher lands in
// 01 · Fuentes to curate the bibliography (the papers and publications the
// questions are written from). The agent is there in B if they want it, never
// in the way.

/** The engine's academic domains (its closed vocabulary), with their names in Spanish. */
export const DOMAINS: [string, string][] = [
  ["agriculture", "Agronomía"],
  ["anthropology", "Antropología"],
  ["archaeology", "Arqueología"],
  ["arts", "Artes"],
  ["biology", "Biología"],
  ["political_science", "Ciencia política"],
  ["environmental_science", "Ciencias ambientales"],
  ["computer_science", "Ciencias de la computación"],
  ["earth_sciences", "Ciencias de la Tierra"],
  ["communication", "Comunicación"],
  ["law", "Derecho"],
  ["economics", "Economía"],
  ["education", "Educación"],
  ["philosophy", "Filosofía"],
  ["physics", "Física"],
  ["geography", "Geografía"],
  ["history", "Historia"],
  ["engineering", "Ingeniería"],
  ["linguistics", "Lingüística"],
  ["literature", "Literatura"],
  ["mathematics", "Matemática"],
  ["medicine", "Medicina"],
  ["psychology", "Psicología"],
  ["chemistry", "Química"],
  ["public_health", "Salud pública"],
  ["sociology", "Sociología"],
  ["general", "Otra / general"],
];

export const LANGUAGES: [string, string][] = [
  ["es", "Español"],
  ["pt", "Português"],
  ["en", "English"],
];

/** A paper picked from the library: what the chosen list shows. hasPdf tells the benchmark's pending note whether the agent reads the full text or just the abstract. */
export type PickedPaper = { id: number; title: string; creators: string[]; year: number | null; hasPdf?: boolean };

/** A picked bibliography (the benchmark's Fuentes, via the shared picker): a paper toggles in or out of the list and is never in it twice. */
export function togglePaper(list: PickedPaper[], paper: PickedPaper): PickedPaper[] {
  return list.some((p) => p.id === paper.id) ? list.filter((p) => p.id !== paper.id) : [...list, paper];
}

/**
 * Suggests a benchmark name from the user's research question (purpose).
 * Strips question marks and common question starters, then returns the core topic.
 */
export function suggestNameFromPurpose(purpose: string): string {
  if (!purpose.trim()) return "";
  // Remove question marks and leading "¿" or "?"
  let text = purpose.replace(/^[¿?]+|[?¿]+$/g, "").trim();
  // Remove common question starters in Spanish
  const starters = [
    /^qué saben los modelos (sobre|de|acerca de)\s*/i,
    /^qué (saben|conocen|entienden) (sobre|de|acerca de)\s*/i,
    /^cómo (manejan|tratan|abordan) (los modelos )?\s*/i,
    /^pueden los modelos\s*/i,
    /^los modelos (saben|conocen|pueden)\s*/i,
  ];
  for (const starter of starters) {
    text = text.replace(starter, "");
  }
  // Capitalize first letter
  text = text.charAt(0).toUpperCase() + text.slice(1);
  // Truncate to reasonable length
  if (text.length > 80) {
    const cut = text.lastIndexOf(" ", 77);
    text = text.slice(0, cut > 40 ? cut : 77) + "…";
  }
  return text;
}

/** A folder name from the benchmark's name: lowercase ASCII words joined by hyphens. */
export function slugify(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let slug = "";
  for (const w of words) {
    const next = slug ? `${slug}-${w}` : w;
    if (next.length > 48) break;
    slug = next;
  }
  return slug || words[0]?.slice(0, 48) || "benchmark";
}

/** The slug, or the slug with -2, -3… when a folder by that name already exists. */
export function uniqueSlug(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** The criteria a new benchmark starts with; the researcher edits them in Criterios. */
export const STARTER_CRITERIA: [number, string][] = [
  [5, "Identifica las ideas centrales de la respuesta experta."],
  [3, "No afirma nada que contradiga la respuesta experta ni inventa datos, autores o fuentes."],
  [2, "Sitúa la respuesta en su contexto (autores, período, lugar) como lo hace la respuesta experta."],
];

const MODEL = "global.amazon.ergo-1.0";

/** benchmark.yaml for an exam where open and multiple-choice questions coexist (the
 *  shape the editors read as both kinds at once): open rows are judged by the rubric
 *  and a row carrying options scores by casefold_strip. The input schema declares the
 *  options optional (`options?` — the engine's optional-field marker) and the answer
 *  metric routes a row that carries them to exact match. The MC options are a nested
 *  object: the engine has no array type and rejects extra or missing option keys in a
 *  row, so an exam row spells options as a, b, c, d. */
export function benchmarkYaml(title: string, domain: string, language: string): string {
  const name = title.replace(/\s+/g, " ").trim();
  const criteria = STARTER_CRITERIA.map(
    ([weight, description], i) =>
      `          c${i + 1}:\n            weight: ${weight}\n            description: ${JSON.stringify(description)}\n            levels: { 0: No lo cumple, 1: Lo cumple }`,
  ).join("\n");
  return `# ${name}
version: "1.0"
ontology_version: "1.1"
benchmark: { task: answer, domain: ${domain}, language: ${language} }
program:
  input:
    question: string
    options?: { a: string, b: string, c: string, d: string }
  output: { answer: string }
scoring:
  weights: { answer: 1 }
  aggregator: weighted_mean
  field_metrics:
    answer:
      metric: rubric
      params:
        criteria:
${criteria}
      route: { options: casefold_strip }
  grader: { type: model, provider: bedrock, model: ${MODEL} }
data:
  path: ./exam.jsonl
ai-system:
  type: model
  provider: bedrock
  model: ${MODEL}
  parameters: { temperature: 0, max_tokens: 4096 }
`;
}
