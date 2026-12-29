import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

// Regression guard: 01 · Criterios opens where the researcher was last time in
// this browser, not where the files have grown to (reported live: mid-design,
// the agent wrote the rubric, and a reload skipped the design screen forward).

const src = readFileSync(resolve(__dirname, "criteria.tsx"), "utf-8");

describe("01 · Criterios keeps the researcher's step", () => {
  it("initializes the step from the saved place before the files", () => {
    expect(src).toMatch(/criteriaEntryStepSaved\(localStep\(STEP_KEY \+ bench\)/);
  });

  it("remembers the step on every change", () => {
    expect(src).toMatch(/localStepSet\(STEP_KEY \+ bench, step\)/);
  });

  it("puts the back control at the top of the stage, not beside the title", () => {
    const hero = src.slice(src.indexOf("<header"), src.indexOf("<h2>"));
    expect(hero).toMatch(/ws-crit-back/);
    const tools = src.slice(src.indexOf("ws-crit-tools"), src.indexOf("</span>", src.indexOf("ws-crit-tools")));
    expect(tools).not.toMatch(/setStep\("design"\)/);
  });
});
