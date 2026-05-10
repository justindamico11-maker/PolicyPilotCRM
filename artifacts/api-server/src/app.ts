import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

app.use(cors({ credentials: true, origin: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Use publishableKeyFromHost so that multi-domain / custom-domain flows
// resolve the correct key automatically, with the env-var key as a
// fallback for dev instances where the host may not match any Clerk domain.
// If publishableKeyFromHost can't derive a key (returns falsy), fall back
// to the env var directly so dev sessions are never blocked by an empty key.
app.use(
  clerkMiddleware((req) => {
    const host = getClerkProxyHost(req) ?? "";
    const derived = publishableKeyFromHost(host, process.env.CLERK_PUBLISHABLE_KEY);
    const publishableKey = derived || process.env.CLERK_PUBLISHABLE_KEY;
    return { publishableKey };
  }),
);

app.use("/api", router);

export default app;
