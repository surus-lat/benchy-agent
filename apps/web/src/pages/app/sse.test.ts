import { describe, expect, it } from "vitest";
import { activityLabel, parseSseFrame, splitFrames } from "./sse";

// The streaming parser is pure: what arrives from the Worker is frames of
// event:/data: lines, and both chat surfaces lean on it.

describe("sse frames", () => {
  it("splits complete frames and keeps the remainder", () => {
    const { frames, rest } = splitFrames("event: a\ndata: {}\n\nevent: b\ndata: {");
    expect(frames).toEqual(["event: a\ndata: {}"]);
    expect(rest).toBe("event: b\ndata: {");
  });

  it("reads event and data lines into one frame", () => {
    expect(parseSseFrame("event: assistant.delta\ndata: {\"delta\":\"hola\"}")).toEqual({
      event: "assistant.delta",
      data: { delta: "hola" },
    });
  });

  it("keeps non-JSON data as text", () => {
    expect(parseSseFrame("data: suelto")?.data).toEqual({ text: "suelto" });
  });

  it("labels the agent's activity", () => {
    expect(activityLabel("_thinking")).toBe("pensando");
    expect(activityLabel("read_file")).toBe("trabajando");
    expect(activityLabel(undefined)).toBe("trabajando");
  });
});