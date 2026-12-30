import type { IkiPlayer } from "@ikijs/engine";
import { IkiFormatError } from "@ikijs/format";
import { useEffect, useRef, useState } from "react";

import { Inspector } from "./Inspector";
import { PartsTree } from "./PartsTree";
import { Preview } from "./Preview";
import { sampleRequested } from "./sample-layers";
import { editsText, undoRedoShortcut } from "./shortcuts";
import { useEditorStore } from "./store";
import { useReloadPreview } from "./useReloadPreview";

function downloadIki(filename: string, json: string): void {
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// The layer set the editor opens on (the sample's, for `?sample`) is imported
// before the editor is shown: mounted first, it would flash an empty stage. If
// the import fails the editor opens on an empty document, with the error shown.
export function App() {
  const [ready, setReady] = useState(false);
  // StrictMode runs the effect twice, and a second import returns at once
  // while the first is in flight, which would open the editor early.
  const started = useRef(false);
  useEffect(() => {
    if (ready || started.current) return;
    started.current = true;
    void useEditorStore
      .getState()
      .importBundledLayers(sampleRequested() ? "sample" : "default")
      .then(() => setReady(true));
  }, [ready]);

  if (ready) return <Editor />;
  return (
    <p role="status" style={{ margin: "auto", color: "#9a9aa5" }}>
      Rigging a character from its layers…
    </p>
  );
}

// 3-column shell. Editor owns the imperative playerRef and calls the single
// load owner (useReloadPreview) once. Tree (left) + inspector (right) edit the
// document; the center preview + initial load + parameter sliders are fully
// working. Export button validates + downloads the .iki file.
function Editor() {
  const playerRef = useRef<IkiPlayer | null>(null);
  useReloadPreview(playerRef);

  // Undo/redo from the keyboard, doing what the Inspector's buttons do: a
  // press with nothing to undo is the disabled button, so it must not reach
  // the store (whose undo would still abandon a capture session).
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const action = undoRedoShortcut(e);
      if (action === null) return;
      if (e.target instanceof HTMLElement && editsText(e.target)) return;
      e.preventDefault();
      const { doc, undo, redo } = useEditorStore.getState();
      if (action === "undo" && doc.canUndo()) undo();
      if (action === "redo" && doc.canRedo()) redo();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const doc = useEditorStore((s) => s.doc);
  const exportError = useEditorStore((s) => s.exportError);
  const setExportError = useEditorStore((s) => s.setExportError);
  const editError = useEditorStore((s) => s.editError);

  function handleExport() {
    try {
      useEditorStore.getState().prepareForExport();
      const json = doc.serialize();
      downloadIki(`${doc.getModel().name}.iki`, json);
      setExportError(null);
    } catch (e) {
      setExportError(e instanceof IkiFormatError ? e.message : String(e));
    }
  }

  return (
    <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
      <aside
        style={{
          width: 220,
          background: "#1c1d24",
          borderRight: "1px solid #2a2b33",
          padding: "16px 12px",
          overflowY: "auto",
        }}
      >
        <p style={{ margin: "0 0 12px", fontSize: 11, color: "#9a9aa5" }}>
          <a
            href="../"
            target="_blank"
            rel="noreferrer"
            style={{ color: "inherit" }}
          >
            Iki home
          </a>{" "}
          ·{" "}
          <a
            href="https://github.com/zeikar/iki"
            target="_blank"
            rel="noreferrer"
            style={{ color: "inherit" }}
          >
            Star on GitHub
          </a>
          <br />
          Made by{" "}
          <a
            href="https://zeikar.dev/"
            target="_blank"
            rel="noreferrer"
            style={{ color: "inherit" }}
          >
            Singular Gadget Lab
          </a>
        </p>
        <PartsTree />
      </aside>

      <Preview playerRef={playerRef} />

      <aside
        style={{
          width: 260,
          background: "#1c1d24",
          borderLeft: "1px solid #2a2b33",
          padding: "16px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          overflowY: "auto",
        }}
      >
        <Inspector />
        {editError && (
          <p
            style={{
              margin: 0,
              padding: "8px 10px",
              background: "#3a1a1a",
              border: "1px solid #7a2a2a",
              borderRadius: 4,
              color: "#f08080",
              fontSize: 12,
              wordBreak: "break-word",
            }}
          >
            {editError}
          </p>
        )}
        {exportError && (
          <p
            style={{
              margin: 0,
              padding: "8px 10px",
              background: "#3a1a1a",
              border: "1px solid #7a2a2a",
              borderRadius: 4,
              color: "#f08080",
              fontSize: 12,
              wordBreak: "break-word",
            }}
          >
            {exportError}
          </p>
        )}
        <button
          type="button"
          onClick={handleExport}
          style={{ marginTop: "auto" }}
        >
          Export .iki
        </button>
      </aside>
    </div>
  );
}
