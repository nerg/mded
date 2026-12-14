import dotenv from "dotenv";

// Local dev: loads `.env` (gitignored, personal) if present.
dotenv.config();

// Deployment fallback for hosts that only let you specify a git repo + build
// command + run command, with no UI to set environment variables (e.g. some
// shared-hosting "Node.js app" panels). `.env.deploy` is a *committed* file
// (NOT gitignored, unlike `.env`) read with lower priority than real env vars
// or a local `.env` - dotenv never overwrites a variable that's already set,
// so this only fills in values nothing else provided.
//
// IMPORTANT: since this file is committed to git, it must only ever contain
// real secrets in a PRIVATE repository. If you have a way to set real
// environment variables on your host, prefer that and leave `.env.deploy`
// with placeholder values instead.
dotenv.config({ path: "server/.env.deploy" });
dotenv.config({ path: ".env.deploy" });

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProd: process.env.NODE_ENV === "production",
  db: {
    host: required("DB_HOST", "127.0.0.1"),
    port: Number(process.env.DB_PORT ?? 3306),
    database: required("DB_NAME", "mded"),
    user: required("DB_USER", "mded"),
    password: required("DB_PASSWORD", ""),
  },
  jwt: {
    accessSecret: required("JWT_ACCESS_SECRET"),
    refreshSecret: required("JWT_REFRESH_SECRET"),
    accessTtl: "15m",
    refreshTtlSeconds: 60 * 60 * 24 * 7, // 7 days
  },
  corsOrigins: (process.env.CORS_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((s) => s.trim()),
  cookieSecure: process.env.COOKIE_SECURE === "true",
};
