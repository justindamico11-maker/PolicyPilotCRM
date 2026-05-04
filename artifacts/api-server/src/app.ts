import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import path from "path";
import fs from "fs";
import router from "./routes";
import { logger } from "./lib/logger";

const STATIC_ROOT = path.resolve(process.cwd(), "../mobile/static-build");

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
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

if (fs.existsSync(STATIC_ROOT)) {
  app.use(express.static(STATIC_ROOT, { dotfiles: "allow" }));
  app.get("/{*path}", (_req, res) => {
    res.sendFile(path.join(STATIC_ROOT, "index.html"));
  });
}

export default app;
