import { useMemo, useRef } from "react";
import { useNotesStore } from "../store/notesStore";
import { useAuthStore } from "../store/authStore";
import { useUIStore } from "../store/uiStore";
import { extractTitle } from "../lib/crypto";
import { ThemeSwitcher } from "./ThemeSwitcher";

const noteTabs = [
  { category: "private", label: "Privé" },
  { category: "work", label: "Travail" },
] as const;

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

export function PinIcon({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      className={className}
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <path d="M12 17v5 M9 3h6 M10 3v7l-4 4v3h12v-3l-4-4V3" />
    </svg>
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
    const q = search.trim().toLowerCase();
    return allNotes
      .filter(
        (n) => n.category === activeCategory
          && (!q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q))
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
            <button
              key={n.id}
              className={`note-item ${n.id === selectedId ? "active" : ""}`}
              onClick={() => handleSelect(n.id)}
            >
              <span className="note-item-title">
                {n.pinned && <PinIcon className="note-item-pin" title="Épinglée" />}
                {n.title}
              </span>
              <span className="note-item-meta">{relativeTime(n.updatedAt)}</span>
            </button>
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
