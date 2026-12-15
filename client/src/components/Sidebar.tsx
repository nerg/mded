import { useMemo, useRef } from "react";
import { useNotesStore } from "../store/notesStore";
import { useAuthStore } from "../store/authStore";
import { useUIStore } from "../store/uiStore";
import { extractTitle } from "../lib/crypto";
import { ThemeSwitcher } from "./ThemeSwitcher";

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

export function Sidebar() {
  const allNotes = useNotesStore((s) => s.notes);
  const search = useNotesStore((s) => s.search);
  const setSearch = useNotesStore((s) => s.setSearch);
  // Zustand/useSyncExternalStore requires a selector to return a stable
  // reference across repeated calls with the same state - a store method
  // that builds a new filtered array every call breaks that and crashes the
  // whole app ("getSnapshot should be cached") as soon as the search box is
  // non-empty. Derive the filtered list locally instead, memoized.
  const notes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allNotes;
    return allNotes.filter(
      (n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  }, [allNotes, search]);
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
    await createNote(dek);
    closeSidebarOnMobile();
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
      await importNote(dek, title, text);
    }
    e.target.value = "";
    closeSidebarOnMobile();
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

      <nav className="note-list">
        {notes.length === 0 && <p className="empty-hint">Aucune note.</p>}
        {notes.map((n) => (
          <button
            key={n.id}
            className={`note-item ${n.id === selectedId ? "active" : ""}`}
            onClick={() => handleSelect(n.id)}
          >
            <span className="note-item-title">{n.title}</span>
            <span className="note-item-meta">{relativeTime(n.updatedAt)}</span>
          </button>
        ))}
      </nav>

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
