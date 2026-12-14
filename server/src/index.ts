import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { authRouter } from "./routes/auth.routes.js";
import { notesRouter } from "./routes/notes.routes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();

// Trust the first proxy (e.g. nginx/reverse proxy) when running behind one.
app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
      },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
  })
);

app.use(
  cors({
    origin: config.corsOrigins,
    credentials: true,
  })
);

app.use(cookieParser());
app.use(express.json({ limit: "2mb" })); // notes are encrypted blobs; cap payload size

const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(globalLimiter);

app.use("/api/auth", authRouter);
app.use("/api/notes", notesRouter);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

// Serve the built frontend (client/dist) from this same process/port when
// it's present alongside the server build - lets a single "build + start"
// command (no separate static hosting) serve both the API and the app, e.g.
// on shared hosts that only accept a git repo + build command + run command.
const clientDist = path.resolve(__dirname, "../../client/dist");
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  // SPA fallback: any non-API GET that didn't match a static file goes to
  // index.html so client-side routing (react-router) handles deep links.
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(clientDist, "index.html"));
  });
} else {
  console.log("client/dist not found - running API-only (no frontend build to serve).");
}

// Centralized error handler - never leak stack traces or internals.
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _next: express.NextFunction
  ) => {
    console.error(err);
    res.status(500).json({ error: "Internal server error." });
  }
);

app.listen(config.port, () => {
  console.log(`mded server listening on port ${config.port}`);
});
