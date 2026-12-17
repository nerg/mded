import mysql from "mysql2/promise";
import { config } from "../config.js";

const rawPool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  database: config.db.database,
  user: config.db.user,
  password: config.db.password,
  waitForConnections: true,
  connectionLimit: 10,
  // mysql2 only applies `idleTimeout` to connections above `maxIdle` (which
  // defaults to `connectionLimit`), so by default idle connections are kept
  // forever - until the MySQL server (wait_timeout) or the network silently
  // drops them, and the next query on one fails. Close them ourselves instead.
  maxIdle: 0,
  idleTimeout: 30_000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10_000,
  // Dates handled as strings to avoid timezone surprises; app does not rely on DB-side date math.
  dateStrings: true,
});

const STALE_CONNECTION_CODES = new Set(["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "EPIPE", "ETIMEDOUT"]);

function isStaleConnectionError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && STALE_CONNECTION_CODES.has(code);
}

async function query(sql: string, values?: unknown[]) {
  try {
    return await rawPool.query(sql, values);
  } catch (err) {
    // The failed connection has been evicted from the pool, so a retry gets a
    // fresh one. Only reads are retried: a write may have been applied before
    // the connection dropped, and must not be replayed.
    if (isStaleConnectionError(err) && /^\s*select\b/i.test(sql)) {
      return rawPool.query(sql, values);
    }
    throw err;
  }
}

export const pool = {
  query,
  getConnection: () => rawPool.getConnection(),
  end: () => rawPool.end(),
};
