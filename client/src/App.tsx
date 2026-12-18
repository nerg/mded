import { useEffect, useRef } from "react";
import { useAuthStore } from "./store/authStore";
import { useNotesStore } from "./store/notesStore";
import { useUIStore, isMobileLayout } from "./store/uiStore";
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
    if (!dek) return;
    const key = dek;
    function refresh() {
      if (document.visibilityState === "visible") {
        loadAll(key).catch((err) => console.error("Échec de la synchronisation des notes :", err));
      }
    }

    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [dek, loadAll, selectedId]);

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

  // Edge swipe (left-to-right) opens the sidebar drawer on mobile, where it's
  // too awkward to reach the fixed ☰ button with one hand on a large phone.
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const EDGE_ZONE_PX = 32;
  const SWIPE_THRESHOLD_PX = 50;

  function handleTouchStart(e: React.TouchEvent) {
    if (showSidebar || zenMode || !isMobileLayout()) {
      touchStart.current = null;
      return;
    }
    const touch = e.touches[0];
    touchStart.current = touch.clientX <= EDGE_ZONE_PX ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (dx > SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 2) {
      useUIStore.getState().toggleSidebar();
    }
  }

  return (
    <div
      className={`app-shell ${zenMode ? "zen-mode" : ""} ${showSidebar ? "" : "sidebar-collapsed"}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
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
