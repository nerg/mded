import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { config } from "./config.js";
import { authRouter } from "./routes/auth.routes.js";
import { notesRouter } from "./routes/notes.routes.js";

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
