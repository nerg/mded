import type { NextFunction, Request, Response } from "express";
import crypto from "node:crypto";
import { config } from "../config.js";

const CSRF_COOKIE = "csrf_token";
const CSRF_HEADER = "x-csrf-token";

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function setCsrfCookie(res: Response, token: string) {
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false, // must be readable by client JS to echo back in header
    secure: config.cookieSecure,
    sameSite: "strict",
    path: "/",
  });
}

// Double-submit cookie pattern: the cookie is readable only by our own origin
// (SameSite=strict + CORS lockdown), so a cross-site request cannot read it
// to set the matching header. Applies to all state-changing verbs.
export function requireCsrf(req: Request, res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    next();
    return;
  }
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  const headerToken = req.headers[CSRF_HEADER];
  const cookieBuf = typeof cookieToken === "string" ? Buffer.from(cookieToken) : null;
  const headerBuf = typeof headerToken === "string" ? Buffer.from(headerToken) : null;
  if (
    !cookieBuf ||
    !headerBuf ||
    cookieBuf.length !== headerBuf.length ||
    !crypto.timingSafeEqual(cookieBuf, headerBuf)
  ) {
    res.status(403).json({ error: "Invalid CSRF token." });
    return;
  }
  next();
}

export { CSRF_COOKIE };
