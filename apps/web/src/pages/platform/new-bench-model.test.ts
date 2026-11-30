import { readFileSync } from "fs";
import { resolve } from "path";
import { expect, it } from "vitest";
import { benchmarkYaml, slugify, suggestNameFromPurpose, togglePaper, uniqueSlug, type PickedPaper } from "./new-bench-model";
import { isOpenQuestionExam, isMultipleChoiceExam, parseBenchDoc, readCriteria, readMetric, readRoute } from "./exam-model";
import { readBenchYaml } from "./data";

it("makes a folder name from the benchmark's name", () => {
  expect(slugify("Morfología del mapudungun: sufijos verbales")).toBe("morfologia-del-mapudungun-sufijos-verbales");
  expect(slugify("  Ñandú y ciervo   ")).toBe("nandu-y-ciervo");
  expect(slugify("Corrientes teóricas en etnografía rioplatense del siglo veinte y sus discípulos")).toBe(
    "corrientes-teoricas-en-etnografia-rioplatense",
  );
  expect(slugify("¿¡!?")).toBe("benchmark");
});

it("never reuses a folder that exists", () => {
  expect(uniqueSlug("lenguas", new Set(["otra"]))).toBe("lenguas");
  expect(uniqueSlug("lenguas", new Set(["lenguas", "lenguas-2"]))).toBe("lenguas-3");
});

it("writes a benchmark the editors read as both kinds at once: open and multiple choice", () => {
  const text = benchmarkYaml("Morfología del mapudungun:\n sufijos", "linguistics", "es");
  const doc = readBenchYaml(text, "morfologia");
  expect(doc.title).toBe("Morfología del mapudungun: sufijos");
  expect(doc.task).toBe("answer");
  expect(doc.domain).toBe("linguistics");
  // The rubric judges the open rows; a row carrying options scores by exact match.
  const parsed = parseBenchDoc(text);
  const criteria = readCriteria(parsed);
  expect(criteria?.map((c) => [c.key, c.weight])).toEqual([
    ["c1", 5],
    ["c2", 3],
    ["c3", 2],
  ]);
  expect(readMetric(parsed)).toBe("rubric");
  expect(readRoute(parsed)).toBe("options");
  expect(isOpenQuestionExam(doc.task, criteria)).toBe(true);
  expect(isMultipleChoiceExam(doc.task, readMetric(parsed), readRoute(parsed))).toBe(true);
  // The optional input field an MC row carries: question plus a nested a-d options
  // object, and the route that sends those rows to casefold_strip.
  expect(text).toContain("options?: { a: string, b: string, c: string, d: string }");
  expect(text).toContain("route: { options: casefold_strip }");
  expect(text).toContain("grader");
});

it("the creation wizard never asks for the exam kind: the type is chosen per question", () => {
  const page = readFileSync(resolve(__dirname, "new-bench.tsx"), "utf-8");
  expect(page).not.toContain("Tipo de examen");
  expect(page).not.toContain("radiogroup");
  expect(page).not.toContain("ExamKind");
});

it("the picked bibliography keeps each paper once and toggles it in and out", () => {
  const a: PickedPaper = { id: 1, title: "Morfología verbal del mapudungun", creators: ["Pérez, M."], year: 2019 };
  const b: PickedPaper = { id: 2, title: "Corrientes teóricas en etnografía", creators: [], year: null };
  // Picking adds, in order, without dropping what was already picked.
  expect(togglePaper([], a)).toEqual([a]);
  expect(togglePaper([a], b).map((p) => p.id)).toEqual([1, 2]);
  // Picking the same paper again takes it out: it is never twice in the list.
  expect(togglePaper([a, b], a).map((p) => p.id)).toEqual([2]);
  expect(togglePaper([a], a)).toEqual([]);
});

it("suggests a benchmark name from the research question", () => {
  // Strips question marks and common question starters
  expect(suggestNameFromPurpose("¿Qué saben los modelos sobre la morfosintaxis del aonekko 'a'elén?")).toBe(
    "La morfosintaxis del aonekko 'a'elén",
  );
  expect(suggestNameFromPurpose("¿Pueden los modelos razonar sobre simulación de incendios en HPC?")).toBe(
    "Razonar sobre simulación de incendios en HPC",
  );
  // Capitalizes the first letter
  expect(suggestNameFromPurpose("los modelos conocen las lenguas indígenas de Argentina")).toBe(
    "Las lenguas indígenas de Argentina",
  );
  // Returns empty string for empty input
  expect(suggestNameFromPurpose("")).toBe("");
  expect(suggestNameFromPurpose("   ")).toBe("");
});
