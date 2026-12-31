import { useMemo, useRef, useState } from "react";
import { useNotesStore, type Note } from "../store/notesStore";
import { useAuthStore } from "../store/authStore";
import { useUIStore } from "../store/uiStore";
import { extractTitle } from "../lib/crypto";
import { noteSearchPattern } from "../lib/noteSearch";
import { markdownSearchText } from "../lib/markdown";
import { ThemeSwitcher } from "./ThemeSwitcher";

const noteTabs = [
  { category: "private", label: "Privé" },
  { category: "work", label: "Travail" },
] as const;

const searchableText = new WeakMap<Note, string>();

function matchesSearch(note: Note, query: RegExp): boolean {
  if (query.test(note.title) || query.test(note.content)) return true;
  let text = searchableText.get(note);
  if (text === undefined) {
    text = markdownSearchText(note.content);
    searchableText.set(note, text);
  }
  return query.test(text);
}

function relativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  return `il y a ${days} j`;
}

function NoteItem({ note, selected, onSelect }: {
  note: Note;
  selected: boolean;
  onSelect: () => void;
}) {
  const dek = useAuthStore((s) => s.dek);
  const setPinned = useNotesStore((s) => s.setPinned);
  const [pinState, setPinState] = useState<"idle" | "saving" | "error">("idle");
  const pinLabel = note.pinned ? "Désépingler" : "Épingler";

  async function handlePin() {
    if (!dek || pinState === "saving") return;
    setPinState("saving");
    try {
      await setPinned(dek, note.id, !note.pinned);
      setPinState("idle");
    } catch (err) {
      console.error("Échec de la modification de l'épinglage :", err);
      setPinState("error");
    }
  }

  return (
    <div className={`note-row${selected ? " active" : ""}`}>
      <button type="button" className="note-item" onClick={onSelect}>
        <span className="note-item-title">{note.title}</span>
        <span className="note-item-meta">{relativeTime(note.updatedAt)}</span>
      </button>
      <button
        type="button"
        className="note-item-pin"
        onClick={handlePin}
        aria-disabled={!dek || pinState === "saving"}
        aria-pressed={!!note.pinned}
        aria-label={`Épingler « ${note.title} »`}
        title={pinLabel}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path
            d="M8 3h8a1 1 0 0 1 0 2c-1 0-1.5.8-1.5 2v3c0 1.5 3.5 2 3.5 5v1H6v-1c0-3 3.5-3.5 3.5-5V7c0-1.2-.5-2-1.5-2a1 1 0 0 1 0-2Z M12 16v5"
            transform="rotate(45 12 12)"
          />
        </svg>
      </button>
      {pinState === "error" && (
        <span className="note-item-pin-error" role="alert">Épinglage impossible.</span>
      )}
    </div>
  );
}

