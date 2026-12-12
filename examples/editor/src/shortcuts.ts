// DOM-free keyboard-shortcut helpers, so the key mapping is unit-testable.

/**
 * What a keydown asks of the edit history: Cmd/Ctrl+Z undoes, Shift+Cmd/Ctrl+Z
 * redoes, and so does Ctrl+Y (the Windows redo). `null` for any other key.
 */
export function undoRedoShortcut(e: {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): "undo" | "redo" | null {
  // AltGr reports Ctrl+Alt, and on some layouts that types a character.
  if (e.altKey || !(e.metaKey || e.ctrlKey)) return null;
  // The character the key types, so AZERTY and Dvorak keep their own Z (and
  // Dvorak's ";", which sits where QWERTY has Z, stays a ";"). A layout with
  // no Latin letters (Cyrillic, Greek, …) types nothing in ASCII, so there the
  // key's QWERTY position stands in.
  const key = /^[\x20-\x7e]$/.test(e.key)
    ? e.key.toLowerCase()
    : e.code.replace(/^Key/, "").toLowerCase();
  if (key === "z") return e.shiftKey ? "redo" : "undo";
  // Cmd+Y stays the browser's (it opens the history on macOS).
  if (key === "y" && e.ctrlKey && !e.metaKey && !e.shiftKey) return "redo";
  return null;
}

// <input> types that hold no text, so the browser has no undo of its own there.
const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/**
 * True when the focused element edits text, where undo and redo belong to the
 * browser's own text history. A slider or a checkbox keeps focus after a click
 * but has no such history, so the editor's shortcuts still apply there.
 */
export function editsText(el: {
  tagName: string;
  type?: string;
  isContentEditable?: boolean;
}): boolean {
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && !NON_TEXT_INPUT_TYPES.has(el.type ?? "text");
}
