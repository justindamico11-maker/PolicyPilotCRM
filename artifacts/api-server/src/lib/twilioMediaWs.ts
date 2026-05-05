/**
 * WebSocket handler for Twilio Media Streams.
 * Twilio dials the agent, the agent answers, the bridged-call TwiML opens
 * <Start><Stream/></Start> with our session UUID as a Parameter, and Twilio
 * connects to wss://<our host>/api/twilio/media. From there we receive
 * 20ms μ-law frames per leg of the call.
 */
import type { IncomingMessage } from "http";
import type { Server as HttpServer } from "http";
import { WebSocketServer, type WebSocket } from "ws";
import {
  attachStreamToSession,
  getCoachByStream,
} from "./coach";
import { logger } from "./logger";

type TwilioStartFrame = {
  event: "start";
  start: {
    streamSid: string;
    callSid?: string;
    customParameters?: Record<string, string>;
    tracks?: string[];
  };
};

type TwilioMediaFrame = {
  event: "media";
  streamSid: string;
  media: {
    track: "inbound" | "outbound";
    chunk: string;
    timestamp: string;
    payload: string;
  };
};

type TwilioStopFrame = {
  event: "stop";
  streamSid: string;
};

type AnyTwilioFrame = TwilioStartFrame | TwilioMediaFrame | TwilioStopFrame | { event: "connected" } | { event: "mark"; streamSid: string };

export function attachTwilioMediaWss(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (req, socket, head) => {
    if (!req.url) {
      socket.destroy();
      return;
    }
    const path = req.url.split("?")[0];
    if (path !== "/api/twilio/media") return; // let Vite/HMR or anyone else handle other upgrades

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    let streamSid = "";
    logger.info({ ip: req.socket.remoteAddress }, "Twilio media WS connected");

    ws.on("message", (raw) => {
      let frame: AnyTwilioFrame;
      try {
        frame = JSON.parse(raw.toString()) as AnyTwilioFrame;
      } catch {
        return;
      }

      switch (frame.event) {
        case "connected":
          // protocol handshake — nothing to do
          break;
        case "start": {
          const start = (frame as TwilioStartFrame).start;
          streamSid = start.streamSid;
          const sessionId = start.customParameters?.["sessionId"];
          if (!sessionId) {
            logger.warn({ streamSid }, "Twilio stream started without sessionId — closing");
            ws.close(1008, "Missing sessionId");
            return;
          }
          const coach = attachStreamToSession(sessionId, streamSid);
          if (!coach) {
            logger.warn({ sessionId, streamSid }, "No active coach for sessionId — closing stream");
            ws.close(1008, "Unknown session");
            return;
          }
          logger.info({ streamSid, sessionId, callSid: start.callSid }, "Media stream started");
          break;
        }
        case "media": {
          const m = frame as TwilioMediaFrame;
          if (!streamSid) streamSid = m.streamSid;
          const coach = getCoachByStream(streamSid);
          if (!coach) return;
          coach.ingestAudio(m.media.track, m.media.payload);
          break;
        }
        case "stop": {
          const coach = streamSid ? getCoachByStream(streamSid) : undefined;
          if (coach) {
            void coach.end();
          }
          try { ws.close(); } catch { /* ignore */ }
          break;
        }
        default:
          break;
      }
    });

    ws.on("close", () => {
      logger.info({ streamSid }, "Twilio media WS closed");
      const coach = streamSid ? getCoachByStream(streamSid) : undefined;
      if (coach) void coach.end();
    });

    ws.on("error", (err) => {
      logger.warn({ err, streamSid }, "Twilio media WS error");
    });
  });
}
