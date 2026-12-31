import { useEffect, useRef } from "react";
import { Compartment, EditorState, Transaction, type Line } from "@codemirror/state";
import { EditorView, keymap, drawSelection } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { HighlightStyle, syntaxHighlighting, indentUnit, syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { tags } from "@lezer/highlight";
import { searchKeymap } from "@codemirror/search";
import { GFM } from "@lezer/markdown";
import { findTitleLine } from "../lib/crypto";
import { liveMarkdownExtension } from "./editor/liveMarkdown";
import { autoIndentListStart, listStartIndent } from "./editor/listIndent";
import { searchHighlights } from "./editor/searchHighlights";

const livePreviewCompartment = new Compartment();
const searchCompartment = new Compartment();

export type EditorMode = "live" | "source";

function insertDate(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const date = new Date();
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  view.dispatch(view.state.replaceSelection(`**${day}.${month}.${date.getFullYear()}**`), {
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}

function isInList(state: EditorState, line: Line): boolean {
  const indent = /^\s*/.exec(line.text)![0].length;
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.from + indent, 1); node; node = node.parent) {
    if (node.name === "ListItem") return true;
  }
  return false;
}

function indentListStart(view: EditorView): boolean {
  const { state } = view;
  if (state.readOnly || state.selection.ranges.length !== 1) return false;
  const range = state.selection.main;
  const line = state.doc.lineAt(range.from);
  if (state.doc.lineAt(range.to).number !== line.number || /^\s/.test(line.text)) return false;
  for (let n = line.number - 1; n >= 1; n--) {
    const prev = state.doc.line(n);
    if (!prev.text.trim()) continue;
    if (isInList(state, prev)) return false;
    break;
  }
  view.dispatch({
    changes: { from: line.from, insert: listStartIndent },
    selection: { anchor: range.anchor + listStartIndent.length, head: range.head + listStartIndent.length },
    scrollIntoView: true,
    userEvent: "input.indent",
  });
  return true;
}

const highlightStyle = HighlightStyle.define([
  { tag: tags.heading1, fontSize: "1.6em", fontWeight: "700", color: "var(--markdown-heading)" },
  { tag: tags.heading2, fontSize: "1.35em", fontWeight: "700", color: "var(--markdown-heading)" },
  { tag: tags.heading3, fontSize: "1.15em", fontWeight: "700", color: "var(--markdown-heading)" },
  { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: "700", color: "var(--markdown-heading)" },
  { tag: tags.strong, fontWeight: "700", color: "var(--markdown-strong)" },
  { tag: tags.emphasis, fontStyle: "italic", color: "var(--markdown-emphasis)" },
  { tag: tags.strikethrough, textDecoration: "line-through", color: "var(--text-muted)" },
  { tag: tags.link, color: "var(--accent)", textDecoration: "underline" },
  { tag: tags.url, color: "var(--accent)" },
  {
    tag: tags.monospace,
    fontFamily: "var(--font-mono)",
    color: "var(--code-string)",
    background: "var(--code-bg)",
  },
  { tag: tags.quote, color: "var(--text-muted)", fontStyle: "italic" },
  { tag: tags.keyword, color: "var(--code-keyword)" },
  { tag: tags.string, color: "var(--code-string)" },
  { tag: tags.comment, color: "var(--code-comment)", fontStyle: "italic" },
  { tag: tags.number, color: "var(--code-number)" },
  { tag: tags.atom, color: "var(--code-number)" },
  { tag: tags.function(tags.variableName), color: "var(--code-function)" },
  { tag: tags.meta, color: "var(--text-muted)" },
]);

const theme = EditorView.theme({
  "&": {
    color: "var(--text)",
    backgroundColor: "transparent",
    height: "100%",
    fontSize: "var(--content-font-size)",
  },
  ".cm-content": {
    fontFamily: "var(--font-sans)",
    padding: "2.5rem clamp(1.5rem, 8vw, 10rem)",
    caretColor: "var(--accent)",
  },
  ".cm-gutters": { display: "none" },
  "&.cm-focused": { outline: "none" },
  ".cm-line": { lineHeight: "1.75" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
    backgroundColor: "var(--selection) !important",
  },
  ".cm-cursor": { borderLeftColor: "var(--accent)" },
  ".cm-scroller": { fontFamily: "var(--font-sans)" },
});

interface EditorProps {
  value: string;
  onChange: (value: string) => void;
  mode: EditorMode;
  searchPattern: string;
}

export function Editor({ value, onChange, mode, searchPattern }: EditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!containerRef.current) return;
    const doc = value.replace(/\r\n?/g, "\n");
    const title = findTitleLine(doc);
    const anchor = title ? title.end + (doc[title.end] === "\n" ? 1 : 0) : 0;
    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    const state = EditorState.create({
      doc,
      selection: { anchor },
      extensions: [
        history(),
        drawSelection(),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          spellcheck: "true",
          ...(isTouch ? { autocorrect: "on", autocapitalize: "sentences" } : {}),
        }),
        indentUnit.of("    "),
        markdown({ codeLanguages: languages, extensions: GFM }),
        autoIndentListStart,
        syntaxHighlighting(highlightStyle),
        keymap.of([
          { key: "Ctrl-Shift-d", run: insertDate, preventDefault: true },
          { key: "Tab", run: indentListStart },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
        ]),
        theme,
        searchCompartment.of([]),
        livePreviewCompartment.of(mode === "live" ? liveMarkdownExtension() : []),
        EditorView.updateListener.of((update) => {
          if (update.transactions.some((tr) => tr.docChanged && !tr.annotation(Transaction.remote))) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: containerRef.current });
    viewRef.current = view;
    // Don't auto-focus on touch devices: focusing immediately pops up the
    // on-screen keyboard as soon as a note is opened, before the user has
    // asked to edit anything. Let them tap in to bring up the keyboard.
    if (!isTouch) {
      view.focus();
    }
    view.dispatch({ scrollIntoView: true });
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const doc = view.state.toText(value);
    if (doc.eq(view.state.doc)) return;
    const anchor = Math.min(view.state.selection.main.anchor, doc.length);
    const head = Math.min(view.state.selection.main.head, doc.length);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: doc },
      selection: { anchor, head },
      annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
    });
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: livePreviewCompartment.reconfigure(mode === "live" ? liveMarkdownExtension() : []),
    });
  }, [mode]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: searchCompartment.reconfigure(searchHighlights(searchPattern, mode === "source")),
    });
  }, [mode, searchPattern]);

  return <div className="cm-wrapper" ref={containerRef} />;
}
