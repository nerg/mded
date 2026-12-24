import { useEffect, useRef, useState } from "react";
import { Editor } from "./Editor";
import { Preview } from "./Preview";
import { PinIcon } from "./Sidebar";
import { useDebouncedCallback } from "../hooks/useDebounce";
import { useNotesStore, type Note } from "../store/notesStore";
import { useAuthStore } from "../store/authStore";
import { useUIStore, isMobileLayout } from "../store/uiStore";

type ViewMode = "live" | "source" | "preview";

const MODE_ORDER: ViewMode[] = ["live", "source", "preview"];

function downloadMarkdown(title: string, content: string) {
  const filename = `${title.replace(/[\\/:*?"<>|]+/g, "").trim() || "note"}.md`;
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function Workspace({ note }: { note: Note }) {
  const dek = useAuthStore((s) => s.dek);
  const updateContent = useNotesStore((s) => s.updateContent);
  const moveNote = useNotesStore((s) => s.moveNote);
  const setPinned = useNotesStore((s) => s.setPinned);
  const deleteNote = useNotesStore((s) => s.deleteNote);
  const select = useNotesStore((s) => s.select);

  const [draft, setDraft] = useState<string | null>(null);
  const content = draft ?? note.content;
  const [viewMode, setViewMode] = useState<ViewMode>("live");
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [moveState, setMoveState] = useState<"idle" | "moving" | "error">("idle");
  const [pinState, setPinState] = useState<"idle" | "saving" | "error">("idle");
  const destination = note.category === "private" ? "work" : "private";
  const destinationLabel = destination === "work" ? "Travail" : "Privé";
  const editVersion = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zenMode = useUIStore((s) => s.zenMode);
  const toggleZen = useUIStore((s) => s.toggleZen);
  // Smartphone screens only need direct (live) + minimal mode: no room/need
  // for the source & preview switch.
  const [isMobile] = useState(isMobileLayout);

  useEffect(() => {
    function handleKeydown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && e.key.toLowerCase() === "e" && !isMobile) {
        e.preventDefault();
        setViewMode((m) => MODE_ORDER[(MODE_ORDER.indexOf(m) + 1) % MODE_ORDER.length]);
      }
    }
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  }, [isMobile]);

  // Stop any pending retry when switching notes/unmounting, so it can't fire
  // against a note that's no longer open.
  useEffect(() => {
    return () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [note.id]);

  async function attemptSave(value: string, version: number) {
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    if (!dek) return;
    try {
      await updateContent(dek, note.id, value);
      if (version === editVersion.current) {
        setDraft(null);
        setSaveState("saved");
      }
    } catch (err) {
      // Network blip, expired/revoked session, server down, etc. Surface it
      // instead of failing silently (the edit otherwise only lives in memory
      // and would be lost on the next note switch/reload) and keep retrying
      // until it goes through or the user edits again (which reschedules
      // this same retry with the newer content).
      console.error("Échec de l'enregistrement de la note:", err);
      if (version === editVersion.current) {
        setSaveState("error");
        retryTimer.current = setTimeout(() => attemptSave(value, version), 5000);
      }
    }
  }

  const debouncedSave = useDebouncedCallback(attemptSave, 700);

  function handleChange(value: string) {
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    setDraft(value);
    setSaveState("saving");
    debouncedSave(value, ++editVersion.current);
  }

  async function handleDelete() {
    if (!confirm(`Supprimer définitivement « ${note.title} » ?`)) return;
    await deleteNote(note.id);
    select(null);
  }

  async function handlePin() {
    if (!dek) return;
    setPinState("saving");
    try {
      await setPinned(dek, note.id, !note.pinned);
      setPinState("idle");
    } catch (err) {
      console.error("Échec de l'épinglage de la note :", err);
      setPinState("error");
    }
  }

  async function handleMove() {
    if (!dek) return;
    setMoveState("moving");
    try {
      await moveNote(dek, note.id, destination);
      setMoveState("idle");
    } catch (err) {
      console.error("Échec du déplacement de la note :", err);
      setMoveState("error");
    }
  }

  return (
    <section className="workspace">
      <header className="workspace-toolbar">
        <div className="workspace-title" title={note.title}>
          {note.title}
        </div>
        <div className="workspace-actions">
          {!isMobile && (
            <div className="view-switch" role="tablist" aria-label="Mode d'affichage">
              <button
                className={viewMode === "live" ? "active" : ""}
                onClick={() => setViewMode("live")}
                title="Rendu direct (WYSIWYG) — Ctrl/Cmd+E pour changer de mode"
              >
                Direct
              </button>
              <button
                className={viewMode === "source" ? "active" : ""}
                onClick={() => setViewMode("source")}
                title="Code source markdown — Ctrl/Cmd+E pour changer de mode"
              >
                Source
              </button>
              <button
                className={viewMode === "preview" ? "active" : ""}
                onClick={() => setViewMode("preview")}
                title="Aperçu final — Ctrl/Cmd+E pour changer de mode"
              >
                Aperçu
              </button>
            </div>
          )}
          <span
            className={`save-indicator${saveState === "error" ? " save-indicator-error" : ""}`}
            title={saveState === "error" ? "Nouvelle tentative automatique en cours…" : undefined}
          >
            {saveState === "saving" ? "Enregistrement…" : saveState === "error" ? "⚠ Échec de l'enregistrement" : "Enregistré"}
          </span>
          <button className="icon-btn" onClick={toggleZen} title="Mode minimal (Ctrl/Cmd+Shift+M)">
            Minimal
          </button>
          <button
            className={`icon-btn${note.pinned ? " active" : ""}`}
            onClick={handlePin}
            disabled={pinState === "saving"}
            aria-pressed={!!note.pinned}
            title={note.pinned ? "Retirer du haut de la liste" : "Garder en haut de la liste"}
          >
            <PinIcon />
            {note.pinned ? "Désépingler" : "Épingler"}
          </button>
          {pinState === "error" && <span className="save-indicator" role="alert">Épinglage impossible.</span>}
          <button className="icon-btn" onClick={() => downloadMarkdown(note.title, content)} title="Exporter en .md">
            Exporter
          </button>
          <button
            className="icon-btn"
            onClick={handleMove}
            disabled={moveState === "moving"}
            title={`Déplacer la note vers ${destinationLabel}`}
          >
            {moveState === "moving" ? "Déplacement…" : `Vers ${destinationLabel}`}
          </button>
          {moveState === "error" && <span className="save-indicator" role="alert">Déplacement impossible.</span>}
          <button className="icon-btn danger" onClick={handleDelete} title="Supprimer la note">
            Supprimer
          </button>
        </div>
      </header>
      <div className={`workspace-body mode-${viewMode}`}>
        {viewMode === "preview" ? (
          <div className="pane pane-preview">
            <Preview content={content} />
          </div>
        ) : (
          <div className="pane pane-edit">
            <Editor key={note.id} value={content} onChange={handleChange} mode={viewMode} />
          </div>
        )}
      </div>
      {zenMode && (
        <button className="zen-exit-btn" onClick={toggleZen} title="Quitter le mode minimal (Échap)">
          Quitter le mode minimal
        </button>
      )}
      <footer className="workspace-footer">
        <span>{wordCount(content)} mots</span>
        <span>Mis à jour {new Date(note.updatedAt).toLocaleString("fr-FR")}</span>
      </footer>
    </section>
  );
}
