import { create } from "zustand";
import { api } from "../lib/api";
import { decryptNote, encryptNote, extractTitle } from "../lib/crypto";

export interface Note {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
  createdAt: string;
}

interface NotesState {
  notes: Note[];
  selectedId: string | null;
  search: string;
  loading: boolean;
  loadAll: (dek: CryptoKey) => Promise<void>;
  select: (id: string | null) => void;
  setSearch: (q: string) => void;
  createNote: (dek: CryptoKey) => Promise<string>;
  updateContent: (dek: CryptoKey, id: string, content: string) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
  importNote: (dek: CryptoKey, title: string, content: string) => Promise<void>;
  filteredNotes: () => Note[];
  reset: () => void;
}

export const useNotesStore = create<NotesState>((set, get) => ({
  notes: [],
  selectedId: null,
  search: "",
  loading: false,

  async loadAll(dek) {
    set({ loading: true });
    try {
      const raw = await api.listNotes();
      const decrypted = await Promise.all(
        raw.map(async (n) => {
          const { title, content } = await decryptNote(dek, n.ciphertext, n.iv);
          return {
            id: n.id,
            title,
            content,
            updatedAt: n.updated_at,
            createdAt: n.created_at,
          } satisfies Note;
        })
      );
      decrypted.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      set({ notes: decrypted, loading: false });
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },

  select(id) {
    set({ selectedId: id });
  },

  setSearch(q) {
    set({ search: q });
  },

  async createNote(dek) {
    const content = "";
    const title = extractTitle(content);
    const { ciphertext, iv } = await encryptNote(dek, { title, content });
    const created = await api.createNote({ ciphertext, iv });
    const note: Note = {
      id: created.id,
      title,
      content,
      updatedAt: created.updated_at,
      createdAt: created.created_at,
    };
    set({ notes: [note, ...get().notes], selectedId: note.id });
    return note.id;
  },

  async updateContent(dek, id, content) {
    const title = extractTitle(content);
    const { ciphertext, iv } = await encryptNote(dek, { title, content });
    const updated = await api.updateNote(id, { ciphertext, iv });
    set({
      notes: get()
        .notes.map((n) => (n.id === id ? { ...n, title, content, updatedAt: updated.updated_at } : n))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    });
  },

  async deleteNote(id) {
    await api.deleteNote(id);
    const remaining = get().notes.filter((n) => n.id !== id);
    set({
      notes: remaining,
      selectedId: get().selectedId === id ? null : get().selectedId,
    });
  },

  async importNote(dek, title, content) {
    const { ciphertext, iv } = await encryptNote(dek, { title, content });
    const created = await api.createNote({ ciphertext, iv });
    const note: Note = {
      id: created.id,
      title,
      content,
      updatedAt: created.updated_at,
      createdAt: created.created_at,
    };
    set({ notes: [note, ...get().notes], selectedId: note.id });
  },

  filteredNotes() {
    const { notes, search } = get();
    if (!search.trim()) return notes;
    const q = search.trim().toLowerCase();
    return notes.filter(
      (n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  },

  reset() {
    set({ notes: [], selectedId: null, search: "", loading: false });
  },
}));
