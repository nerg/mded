import { Router } from "express";
import argon2 from "argon2";
import { v4 as uuid } from "uuid";
import rateLimit from "express-rate-limit";
import { pool } from "../db/pool.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { config } from "../config.js";
import { loginSchema, registerSchema } from "../utils/validation.js";
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
} from "../utils/jwt.js";
import { generateCsrfToken, setCsrfCookie } from "../middleware/csrf.js";
import { requireAuth } from "../middleware/auth.js";

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts, please try again later." },
});

const MAX_FAILED_ATTEMPTS = 8;
const LOCK_DURATION_MS = 15 * 60 * 1000;

function accessCookieOptions() {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "strict" as const,
    path: "/",
    maxAge: 15 * 60 * 1000,
  };
}

function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "strict" as const,
    path: "/api/auth",
    maxAge: config.jwt.refreshTtlSeconds * 1000,
  };
}

async function issueSession(res: import("express").Response, userId: string, email: string) {
  const accessToken = signAccessToken({ sub: userId, email });
  const refreshToken = generateRefreshToken();
  const refreshHash = hashRefreshToken(refreshToken);
  const expiresAt = new Date(Date.now() + config.jwt.refreshTtlSeconds * 1000);

  await pool.query(
    "INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)",
    [uuid(), userId, refreshHash, expiresAt]
  );

  const csrfToken = generateCsrfToken();
  res.cookie("access_token", accessToken, accessCookieOptions());
  res.cookie("refresh_token", refreshToken, refreshCookieOptions());
  setCsrfCookie(res, csrfToken);
}

// POST /api/auth/register
authRouter.post("/register", authLimiter, asyncHandler(async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid registration data." });
    return;
  }
  const { email, password, mkSalt, wrappedDek, wrappedDekIv } = parsed.data;

  const [existing] = await pool.query("SELECT id FROM users WHERE email = ?", [
    email,
  ]);
  if (Array.isArray(existing) && existing.length > 0) {
    // Avoid confirming/denying account existence precisely, but registration
    // UX requires some signal; keep message generic.
    res.status(409).json({ error: "Unable to create account with these details." });
    return;
  }

  const authHash = await argon2.hash(password, { type: argon2.argon2id });
  const id = uuid();
  await pool.query(
    `INSERT INTO users (id, email, auth_hash, mk_salt, wrapped_dek, wrapped_dek_iv)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, email, authHash, mkSalt, wrappedDek, wrappedDekIv]
  );

  await issueSession(res, id, email);
  res.status(201).json({ id, email });
}));

// GET /api/auth/salt?email=...
// Returns the PBKDF2 salt (and whether the account exists) so the client can
// derive its master key before/while authenticating. Reveals only a salt,
// never anything secret. Rate limited to slow down enumeration.
authRouter.get("/salt", authLimiter, asyncHandler(async (req, res) => {
  const email = String(req.query.email ?? "");
  if (!email) {
    res.status(400).json({ error: "Email is required." });
    return;
  }
  const [rows] = await pool.query(
    "SELECT mk_salt FROM users WHERE email = ?",
    [email]
  );
  const user = Array.isArray(rows) ? (rows[0] as { mk_salt: string } | undefined) : undefined;
  // Return a deterministic, fake-but-stable salt for unknown emails so the
  // response timing/shape doesn't leak whether the account exists.
  const salt = user?.mk_salt ?? hashRefreshToken(email).slice(0, 32);
  res.json({ mkSalt: salt });
}));

// POST /api/auth/login
authRouter.post("/login", authLimiter, asyncHandler(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid login data." });
    return;
  }
  const { email, password } = parsed.data;

  const [rows] = await pool.query("SELECT * FROM users WHERE email = ?", [email]);
  const user = Array.isArray(rows) ? (rows[0] as any) : undefined;

  if (!user) {
    // Perform a dummy hash to keep timing consistent with the real path.
    await argon2.hash(password, { type: argon2.argon2id }).catch(() => undefined);
    res.status(401).json({ error: "Invalid email or password." });
    return;
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    res.status(423).json({ error: "Account temporarily locked. Try again later." });
    return;
  }

  const valid = await argon2.verify(user.auth_hash, password);
  if (!valid) {
    const attempts = user.failed_attempts + 1;
    const lockedUntil =
      attempts >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_DURATION_MS) : null;
    await pool.query(
      "UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?",
      [attempts, lockedUntil, user.id]
    );
    res.status(401).json({ error: "Invalid email or password." });
    return;
  }

  await pool.query(
    "UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?",
    [user.id]
  );

  await issueSession(res, user.id, user.email);
  res.json({
    id: user.id,
    email: user.email,
    mkSalt: user.mk_salt,
    wrappedDek: user.wrapped_dek,
    wrappedDekIv: user.wrapped_dek_iv,
  });
}));

// POST /api/auth/refresh
authRouter.post("/refresh", asyncHandler(async (req, res) => {
  const token = req.cookies?.refresh_token;
  if (!token) {
    res.status(401).json({ error: "No refresh token." });
    return;
  }
  const tokenHash = hashRefreshToken(token);
  const [rows] = await pool.query(
    "SELECT * FROM refresh_tokens WHERE token_hash = ? AND revoked = 0",
    [tokenHash]
  );
  const record = Array.isArray(rows) ? (rows[0] as any) : undefined;
  if (!record || new Date(record.expires_at).getTime() < Date.now()) {
    res.status(401).json({ error: "Refresh token invalid or expired." });
    return;
  }

  // Rotate: revoke old, issue new (mitigates replay of stolen refresh tokens).
  await pool.query("UPDATE refresh_tokens SET revoked = 1 WHERE id = ?", [record.id]);

  const [userRows] = await pool.query("SELECT id, email FROM users WHERE id = ?", [
    record.user_id,
  ]);
  const user = Array.isArray(userRows) ? (userRows[0] as any) : undefined;
  if (!user) {
    res.status(401).json({ error: "User not found." });
    return;
  }

  await issueSession(res, user.id, user.email);
  res.json({ ok: true });
}));

// GET /api/auth/me
authRouter.get("/me", requireAuth, asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    "SELECT id, email, mk_salt, wrapped_dek, wrapped_dek_iv FROM users WHERE id = ?",
    [req.user!.id]
  );
  const user = Array.isArray(rows) ? (rows[0] as any) : undefined;
  if (!user) {
    res.status(404).json({ error: "User not found." });
    return;
  }
  res.json({
    id: user.id,
    email: user.email,
    mkSalt: user.mk_salt,
    wrappedDek: user.wrapped_dek,
    wrappedDekIv: user.wrapped_dek_iv,
  });
}));

// POST /api/auth/logout
authRouter.post("/logout", asyncHandler(async (req, res) => {
  const token = req.cookies?.refresh_token;
  if (token) {
    const tokenHash = hashRefreshToken(token);
    await pool.query("UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?", [
      tokenHash,
    ]);
  }
  res.clearCookie("access_token", { path: "/" });
  res.clearCookie("refresh_token", { path: "/api/auth" });
  res.clearCookie("csrf_token", { path: "/" });
  res.json({ ok: true });
}));
