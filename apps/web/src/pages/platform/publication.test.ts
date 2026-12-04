import { expect, it } from "vitest";
import { letterheadName } from "./publication";

it("puts the organization beside SURUS on the letterhead, and SURUS alone for SURUS", () => {
  expect(letterheadName("Instituto Ejemplo")).toBe("SURUS × INSTITUTO EJEMPLO");
  expect(letterheadName("Universidad Nacional de Ejemplo")).toBe("SURUS × UNIVERSIDAD NACIONAL DE EJEMPLO");
  expect(letterheadName("SURUS")).toBe("SURUS");
  expect(letterheadName(" surus ")).toBe("SURUS");
  expect(letterheadName(null)).toBe("SURUS");
});

it("publishes a benchmark under its organization", async () => {
  const { publicPath } = await import("./data");
  expect(publicPath({ name: "Instituto Ejemplo", slug: "instituto-ejemplo" }, "historia-argentina-siglo-xx")).toBe("getbenchy.lat/b/instituto-ejemplo/historia-argentina-siglo-xx");
  expect(publicPath({ name: "Universidad Nacional de Ejemplo" }, "x")).toBe("getbenchy.lat/b/universidad-nacional-de-ejemplo/x");
});

it("keeps the browser's spell checker only for text in the browser's own language", async () => {
  const { spellcheckFor } = await import("./data");
  expect(spellcheckFor("es", ["es-AR", "en"])).toBe(true);
  expect(spellcheckFor("es", ["en-US", "es"])).toBe(false);
  expect(spellcheckFor("en", ["en-US"])).toBe(true);
  expect(spellcheckFor("pt", [])).toBe(false);
});
