import { useEffect } from "react";
import { useAuthStore } from "./store/authStore";
import { useNotesStore } from "./store/notesStore";
import { useUIStore } from "./store/uiStore";
import { AuthPage } from "./components/AuthPage";
import { UnlockScreen } from "./components/UnlockScreen";
import { Sidebar } from "./components/Sidebar";
import { Workspace } from "./components/Workspace";

function MainApp() {
  const dek = useAuthStore((s) => s.dek);
  const loadAll = useNotesStore((s) => s.loadAll);
  const selectedId = useNotesStore((s) => s.selectedId);
  const notes = useNotesStore((s) => s.notes);
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const zenMode = useUIStore((s) => s.zenMode);

  useEffect(() => {
    if (dek) loadAll(dek).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dek]);

  useEffect(() => {
    function handleKeydown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        useUIStore.getState().toggleSidebar();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        useUIStore.getState().toggleZen();
      } else if (e.key === "Escape" && useUIStore.getState().zenMode) {
        useUIStore.getState().exitZen();
      }
    }
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  }, []);

  const selected = notes.find((n) => n.id === selectedId) ?? null;
  const showSidebar = sidebarOpen && !zenMode;
  const showReveal = !sidebarOpen && !zenMode;

  return (
    <div className={`app-shell ${zenMode ? "zen-mode" : ""} ${showSidebar ? "" : "sidebar-collapsed"}`}>
      {showSidebar && <Sidebar />}
      {showSidebar && (
        <div
          className="sidebar-backdrop"
          onClick={() => useUIStore.getState().toggleSidebar()}
          aria-hidden="true"
        />
      )}
      {showReveal && (
        <button
          className="sidebar-reveal"
          onClick={() => useUIStore.getState().toggleSidebar()}
          title="Afficher la barre latérale (Ctrl/Cmd+B)"
        >
          ☰
        </button>
      )}
      {selected ? (
        <Workspace key={selected.id} note={selected} />
      ) : (
        <div className="workspace-empty">
          <p>Sélectionnez une note ou créez-en une nouvelle.</p>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const status = useAuthStore((s) => s.status);
  const checkSession = useAuthStore((s) => s.checkSession);
  const reset = useNotesStore((s) => s.reset);

  useEffect(() => {
    checkSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (status === "guest") reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  if (status === "checking") {
    return <div className="splash">Chargement…</div>;
  }
  if (status === "guest") {
    return <AuthPage />;
  }
  if (status === "locked") {
    return <UnlockScreen />;
  }
  return <MainApp />;
}
