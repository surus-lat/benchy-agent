import { describe, expect, it } from "vitest";
import { elapsedText, workingText } from "./working";

describe("working feedback", () => {
  it("changes its message as the wait grows", () => {
    const texts = [0, 14, 15, 59, 60, 179, 180, 900].map(workingText);
    expect(new Set(texts).size).toBe(4);
    expect(workingText(0)).toBe(workingText(14));
    expect(workingText(180)).toContain("más de lo normal");
  });

  it("writes the elapsed time in plain units", () => {
    expect(elapsedText(0)).toBe("0s");
    expect(elapsedText(59)).toBe("59s");
    expect(elapsedText(60)).toBe("1 min 00 s");
    expect(elapsedText(125)).toBe("2 min 05 s");
  });
});
