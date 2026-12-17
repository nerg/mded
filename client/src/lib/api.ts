// Thin fetch wrapper: always sends credentials (httpOnly cookies) and
// automatically attaches the CSRF header (double-submit cookie pattern) on
// state-changing requests.

// In dev (`vite dev`), the client and server run on different ports, so we
// default to the local backend. In production builds, default to a relative
// path ("") so requests go to the same origin that served the page - this
// matches the server now serving the built client itself (single process/
// port), and needs no environment variable at all. Set VITE_API_URL at build
// time only if the API is actually hosted on a different origin.
const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? "http://localhost:4000" : "");

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const csrf = readCookie("csrf_token");
    if (csrf) headers.set("x-csrf-token", csrf);
  }
  if (options.body) headers.set("content-type", "application/json");

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      method,
      headers,
      credentials: "include",
    });
  } catch {
    throw new ApiError(0, "Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.");
  }

  if (res.status === 204) return undefined as T;

  const data = await res.json().catch(() => undefined);
  if (!res.ok) {
    // No JSON `error` field means the response didn't come from our API
    // handlers (e.g. a proxy error page while the server restarts).
    throw new ApiError(
      res.status,
      data?.error ?? `Le serveur est momentanément indisponible (erreur ${res.status}). Réessayez dans un instant.`
    );
  }
  return data as T;
}

export interface AuthResponse {
  id: string;
  email: string;
  mkSalt: string;
  wrappedDek: string;
  wrappedDekIv: string;
}

export const api = {
  getSalt: (email: string) =>
    request<{ mkSalt: string }>(`/api/auth/salt?email=${encodeURIComponent(email)}`),

  register: (body: {
    email: string;
    password: string;
    mkSalt: string;
    wrappedDek: string;
    wrappedDekIv: string;
  }) =>
    request<{ id: string; email: string }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    request<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  me: () => request<AuthResponse>("/api/auth/me"),

  logout: () => request<{ ok: true }>("/api/auth/logout", { method: "POST" }),

  listNotes: () =>
    request<
      Array<{ id: string; ciphertext: string; iv: string; created_at: string; updated_at: string }>
    >("/api/notes"),

  createNote: (body: { ciphertext: string; iv: string }) =>
    request<{ id: string; ciphertext: string; iv: string; created_at: string; updated_at: string }>(
      "/api/notes",
      { method: "POST", body: JSON.stringify(body) }
    ),

  updateNote: (id: string, body: { ciphertext: string; iv: string }) =>
    request<{ id: string; ciphertext: string; iv: string; created_at: string; updated_at: string }>(
      `/api/notes/${id}`,
      { method: "PUT", body: JSON.stringify(body) }
    ),

  deleteNote: (id: string) => request<void>(`/api/notes/${id}`, { method: "DELETE" }),
};