export function Sidebar() {
  const allNotes = useNotesStore((s) => s.notes);
  const activeCategory = useNotesStore((s) => s.activeCategory);
  const setActiveCategory = useNotesStore((s) => s.setActiveCategory);
  const search = useNotesStore((s) => s.search);
  const setSearch = useNotesStore((s) => s.setSearch);
  // Zustand/useSyncExternalStore requires a selector to return a stable
  // reference across repeated calls with the same state - a store method
  // that builds a new filtered array every call breaks that and crashes the
  // whole app ("getSnapshot should be cached") as soon as the search box is
  // non-empty. Derive the filtered list locally instead, memoized.
  const notes = useMemo(() => {
    const pattern = noteSearchPattern(search);
    const query = pattern ? new RegExp(pattern, "iu") : null;
    return allNotes
      .filter(
        (n) => n.category === activeCategory
          && (!query || matchesSearch(n, query))
      )
      // Stable sort: pinned notes first, each group keeps the recency order.
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  }, [allNotes, activeCategory, search]);
  const selectedId = useNotesStore((s) => s.selectedId);
  const select = useNotesStore((s) => s.select);
  const createNote = useNotesStore((s) => s.createNote);
  const importNote = useNotesStore((s) => s.importNote);

  const email = useAuthStore((s) => s.email);
  const dek = useAuthStore((s) => s.dek);
  const logout = useAuthStore((s) => s.logout);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const closeSidebarOnMobile = useUIStore((s) => s.closeSidebarOnMobile);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleNewNote() {
    if (!dek) return;
    await createNote(dek, activeCategory);
    if (useNotesStore.getState().activeCategory === activeCategory) closeSidebarOnMobile();
  }

  function handleTabKey(e: React.KeyboardEvent<HTMLDivElement>) {
    let category = activeCategory;
    if (e.key === "Home") category = "private";
    else if (e.key === "End") category = "work";
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      category = activeCategory === "private" ? "work" : "private";
    } else return;

    e.preventDefault();
    setActiveCategory(category);
    e.currentTarget.querySelector<HTMLButtonElement>(`#notes-tab-${category}`)?.focus();
  }

  function handleSelect(id: string) {
    select(id);
    closeSidebarOnMobile();
  }

  async function handleImportFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !dek) return;
    for (const file of Array.from(files)) {
      const text = await file.text();
      const title = extractTitle(text) || file.name.replace(/\.md$/i, "");
      await importNote(dek, title, text, activeCategory);
    }
    e.target.value = "";
    if (useNotesStore.getState().activeCategory === activeCategory) closeSidebarOnMobile();
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="brand">
          <span className="brand-name">
            <span className="brand-md">md</span>
            <span className="brand-ed">ed</span>
          </span>
        </span>
        <div className="sidebar-header-actions">
          <button className="icon-btn primary" onClick={handleNewNote} title="Nouvelle note">
            + Note
          </button>
          <button
            className="icon-btn"
            onClick={toggleSidebar}
            title="Masquer la barre latérale (Ctrl/Cmd+B)"
          >
            «
          </button>
        </div>
      </div>

      <div className="sidebar-tabs" role="tablist" aria-label="Catégories de notes" onKeyDown={handleTabKey}>
        {noteTabs.map(({ category, label }) => (
          <button
            key={category}
            id={`notes-tab-${category}`}
            type="button"
            role="tab"
            aria-selected={category === activeCategory}
            aria-controls={`notes-panel-${category}`}
            tabIndex={category === activeCategory ? 0 : -1}
            onClick={() => setActiveCategory(category)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {category === "work" ? (
                <path d="M3 8h18v12H3z M8 8V5h8v3 M3 12c6 3 12 3 18 0" />
              ) : (
                <path d="M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4 M12 15v2" />
              )}
            </svg>
            {label}
          </button>
        ))}
      </div>

      <div className="sidebar-search">
        <input
          type="search"
          placeholder="Rechercher…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="sidebar-import">
        <button className="link-btn" onClick={() => fileInputRef.current?.click()}>
          Importer des fichiers .md
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,text/markdown,text/plain"
          multiple
          hidden
          onChange={handleImportFiles}
        />
      </div>

      {noteTabs.map(({ category }) => (
        <div
          key={category}
          className="note-list"
          role="tabpanel"
          id={`notes-panel-${category}`}
          aria-labelledby={`notes-tab-${category}`}
          hidden={category !== activeCategory}
          tabIndex={notes.length === 0 ? 0 : undefined}
        >
          {category === activeCategory && (notes.length === 0 ? (
            <p className="empty-hint">{search.trim() ? "Aucune note trouvée." : "Aucune note."}</p>
          ) : notes.map((n) => (
            <NoteItem
              key={n.id}
              note={n}
              selected={n.id === selectedId}
              onSelect={() => handleSelect(n.id)}
            />
          )))}
        </div>
      ))}

      <div className="sidebar-footer">
        <span className="user-email" title={email ?? ""}>
          {email}
        </span>
        <ThemeSwitcher />
        <button className="link-btn" onClick={() => logout()}>
          Déconnexion
        </button>
      </div>
    </aside>
  );
}
