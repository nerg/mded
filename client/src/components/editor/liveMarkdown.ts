// Live WYSIWYG-ish markdown decorations for CodeMirror, inspired by
// Typora / Obsidian "Live Preview": raw markdown syntax (#, **, `, etc.) is
// hidden while the cursor is elsewhere, and revealed when editing that
// specific span. List bullets, task checkboxes, images and horizontal rules
// are rendered as real widgets.
//
// Headings/bold/italic/strikethrough/links/code *coloring* already comes
// from the tag-based HighlightStyle in Editor.tsx - this module only adds
// the live layout, "hide the markup" and widget behavior on top of it.

import { countColumn, EditorSelection, type EditorState, Prec, type Range, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { getIndentUnit, syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import hljs, { type HLJSApi, type Language, type Mode } from "highlight.js";
import { highlightNoteText } from "../../lib/noteSearch";
import { inlineLinkLabel, markdownSearchRanges } from "../../lib/markdownSearch";
import { searchMatch, searchPattern } from "./searchHighlights";

// highlight.js ships Java/PHP/"dos" (batch) grammars out of the box, but has
// no Angular-template or CLIPS language - register small best-effort custom
// grammars for those so every language in the live-preview code block widget
// (below) goes through the same highlighter/CSS (`.hljs-*`, shared with the
// read-only Preview pane's rehype-highlight output).
function angularTemplateLanguage(hl: HLJSApi): Language {
  const INTERPOLATION: Mode = { scope: "template-variable", begin: /\{\{/, end: /\}\}/ };
  const STRUCTURAL_DIRECTIVE: Mode = { scope: "keyword", match: /\*ng[A-Za-z]+/ };
  const BINDING_ATTR: Mode = { scope: "attr", match: /[[(][\w.*#-]+[\])]/ };
  const ATTR: Mode = { scope: "attr", match: /[a-zA-Z_:][a-zA-Z0-9_:.-]*(?=\s*=)/ };
  const TAG: Mode = {
    scope: "tag",
    begin: /<\/?[a-zA-Z][a-zA-Z0-9-]*/,
    end: />/,
    contains: [STRUCTURAL_DIRECTIVE, BINDING_ATTR, ATTR, hl.QUOTE_STRING_MODE, hl.APOS_STRING_MODE],
  };
  return {
    name: "Angular",
    case_insensitive: true,
    contains: [hl.COMMENT(/<!--/, /-->/), INTERPOLATION, TAG],
  };
}

function clipsLanguage(hl: HLJSApi): Language {
  const GLOBAL_VARIABLE: Mode = { scope: "variable", match: /\?\*[A-Za-z0-9_-]+\*/ };
  const VARIABLE: Mode = { scope: "variable", match: /\$?\?[A-Za-z0-9_-]*/ };
  const DEFCONSTRUCT: Mode = {
    scope: "keyword",
    match:
      /(?<=\()(defrule|deffacts|deftemplate|defclass|defmethod|defgeneric|defmessage-handler|defmodule|defglobal|deffunction|defadvice|definstances)\b/,
  };
  return {
    name: "CLIPS",
    case_insensitive: true,
    keywords: {
      keyword:
        "if then else while loop-for-count bind assert retract modify duplicate printout read format " +
        "slot field multislot type default exists forall and or not test salience declare return",
    },
    contains: [hl.COMMENT(";", "$"), hl.QUOTE_STRING_MODE, DEFCONSTRUCT, GLOBAL_VARIABLE, VARIABLE, hl.C_NUMBER_MODE],
  };
}

hljs.registerLanguage("angular", angularTemplateLanguage);
hljs.registerLanguage("clips", clipsLanguage);

const CODE_LANGUAGE_ALIASES: Record<string, string> = {
  bat: "dos",
  batch: "dos",
  cmd: "dos",
  ng: "angular",
};

/** Maps a fenced code block's info string (e.g. the "java" in ```` ```java ````)
 * to a highlight.js language name, if one is registered. */
 function resolveHljsLanguage(info: string): string | null {
  const key = info.trim().toLowerCase();
  if (!key) return null;
  const resolved = CODE_LANGUAGE_ALIASES[key] ?? key;
  return hljs.getLanguage(resolved) ? resolved : null;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** `hljs.highlight()` returns a single HTML string for the whole block, with
 * `<span class="hljs-...">` wrappers that can span multiple source lines
 * (e.g. a multi-line comment). The code widget below renders one DOM element
 * per line (so clicks can be mapped back to a precise document position), so
 * this splits that HTML on "\n", closing every currently-open span at the end
 * of a line and reopening the same stack at the start of the next one -
 * preserving the styling across the line break. highlight.js's HTML output
 * only ever contains `<span ...>` / `</span>` tags around escaped text, so no
 * other tag needs handling. */
function splitHighlightedHtml(html: string): string[] {
  const lines: string[] = [];
  const stack: string[] = [];
  let current = "";
  let i = 0;
  while (i < html.length) {
    const ch = html[i];
    if (ch === "\n") {
      lines.push(current + "</span>".repeat(stack.length));
      current = stack.join("");
      i++;
      continue;
    }
    if (ch === "<") {
      const end = html.indexOf(">", i);
      if (end === -1) {
        current += html.slice(i);
        break;
      }
      const tag = html.slice(i, end + 1);
      if (tag.startsWith("</")) stack.pop();
      else stack.push(tag);
      current += tag;
      i = end + 1;
      continue;
    }
    current += ch;
    i++;
  }
  lines.push(current);
  return lines;
}

/** Finds the character offset within `container`'s text that corresponds to
 * a click at `(x, y)`, using whichever caret-hit-testing API the browser
 * supports. Falls back to the end of the container's text if neither API is
 * available or the hit point didn't land inside it. */
function caretColumnWithin(container: HTMLElement, x: number, y: number): number {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => globalThis.Range | null;
  };
  let node: Node | null = null;
  let offset = 0;
  if (doc.caretPositionFromPoint) {
    const pos = doc.caretPositionFromPoint(x, y);
    if (pos) {
      node = pos.offsetNode;
      offset = pos.offset;
    }
  } else if (doc.caretRangeFromPoint) {
    const range = doc.caretRangeFromPoint(x, y);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  }
  if (!node || !container.contains(node)) return container.textContent?.length ?? 0;
  let total = 0;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let cur = walker.nextNode();
  while (cur) {
    if (cur === node) return total + offset;
    total += cur.textContent?.length ?? 0;
    cur = walker.nextNode();
  }
  return total;
}

/** Parses the opening fence line of a (already-split) fenced code block's
 * lines for its language info string, and finds the index of its closing
 * fence line (if any - an unterminated fence runs to the end of its lines). */
function parseFence(lines: string[]): { lang: string; closeIdx: number } | null {
  const first = lines[0] ?? "";
  const openMatch = first.match(/^(`{3,}|~{3,})\s*(\S*)/);
  if (!openMatch) return null;
  const fenceChar = openMatch[1][0];
  const fenceLen = openMatch[1].length;
  const lang = openMatch[2] ?? "";
  let closeIdx = lines.length;
  for (let i = lines.length - 1; i >= 1; i--) {
    const trimmed = lines[i].trim();
    if (trimmed.length >= fenceLen && [...trimmed].every((c) => c === fenceChar)) {
      closeIdx = i;
      break;
    }
  }
  return { lang, closeIdx };
}

function isRangeFocused(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((r) => r.from <= to && r.to >= from);
}

function hideableRange(from: number, to: number): Range<Decoration> {
  return Decoration.replace({}).range(from, to);
}

/** True if `pos` falls inside an inline code span or a fenced code block, so
 * literal text there (e.g. `->` in a shell one-liner) is left untouched by
 * typographic replacements instead of being turned into a widget. */
function isInsideCode(state: EditorState, pos: number): boolean {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
  while (node) {
    if (node.name === "InlineCode" || node.name === "FencedCode") return true;
    node = node.parent;
  }
  return false;
}

class ArrowWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-arrow-ligature";
    span.textContent = "→";
    return span;
  }
}

class BulletWidget extends WidgetType {
  readonly depth: 0 | 1 | 2;
  constructor(depth: 0 | 1 | 2) {
    super();
    this.depth = depth;
  }
  eq(other: BulletWidget) {
    return this.depth === other.depth;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-list-bullet";
    span.dataset.depth = String(this.depth);
    span.textContent = ["•", "◦", "▪"][this.depth];
    return span;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const hr = document.createElement("span");
    hr.className = "cm-hr-widget";
    return hr;
  }
}

/** Renders a GFM table as a real HTML <table> (read-only preview). Clicking a
 * cell moves the cursor to the matching position in the markdown source,
 * which switches that table back to raw-text editing (see `isRangeFocused`
 * in `buildDecorations`) - a simplified version of Obsidian's table editing. */
class TableWidget extends WidgetType {
  raw: string;
  pos: number;
  pattern: string;
  constructor(raw: string, pos: number, pattern: string) {
    super();
    this.raw = raw;
    this.pos = pos;
    this.pattern = pattern;
  }
  eq(other: TableWidget) {
    return other.raw === this.raw && other.pos === this.pos && other.pattern === this.pattern;
  }
  toDOM(view: EditorView) {
    const lines = this.raw.replace(/\n+$/, "").split("\n");
    const lineStarts: number[] = [];
    let offset = this.pos;
    for (const line of lines) {
      lineStarts.push(offset);
      offset += line.length + 1;
    }

    const splitRow = (line: string) => {
      let text = line.trim();
      if (text.startsWith("|")) text = text.slice(1);
      if (text.endsWith("|")) text = text.slice(0, -1);
      return text.split("|").map((cell) => cell.trim());
    };

    // Finds the document position right at the start of the given cell's
    // text, so a click lands the cursor as close as possible to that cell.
    const cellPosition = (lineIndex: number, colIndex: number) => {
      const line = lines[lineIndex] ?? "";
      const lineStart = lineStarts[lineIndex];
      let i = 0;
      if (line[0] === "|") i = 1; // skip the optional leading pipe (not a column separator)
      if (colIndex === 0) {
        while (line[i] === " ") i++;
        return lineStart + i;
      }
      let sepCount = 0;
      for (; i < line.length; i++) {
        if (line[i] === "|") {
          sepCount++;
          if (sepCount === colIndex) {
            let j = i + 1;
            while (line[j] === " ") j++;
            return lineStart + j;
          }
        }
      }
      return lineStart + line.length;
    };

    const goTo = (lineIndex: number, colIndex: number) => {
      view.dispatch({ selection: { anchor: cellPosition(lineIndex, colIndex) } });
      view.focus();
    };

    const headerCells = lines[0] ? splitRow(lines[0]) : [];
    const delimiterCells = lines[1] ? splitRow(lines[1]) : [];
    const aligns = delimiterCells.map((d) => {
      const left = d.startsWith(":");
      const right = d.endsWith(":");
      if (left && right) return "center";
      if (right) return "right";
      if (left) return "left";
      return "";
    });

    const wrap = document.createElement("div");
    wrap.className = "cm-table-widget";
    const table = document.createElement("table");

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    headerCells.forEach((cell, col) => {
      const th = document.createElement("th");
      th.textContent = cell;
      if (aligns[col]) th.style.textAlign = aligns[col];
      th.onmousedown = (event) => {
        event.preventDefault();
        goTo(0, col);
      };
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (let li = 2; li < lines.length; li++) {
      if (!lines[li].trim()) continue;
      const tr = document.createElement("tr");
      splitRow(lines[li]).forEach((cell, col) => {
        const td = document.createElement("td");
        td.textContent = cell;
        if (aligns[col]) td.style.textAlign = aligns[col];
        td.onmousedown = (event) => {
          event.preventDefault();
          goTo(li, col);
        };
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);

    wrap.appendChild(table);
    highlightNoteText(wrap, this.pattern);
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

/** Renders a fenced code block (```` ```java ... ``` ````) as a syntax-highlighted
 * read-only block, hidden behind the same "click to edit" pattern as
 * `TableWidget`. Each source line gets its own DOM element so a click can be
 * mapped back to a precise document position via `caretColumnWithin`. */
class CodeBlockWidget extends WidgetType {
  raw: string;
  pos: number;
  pattern: string;
  constructor(raw: string, pos: number, pattern: string) {
    super();
    this.raw = raw;
    this.pos = pos;
    this.pattern = pattern;
  }
  eq(other: CodeBlockWidget) {
    return other.raw === this.raw && other.pos === this.pos && other.pattern === this.pattern;
  }
  toDOM(view: EditorView) {
    const lines = this.raw.replace(/\n$/, "").split("\n");
    const lineStarts: number[] = [];
    let offset = this.pos;
    for (const line of lines) {
      lineStarts.push(offset);
      offset += line.length + 1;
    }

    const parsed = parseFence(lines);
    const bodyStart = 1;
    const bodyEnd = parsed ? parsed.closeIdx : lines.length;
    const codeLines = parsed ? lines.slice(bodyStart, bodyEnd) : lines;
    const hljsLang = parsed ? resolveHljsLanguage(parsed.lang) : null;

    let htmlLines: string[];
    if (hljsLang) {
      try {
        const highlighted = hljs.highlight(codeLines.join("\n"), { language: hljsLang, ignoreIllegals: true }).value;
        htmlLines = splitHighlightedHtml(highlighted);
      } catch {
        htmlLines = codeLines.map(escapeHtml);
      }
    } else {
      htmlLines = codeLines.map(escapeHtml);
    }

    const wrap = document.createElement("div");
    wrap.className = "cm-codeblock-widget";

    if (parsed?.lang) {
      const badge = document.createElement("div");
      badge.className = "cm-codeblock-lang";
      badge.textContent = parsed.lang;
      wrap.appendChild(badge);
    }

    const pre = document.createElement("pre");
    const code = document.createElement("code");
    if (hljsLang) code.className = `hljs language-${hljsLang}`;

    codeLines.forEach((_, i) => {
      const lineEl = document.createElement("div");
      lineEl.className = "cm-code-line";
      lineEl.dataset.pos = String(lineStarts[(parsed ? bodyStart : 0) + i]);
      lineEl.innerHTML = htmlLines[i] || "\u200b";
      code.appendChild(lineEl);
    });

    pre.appendChild(code);
    wrap.appendChild(pre);
    highlightNoteText(wrap, this.pattern);

    wrap.onmousedown = (event) => {
      event.preventDefault();
      const lineEl = (event.target as HTMLElement).closest<HTMLElement>(".cm-code-line");
      const targetPos = lineEl
        ? Number(lineEl.dataset.pos) + caretColumnWithin(lineEl, event.clientX, event.clientY)
        : this.pos;
      view.dispatch({ selection: { anchor: targetPos } });
      view.focus();
    };

    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

class ImageWidget extends WidgetType {
  url: string;
  alt: string;
  constructor(url: string, alt: string) {
    super();
    this.url = url;
    this.alt = alt;
  }
  eq(other: ImageWidget) {
    return other.url === this.url && other.alt === this.alt;
  }
  toDOM() {
    const img = document.createElement("img");
    img.src = this.url;
    img.alt = this.alt;
    img.className = "cm-inline-image";
    return img;
  }
}

class TaskCheckboxWidget extends WidgetType {
  checked: boolean;
  pos: number;
  length: number;
  constructor(checked: boolean, pos: number, length: number) {
    super();
    this.checked = checked;
    this.pos = pos;
    this.length = length;
  }
  eq(other: TaskCheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("span");
    wrap.className = "cm-task-checkbox";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = this.checked;
    box.onmousedown = (event) => {
      event.preventDefault();
      const replacement = this.checked ? "[ ]" : "[x]";
      view.dispatch({ changes: { from: this.pos, to: this.pos + this.length, insert: replacement } });
    };
    wrap.appendChild(box);
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

function buildDecorations(view: EditorView): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const state = view.state;
  const tree = syntaxTree(state);
  const indentWidth = getIndentUnit(state);
  const pattern = state.facet(searchPattern);
  const search = pattern ? new RegExp(pattern, "giu") : null;

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(ref) {
        const { name, from: nf, to: nt } = ref;

        switch (name) {
          case "HeaderMark": {
            const line = state.doc.lineAt(nf);
            if (!isRangeFocused(state, line.from, line.to)) {
              let end = nt;
              if (state.doc.sliceString(end, end + 1) === " ") end++;
              decorations.push(hideableRange(nf, end));
            }
            break;
          }

          case "QuoteMark": {
            const line = state.doc.lineAt(nf);
            if (!isRangeFocused(state, line.from, line.to)) {
              let end = nt;
              if (state.doc.sliceString(end, end + 1) === " ") end++;
              decorations.push(hideableRange(nf, end));
            }
            break;
          }

          case "Blockquote": {
            const startLine = state.doc.lineAt(nf).number;
            const endLine = state.doc.lineAt(Math.max(nf, nt - 1)).number;
            for (let ln = startLine; ln <= endLine; ln++) {
              decorations.push(
                Decoration.line({ attributes: { class: "cm-quote-line" } }).range(state.doc.line(ln).from)
              );
            }
            break;
          }

          case "EmphasisMark":
          case "StrikethroughMark": {
            const parent = ref.node.parent;
            const focusFrom = parent?.from ?? nf;
            const focusTo = parent?.to ?? nt;
            if (!isRangeFocused(state, focusFrom, focusTo)) {
              decorations.push(hideableRange(nf, nt));
            }
            break;
          }

          case "CodeMark": {
            const parent = ref.node.parent;
            if (parent?.name === "InlineCode" && !isRangeFocused(state, parent.from, parent.to)) {
              decorations.push(hideableRange(nf, nt));
            }
            break;
          }

          case "Link": {
            const raw = state.doc.sliceString(nf, nt);
            const label = inlineLinkLabel(raw);
            if (label !== undefined && !isRangeFocused(state, nf, nt)) {
              decorations.push(hideableRange(nf, nf + 1));
              decorations.push(hideableRange(nf + 1 + label.length, nt));
            }
            break;
          }

          case "Image": {
            const raw = state.doc.sliceString(nf, nt);
            const match = raw.match(/^!\[([^\]]*)]\(([^)]*)\)$/);
            if (match && !isRangeFocused(state, nf, nt)) {
              decorations.push(
                Decoration.replace({ widget: new ImageWidget(match[2], match[1]) }).range(nf, nt)
              );
            }
            break;
          }

          case "ListMark": {
            const text = state.doc.sliceString(nf, nt);
            if (/^[-*+]$/.test(text)) {
              const line = state.doc.lineAt(nf);
              // The leading indentation is real whitespace in the document (so
              // Tab/Shift-Tab keep working on the raw text), but its on-screen
              // width can't be predicted from the character count: the editor
              // uses a proportional font, not a monospace one, so N spaces
              // don't measure as N "ch" units. Hide it and let CSS indent by
              // fixed steps, using columns so tabs and spaces agree.
              const indentChars = nf - line.from;
              if (indentChars > 0) decorations.push(hideableRange(line.from, nf));
              const level = countColumn(line.text, state.tabSize, indentChars) / indentWidth;
              const depth = Math.floor(level);
              const widget = new BulletWidget(depth === 1 || depth === 2 ? depth : 0);
              decorations.push(Decoration.replace({ widget }).range(nf, nt));
              decorations.push(
                Decoration.line({
                  attributes: { class: "cm-list-line", style: `--list-level: ${level};` },
                }).range(line.from)
              );
            }
            break;
          }

          case "TaskMarker": {
            const checked = /x/i.test(state.doc.sliceString(nf, nt));
            decorations.push(
              Decoration.replace({ widget: new TaskCheckboxWidget(checked, nf, nt - nf) }).range(nf, nt)
            );
            break;
          }

          case "HorizontalRule": {
            if (!isRangeFocused(state, nf, nt)) {
              decorations.push(Decoration.replace({ widget: new HrWidget() }).range(nf, nt));
            }
            break;
          }

          case "Table": {
            // Tables are rendered as a block widget by `tableField` below - block
            // decorations (and decorations that replace line breaks) aren't
            // allowed from a ViewPlugin, only from a StateField. Just skip
            // descending into the table's children here.
            return false;
          }

          case "FencedCode": {
            // Same story as Table above - fenced code blocks are rendered as a
            // block widget by `codeField` below.
            return false;
          }
        }
      },
    });

    // Typographic replacement: "->" isn't markdown syntax, so it has no
    // syntax-tree node of its own and needs its own pass over the raw text
    // of this visible range, skipping anything inside code (handled above
    // via syntax-tree nodes) and whichever occurrence the cursor is in.
    const text = state.doc.sliceString(from, to);
    if (search) {
      for (const range of markdownSearchRanges(text, tree, from, search)) {
        decorations.push(searchMatch.range(range.from, range.to));
      }
    }
    const arrowRe = /->/g;
    let match: RegExpExecArray | null;
    while ((match = arrowRe.exec(text))) {
      const arrowFrom = from + match.index;
      const arrowTo = arrowFrom + 2;
      if (isRangeFocused(state, arrowFrom, arrowTo)) continue;
      if (isInsideCode(state, arrowFrom)) continue;
      decorations.push(Decoration.replace({ widget: new ArrowWidget() }).range(arrowFrom, arrowTo));
    }
  }

  return Decoration.set(decorations, true);
}

const headingLine = Decoration.line({ attributes: { class: "cm-heading-line" } });

function buildHeadingDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter(ref) {
      if (/^(?:ATXHeading[1-6]|SetextHeading[12])$/.test(ref.name)) {
        decorations.push(headingLine.range(state.doc.lineAt(ref.to).from));
        return false;
      }
    },
  });
  return Decoration.set(decorations);
}

// Provide the padding before the viewport is computed, as it changes line heights.
const headingField = StateField.define<DecorationSet>({
  create: buildHeadingDecorations,
  update(value, tr) {
    return tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state)
      ? buildHeadingDecorations(tr.state)
      : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Without a following blank line, GFM table parsing keeps absorbing any
 * subsequent plain-text lines into the "Table" node as degenerate
 * single-cell rows (this matches real GFM/CommonMark table parsing, not a
 * bug in the parser) - those rows have no `TableDelimiter` child, unlike
 * genuine header/alignment/data rows. Left unhandled, that means unrelated
 * paragraphs right after a table get swallowed into the collapsed table
 * widget, and keyboard navigation jumps across them as if they were part of
 * the table. This walks the Table node's direct children and returns the
 * end position of the last *genuine* row, ignoring any absorbed suffix. */
function realTableEnd(table: SyntaxNode): number {
  let end = table.from;
  let child: SyntaxNode | null = table.firstChild;
  while (child) {
    const isGenuineRow =
      child.name === "TableHeader" ||
      child.name === "TableDelimiter" ||
      (child.name === "TableRow" && !!child.getChild("TableDelimiter"));
    if (!isGenuineRow) break;
    end = child.to;
    child = child.nextSibling;
  }
  return end;
}

/** Builds the block-widget decorations that render GFM tables as real
 * `<table>` elements. Must live in a StateField (not the ViewPlugin above)
 * because CodeMirror requires block/line-break-replacing decorations to be
 * provided that way. */
function buildTableDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const pattern = state.facet(searchPattern);

  syntaxTree(state).iterate({
    enter(ref) {
      if (ref.name !== "Table") return;
      const nf = ref.from;
      const nt = realTableEnd(ref.node);
      if (!isRangeFocused(state, nf, nt)) {
        const fromLine = state.doc.lineAt(nf);
        const toLine = state.doc.lineAt(nt);
        decorations.push(
          Decoration.replace({
            widget: new TableWidget(state.doc.sliceString(fromLine.from, toLine.to), fromLine.from, pattern),
            block: true,
          }).range(fromLine.from, toLine.to)
        );
      }
      return false;
    },
  });

  return Decoration.set(decorations, true);
}

const tableField = StateField.define<DecorationSet>({
  create(state) {
    return buildTableDecorations(state);
  },
  update(value, tr) {
    if (!tr.docChanged && !tr.selection && tr.startState.facet(searchPattern) === tr.state.facet(searchPattern)) {
      return value;
    }
    return buildTableDecorations(tr.state);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Builds the block-widget decorations that render fenced code blocks as
 * syntax-highlighted `<pre><code>` elements. Must live in a StateField (not
 * the ViewPlugin above) for the same reason as `buildTableDecorations`. */
function buildCodeBlockDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const pattern = state.facet(searchPattern);

  syntaxTree(state).iterate({
    enter(ref) {
      if (ref.name !== "FencedCode") return;
      const nf = ref.from;
      const nt = ref.to;
      if (!isRangeFocused(state, nf, nt)) {
        const fromLine = state.doc.lineAt(nf);
        const toLine = state.doc.lineAt(nt);
        decorations.push(
          Decoration.replace({
            widget: new CodeBlockWidget(state.doc.sliceString(fromLine.from, toLine.to), fromLine.from, pattern),
            block: true,
          }).range(fromLine.from, toLine.to)
        );
      }
      return false;
    },
  });

  return Decoration.set(decorations, true);
}

const codeField = StateField.define<DecorationSet>({
  create(state) {
    return buildCodeBlockDecorations(state);
  },
  update(value, tr) {
    if (!tr.docChanged && !tr.selection && tr.startState.facet(searchPattern) === tr.state.facet(searchPattern)) {
      return value;
    }
    return buildCodeBlockDecorations(tr.state);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** CodeMirror's default ArrowUp/ArrowDown (`view.moveVertically`) finds the
 * destination by scanning pixel coordinates in half-line-height steps until
 * it passes the starting line. A collapsed table widget is a single atomic
 * block that's usually much *taller* than the markdown lines it replaces, so
 * every scan step landing inside its bounds can resolve to the same boundary
 * position without the loop noticing it has crossed the start line - it then
 * keeps scanning and can land several blocks further away than intended
 * (e.g. skipping the whole table *and* a couple of plain lines next to it in
 * a single key press).
 *
 * Rather than trying to special-case the table itself, this compares the
 * default result against the editor's own block layout (`lineBlockAt`),
 * which already reflects whichever tables are currently collapsed vs. open
 * for raw-text editing. If the default motion left the current block but
 * didn't land in the immediately adjacent one, that's a sign it overshot, so
 * the destination is recomputed directly from the document: the same
 * character offset within the nearest real line of that adjacent block
 * (mirroring how a normal single-line step preserves the column). Pixel
 * coordinates are deliberately avoided here - `coordsAtPos`'s caret rect and
 * `posAtCoords`'s row hit-testing don't agree on where a row's vertical
 * bounds are once line-height adds extra leading (as this editor's theme
 * does), which made that approach unreliable. Ordinary cases (moving within
 * a single wrapped paragraph, or between two normal lines) are left
 * untouched. */
function verticalArrow(dir: 1 | -1) {
  return (view: EditorView): boolean => {
    const { state } = view;
    const range = state.selection.main;
    if (!range.empty) return false; // let the default handler collapse the selection first
    const moved = view.moveVertically(range, dir > 0);
    if (moved.head === range.head) return false;

    const curBlock = view.lineBlockAt(range.head);
    const adjacentPos = dir > 0 ? Math.min(curBlock.to + 1, state.doc.length) : Math.max(curBlock.from - 1, 0);
    const adjacentBlock = view.lineBlockAt(adjacentPos);
    const movedBlock = view.lineBlockAt(moved.head);

    const overshot =
      adjacentBlock.from !== curBlock.from && // there is a real adjacent block
      movedBlock.from !== curBlock.from && // the move actually left the current block
      movedBlock.from !== adjacentBlock.from; // ...but didn't land in that adjacent one

    if (overshot) {
      const curLine = state.doc.lineAt(range.head);
      const col = range.head - curLine.from;
      const targetLine = state.doc.lineAt(dir > 0 ? adjacentBlock.from : adjacentBlock.to);
      const pos = Math.min(targetLine.from + col, targetLine.to);
      view.dispatch({ selection: { anchor: pos }, scrollIntoView: true, userEvent: "select" });
      return true;
    }

    view.dispatch({ selection: EditorSelection.create([moved], 0), scrollIntoView: true, userEvent: "select" });
    return true;
  };
}

const tableNavigationKeymap = Prec.highest(
  keymap.of([
    { key: "ArrowDown", run: verticalArrow(1) },
    { key: "ArrowUp", run: verticalArrow(-1) },
  ])
);

const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state) ||
          update.startState.facet(searchPattern) !== update.state.facet(searchPattern)) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  {
    decorations: (instance) => instance.decorations,
  }
);

/** Ctrl/Cmd-click a markdown link to open it in a new tab. */
const linkClickHandler = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (!(event.ctrlKey || event.metaKey)) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos == null) return false;
    let node = syntaxTree(view.state).resolveInner(pos, 1);
    while (node && node.name !== "Link" && node.name !== "URL" && node.parent) {
      node = node.parent;
    }
    if (!node) return false;
    const raw = view.state.doc.sliceString(node.from, node.to);
    const match = raw.match(/\((https?:\/\/[^)]*)\)/) ?? raw.match(/^(https?:\/\/\S*)$/);
    const url = match?.[1];
    if (!url) return false;
    window.open(url, "_blank", "noopener,noreferrer");
    event.preventDefault();
    return true;
  },
});

export function liveMarkdownExtension() {
  return [livePreviewPlugin, headingField, tableField, codeField, tableNavigationKeymap, linkClickHandler];
}
