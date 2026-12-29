import { useCallback, useEffect, useState } from "react";
import { api, errorText, type Message } from "./data";
import { conversationFor, rememberConversation } from "./store";
import { activityLabel, streamTurn } from "../app/sse";

// The researcher's conversation with the org's agent about one benchmark: B ·
// Agente in the workspace. Kept in D1, so it follows them across devices. The
// turn streams: the reply bubble grows with the agent's deltas while it works.

export function useAgentChat(convKey: string) {
  const [convId, setConvId] = useState<string | null>(() => conversationFor(convKey));
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Not remembered in this browser: the researcher's latest conversation about
  // this benchmark, kept in D1, so the work follows them across devices.
  useEffect(() => {
    if (convId) return;
    let cancelled = false;
    api
      .conversations(convKey)
      .then(({ conversations }) => {
        const latest = conversations[0];
        if (!latest || cancelled) return;
        rememberConversation(convKey, latest.id);
        setConvId(latest.id);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [convId, convKey]);

  useEffect(() => {
    if (!convId) return;
    let cancelled = false;
    api
      .messages(convId)
      .then((r) => {
        if (cancelled) return;
        setMessages(r.messages);
        // A conversation this browser remembered from before D1 kept the benchmark.
        void api.tagConversation(convId, convKey).catch(() => {});
      })
      .catch(() => {
        // Gone or not ours: start fresh.
        rememberConversation(convKey, null);
        if (!cancelled) setConvId(null);
      });
    return () => {
      cancelled = true;
    };
  }, [convId, convKey]);

  const send = useCallback(
    async (text: string, opts: { quiet?: boolean } = {}): Promise<string | null> => {
      const message = text.trim();
      if (!message) return null;
      setPending(true);
      setError(null);
      setActivity(null);
      if (!opts.quiet) {
        setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "user", content: message, createdAt: new Date().toISOString() }]);
      }
      const replyId = `local-r-${Date.now()}`;
      let streamed = "";
      let completed: string | null = null;
      const putReply = (content: string) =>
        setMessages((m) => {
          const next: Message = { id: replyId, role: "assistant", content, createdAt: new Date().toISOString() };
          const at = m.findIndex((x) => x.id === replyId);
          return at < 0 ? [...m, next] : m.map((x) => (x.id === replyId ? next : x));
        });
      try {
        let id = convId;
        if (!id) {
          id = (await api.createConversation(convKey)).id;
          rememberConversation(convKey, id);
          setConvId(id);
        }
        await streamTurn(id, message, (frame) => {
          if (frame.event === "assistant.delta") {
            const delta = frame.data.delta;
            if (typeof delta === "string") {
              streamed += delta;
              if (!opts.quiet) putReply(streamed);
            }
          } else if (frame.event === "assistant.completed") {
            const content = frame.data.content;
            if (typeof content === "string") {
              completed = content;
              if (!opts.quiet) putReply(content);
            }
          } else if (frame.event === "tool.progress") {
            setActivity(activityLabel(frame.data.tool_name));
          }
        });
        // D1 is the authoritative list once the turn is written.
        try {
          const r = await api.messages(id);
          setMessages(r.messages);
        } catch {
          // The refetch failed: keep what the stream showed.
          if (opts.quiet) {
            setMessages((m) => [...m, { id: `local-q-${Date.now()}`, role: "user" as const, content: message, createdAt: new Date().toISOString() }]);
          }
          const fallback = completed ?? (streamed || null);
          if (fallback) putReply(fallback);
        }
        return id;
      } catch (err) {
        setError(errorText(err));
        throw err;
      } finally {
        setPending(false);
        setActivity(null);
      }
    },
    [convId, convKey],
  );

  return { convId, messages, pending, activity, error, send, setError };
}