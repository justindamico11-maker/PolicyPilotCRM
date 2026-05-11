// Minimal SSE (Server-Sent Events) reader that works on both Expo Web
// (native EventSource) and React Native (fetch streaming). We only need
// the message-event payload for the Live Call Coach, so this trims to
// the bare minimum: connect, parse "data:" lines, fire onMessage, and
// expose close().

import { Platform } from "react-native";
import { authHeaders } from "./authToken";

function getApiBase(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  return domain ? `https://${domain}` : "";
}

export type SseHandle = {
  close: () => void;
};

type SseHandlers = {
  onMessage: (data: string) => void;
  onOpen?: () => void;
  onError?: () => void;
};

/** Connect to a server-sent events endpoint and dispatch each message
 *  to onMessage. Web uses the browser's native EventSource (auto-
 *  reconnect, cookie auth). Native falls back to fetch() with manual
 *  chunk parsing — good enough for the Live Call Coach stream. */
export function openSse(path: string, handlers: SseHandlers): SseHandle {
  const url = path.startsWith("http") ? path : `${getApiBase()}${path}`;

  // Web: native EventSource is the simplest, most-tested path.
  if (Platform.OS === "web" && typeof EventSource !== "undefined") {
    const es = new EventSource(url, { withCredentials: true });
    es.onopen = () => handlers.onOpen?.();
    es.onerror = () => handlers.onError?.();
    es.onmessage = (ev) => handlers.onMessage(String(ev.data ?? ""));
    return { close: () => es.close() };
  }

  // Native: fetch + manual stream parse. We don't bother with retry —
  // the coach modal closes on error and the agent re-opens it.
  const controller = new AbortController();
  let cancelled = false;

  (async () => {
    try {
      const resp = await fetch(url, {
        method: "GET",
        headers: { Accept: "text/event-stream", ...authHeaders() },
        signal: controller.signal,
      });
      if (!resp.ok || !resp.body) {
        handlers.onError?.();
        return;
      }
      handlers.onOpen?.();
      const reader = (resp.body as ReadableStream<Uint8Array>).getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (!cancelled) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // SSE frames are separated by a blank line (\n\n). Split on
        // that boundary and dispatch any complete frames.
        let idx;
        while ((idx = buffer.indexOf("\n\n")) >= 0) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const dataLines = frame
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).replace(/^ /, ""));
          if (dataLines.length > 0) {
            handlers.onMessage(dataLines.join("\n"));
          }
        }
      }
    } catch {
      if (!cancelled) handlers.onError?.();
    }
  })();

  return {
    close: () => {
      cancelled = true;
      controller.abort();
    },
  };
}
