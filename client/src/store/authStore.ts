import { create } from "zustand";
import { api, ApiError } from "../lib/api";
import {
  deriveMasterKey,
  generateDek,
  randomHex,
  unwrapDek,
  wrapDek,
} from "../lib/crypto";

type AuthStatus = "checking" | "guest" | "locked" | "unlocked";

interface AuthState {
  status: AuthStatus;
  email: string | null;
  dek: CryptoKey | null;
  error: string | null;
  checkSession: () => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  /** Re-derives the key when the page was reloaded (session cookie still valid, key lost from memory). */
  unlock: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  status: "checking",
  email: null,
  dek: null,
  error: null,

  async checkSession() {
    try {
      const me = await api.me();
      set({ status: "locked", email: me.email });
    } catch {
      set({ status: "guest", email: null });
    }
  },

  async register(email, password) {
    set({ error: null });
    try {
      const mkSalt = randomHex(16);
      const mk = await deriveMasterKey(password, mkSalt);
      const dek = await generateDek();
      const { wrappedDek, wrappedDekIv } = await wrapDek(dek, mk);
      await api.register({ email, password, mkSalt, wrappedDek, wrappedDekIv });
      set({ status: "unlocked", email, dek });
    } catch (err) {
      set({ error: err instanceof ApiError ? err.message : "Échec de la création du compte." });
      throw err;
    }
  },

  async login(email, password) {
    set({ error: null });
    try {
      const res = await api.login({ email, password });
      const mk = await deriveMasterKey(password, res.mkSalt);
      const dek = await unwrapDek(res.wrappedDek, res.wrappedDekIv, mk);
      set({ status: "unlocked", email: res.email, dek });
    } catch (err) {
      set({
        error:
          err instanceof ApiError
            ? err.message
            : "Mot de passe incorrect ou donnée corrompue.",
      });
      throw err;
    }
  },

  async unlock(password) {
    set({ error: null });
    try {
      const me = await api.me();
      const mk = await deriveMasterKey(password, me.mkSalt);
      const dek = await unwrapDek(me.wrappedDek, me.wrappedDekIv, mk);
      set({ status: "unlocked", email: me.email, dek });
    } catch (err) {
      set({ error: "Mot de passe incorrect." });
      throw err;
    }
  },

  async logout() {
    try {
      await api.logout();
    } finally {
      set({ status: "guest", email: null, dek: null });
    }
  },

  clearError() {
    set({ error: null });
  },
}));
