import { create } from "zustand";
import { api } from "../lib/api";
import {
  DEFAULT_NOTE_CATEGORY,
  decryptNote,
  encryptNote,
  extractTitle,
  type NoteCategory,
  type NotePayload,
} from "../lib/crypto";

export interface Note extends NotePayload {
  id: string;
  updatedAt: string;
  createdAt: string;
}

interface NotesState {
  notes: Note[];
  selectedId: string | null;
  activeCategory: NoteCategory;
  search: string;
  loading: boolean;
  loadAll: (dek: CryptoKey) => Promise<void>;
  select: (id: string | null) => void;
  setActiveCategory: (category: NoteCategory) => void;
  setSearch: (q: string) => void;
  createNote: (dek: CryptoKey, category: NoteCategory) => Promise<string>;
  updateContent: (dek: CryptoKey, id: string, content: string) => Promise<void>;
  moveNote: (dek: CryptoKey, id: string, category: NoteCategory) => Promise<void>;
  setPinned: (dek: CryptoKey, id: string, pinned: boolean) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
  importNote: (dek: CryptoKey, title: string, content: string, category: NoteCategory) => Promise<void>;
  reset: () => void;
}

const LAST_LOCATION_KEY = "mded-last-note";

function readLastLocation(): { activeCategory: NoteCategory; selectedId: string | null } {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_LOCATION_KEY) ?? "null");
    return {
      activeCategory: saved?.category === "work" || saved?.category === "private" ? saved.category : DEFAULT_NOTE_CATEGORY,
      selectedId: typeof saved?.noteId === "string" ? saved.noteId : null,
    };
  } catch {
    return { activeCategory: DEFAULT_NOTE_CATEGORY, selectedId: null };
  }
}

let loadEpoch = 0;
let inFlightLoad: Promise<void> | null = null;
let queuedLoad: Promise<void> | null = null;
let queuedDek: CryptoKey | null = null;

export const useNotesStore = create<NotesState>((set, get) => ({
  notes: [],
  ...readLastLocation(),
  search: "",
  loading: false,

  loadAll(dek) {
    if (!inFlightLoad) {
      const load: Promise<void> = fetchAndMerge(dek, loadEpoch).finally(() => {
        if (inFlightLoad === load) inFlightLoad = null;
      });
      inFlightLoad = load;
      return load;
    }
    // A fetch is already running but may have started before the latest
    // remote save: queue one more fetch instead of dropping this request.
    queuedDek = dek;
    if (!queuedLoad) {
      const epoch = loadEpoch;
      queuedLoad = inFlightLoad
        .catch(() => undefined)
        .then(() => {
          queuedLoad = null;
          const key = queuedDek;
          queuedDek = null;
          if (epoch !== loadEpoch || !key) return;
          return get().loadAll(key);
        });
    }
    return queuedLoad;
  },

  select(id) {
    set({ selectedId: id });
  },

  setActiveCategory(category) {
    set((state) => state.activeCategory === category ? state : {
      activeCategory: category,
      selectedId: null,
    });
  },

  setSearch(q) {
    set({ search: q });
  },

  createNote(dek, category) {
    const content = "";
    return addNote(dek, { title: extractTitle(content), content, category });
  },

  updateContent(dek, id, content) {
    return saveNote(dek, id, { title: extractTitle(content), content });
  },

  moveNote(dek, id, category) {
    return saveNote(dek, id, { category });
  },

  setPinned(dek, id, pinned) {
    return saveNote(dek, id, { pinned }, false);
  },

  async deleteNote(id) {
    await api.deleteNote(id);
    const remaining = get().notes.filter((n) => n.id !== id);
    set({
      notes: remaining,
      selectedId: get().selectedId === id ? null : get().selectedId,
    });
  },

  async importNote(dek, title, content, category) {
    await addNote(dek, { title, content, category });
  },

  reset() {
    loadEpoch++;
    inFlightLoad = null;
    queuedLoad = null;
    queuedDek = null;
    set({
      notes: [],
      ...readLastLocation(),
      search: "",
      loading: false,
    });
  },
}));

// Remember the open tab/note so the next launch reopens it. The restored
// selection is dropped by the first load if the note no longer exists.
useNotesStore.subscribe((state, prev) => {
  if (state.activeCategory === prev.activeCategory && state.selectedId === prev.selectedId) return;
  try {
    localStorage.setItem(
      LAST_LOCATION_KEY,
      JSON.stringify({ category: state.activeCategory, noteId: state.selectedId })
    );
  } catch {
    // Storage may be unavailable (private mode, quota); not critical.
  }
});

async function fetchAndMerge(dek: CryptoKey, epoch: number): Promise<void> {
  const before = new Map(useNotesStore.getState().notes.map((note) => [note.id, note]));
  useNotesStore.setState({ loading: true });
  try {
    const raw = await api.listNotes();
    const decrypted = await Promise.all(
      raw.map(async (n) => {
        const payload = await decryptNote(dek, n.ciphertext, n.iv);
        return {
          id: n.id,
          ...payload,
          updatedAt: n.updated_at,
          createdAt: n.created_at,
        } satisfies Note;
      })
    );
    if (epoch !== loadEpoch) return;
    useNotesStore.setState((state) => {
      const merged = new Map(decrypted.map((note) => [note.id, note]));
      // The response can predate local writes that completed during this fetch.
      const currentIds = new Set(state.notes.map((note) => note.id));
      for (const id of before.keys()) {
        if (!currentIds.has(id)) merged.delete(id);
      }
      for (const note of state.notes) {
        if (before.get(note.id) !== note || pendingWrites.has(note.id)) merged.set(note.id, note);
      }
      const selected = state.selectedId ? merged.get(state.selectedId) : undefined;
      return {
        notes: [...merged.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        selectedId: selected?.id ?? null,
        activeCategory: selected?.category ?? state.activeCategory,
        loading: false,
      };
    });
  } catch (err) {
    if (epoch === loadEpoch) useNotesStore.setState({ loading: false });
    throw err;
  }
}

async function addNote(dek: CryptoKey, payload: NotePayload): Promise<string> {
  const created = await api.createNote(await encryptNote(dek, payload));
  const note: Note = {
    ...payload,
    id: created.id,
    updatedAt: created.updated_at,
    createdAt: created.created_at,
  };
  useNotesStore.setState((state) => ({
    notes: [note, ...state.notes],
    selectedId: state.activeCategory === note.category ? note.id : state.selectedId,
  }));
  return note.id;
}

const pendingWrites = new Map<string, Promise<void>>();

async function saveNote(
  dek: CryptoKey,
  id: string,
  changes: Partial<NotePayload>,
  touch = true
): Promise<void> {
  async function persist() {
    const note = useNotesStore.getState().notes.find((n) => n.id === id);
    if (!note) throw new Error("Note introuvable.");
    const { title, content, category, pinned } = note;
    const payload = { title, content, category, pinned, ...changes };
    const updated = await api.updateNote(id, { ...(await encryptNote(dek, payload)), touch });
    useNotesStore.setState((state) => ({
      notes: state.notes
        .map((n) => (n.id === id ? { ...n, ...payload, updatedAt: updated.updated_at } : n))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
      activeCategory: state.selectedId === id ? payload.category : state.activeCategory,
    }));
  }

  // A move and an autosave replace the same ciphertext; each must start from the last saved payload.
  const previous = pendingWrites.get(id);
  const write = previous ? previous.then(persist, persist) : persist();
  pendingWrites.set(id, write);
  try {
    await write;
  } finally {
    if (pendingWrites.get(id) === write) pendingWrites.delete(id);
  }
}
