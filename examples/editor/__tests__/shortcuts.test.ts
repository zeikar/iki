import { describe, expect, it } from "vitest";
import { editsText, undoRedoShortcut } from "../src/shortcuts";

const key = (
  k: string,
  mods: Partial<
    Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>
  > = {},
  code = `Key${k.toUpperCase()}`,
) => ({
  key: k,
  code,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("undoRedoShortcut", () => {
  it("undoes on Cmd+Z and on Ctrl+Z", () => {
    expect(undoRedoShortcut(key("z", { metaKey: true }))).toBe("undo");
    expect(undoRedoShortcut(key("z", { ctrlKey: true }))).toBe("undo");
  });

  it("redoes on Shift+Cmd+Z and Shift+Ctrl+Z, whichever case the key arrives in", () => {
    expect(undoRedoShortcut(key("Z", { metaKey: true, shiftKey: true }))).toBe(
      "redo",
    );
    expect(undoRedoShortcut(key("z", { metaKey: true, shiftKey: true }))).toBe(
      "redo",
    );
    expect(undoRedoShortcut(key("Z", { ctrlKey: true, shiftKey: true }))).toBe(
      "redo",
    );
  });

  it("redoes on Ctrl+Y but leaves Cmd+Y to the browser", () => {
    expect(undoRedoShortcut(key("y", { ctrlKey: true }))).toBe("redo");
    expect(undoRedoShortcut(key("y", { metaKey: true }))).toBeNull();
  });

  it("reads the key's position on a layout with no Latin letters", () => {
    expect(undoRedoShortcut(key("я", { ctrlKey: true }, "KeyZ"))).toBe("undo");
    expect(undoRedoShortcut(key("н", { ctrlKey: true }, "KeyY"))).toBe("redo");
  });

  it("reads the typed character, not the position, on a Latin layout", () => {
    // AZERTY: Z sits where QWERTY has W, and W where QWERTY has Z.
    expect(undoRedoShortcut(key("z", { ctrlKey: true }, "KeyW"))).toBe("undo");
    expect(undoRedoShortcut(key("w", { ctrlKey: true }, "KeyZ"))).toBeNull();
    // Dvorak: ";" sits where QWERTY has Z.
    expect(undoRedoShortcut(key(";", { ctrlKey: true }, "KeyZ"))).toBeNull();
  });

  it("ignores a bare key, another key, and AltGr combinations", () => {
    expect(undoRedoShortcut(key("z"))).toBeNull();
    expect(undoRedoShortcut(key("x", { metaKey: true }))).toBeNull();
    expect(
      undoRedoShortcut(key("z", { ctrlKey: true, altKey: true })),
    ).toBeNull();
  });
});

describe("editsText", () => {
  it("is true for text and number inputs, a textarea and contenteditable", () => {
    expect(editsText({ tagName: "INPUT", type: "text" })).toBe(true);
    expect(editsText({ tagName: "INPUT", type: "number" })).toBe(true);
    expect(editsText({ tagName: "TEXTAREA" })).toBe(true);
    expect(editsText({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });

  it("is false for inputs with no text, and for other elements", () => {
    expect(editsText({ tagName: "INPUT", type: "range" })).toBe(false);
    expect(editsText({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(editsText({ tagName: "INPUT", type: "file" })).toBe(false);
    expect(editsText({ tagName: "SELECT" })).toBe(false);
    expect(editsText({ tagName: "BUTTON", type: "button" })).toBe(false);
  });
});
