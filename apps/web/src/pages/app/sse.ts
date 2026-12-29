import { ApiError } from "./api";
import { impersonateHeaders } from "../platform/impersonate";

// One SSE-frame parser and one streaming turn call, shared by both chat
// surfaces: the dedicated /app page and the workspace's agent panel. The
// Worker's /turns/stream route answers with the agent's event stream; the
// browser grows a local reply bubble from it and re-reads D1 at the end.

export type SseFrame = { event: string; data: Record<string, unknown> };

/** Frames are blank-line separated; a partial one stays in the remainder. */
export function splitFrames(buffer: string): { frames: string[]; rest: string } {
  const frames: string[] = [];
  let rest = buffer;
  let m: RegExpExecArray | null;
  while ((m = /\r\n\r\n|\n\n/.exec(rest)) !== null) {
    frames.push(rest.slice(0, m.index));
    rest = rest.slice(m.index + m[0].length);
  }
  return { frames, rest };
}

/** One frame's event:/data: lines into { event, data }; null without data. */
export function parseSseFrame(frame: string): SseFrame | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const raw of frame.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
  }
  if (!dataLines.length) return null;
  let data: unknown;
  try {
    data = JSON.parse(dataLines.join("\n"));
  } catch {
    data = { text: dataLines.join("\n") };
  }
  return { event, data: data !== null && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : { value: data } };
}

/** The status line's activity label: the agent's own word when it thinks. */
export function activityLabel(toolName: unknown): string {
  return toolName === "_thinking" ? "pensando" : "trabajando";
}

/** A non-200 answer as an ApiError carrying the Worker's code (errorText reads it). */
export async function errorFrom(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return new ApiError(body.error ?? `HTTP_${res.status}`, res.status);
}

/** One turn over the streaming route: every frame reaches onFrame as it lands. */
export async function streamTurn(id: string, message: string, onFrame: (frame: SseFrame) => void): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api/conversations/${id}/turns/stream`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", ...impersonateHeaders() },
      body: JSON.stringify({ message }),
    });
  } catch {
    throw new ApiError("NETWORK", 0);
  }
  if (!res.ok) throw await errorFrom(res);
  const reader = res.body?.getReader();
  if (!reader) throw new ApiError("NETWORK", 0);
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { frames, rest } = splitFrames(buffer);
    buffer = rest;
    for (const frame of frames) {
      const parsed = parseSseFrame(frame);
      if (parsed) onFrame(parsed);
    }
  }
  buffer += decoder.decode();
  const { frames } = splitFrames(buffer + "\n\n");
  for (const frame of frames) {
    const parsed = parseSseFrame(frame);
    if (parsed) onFrame(parsed);
  }
}