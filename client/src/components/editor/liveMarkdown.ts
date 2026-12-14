// Live WYSIWYG-ish markdown decorations for CodeMirror, inspired by
// Typora / Obsidian "Live Preview": raw markdown syntax (#, **, `, etc.) is
// hidden while the cursor is elsewhere, and revealed when editing that
// specific span. List bullets, task checkboxes, images and horizontal rules
// are rendered as real widgets.
//
// Headings/bold/italic/strikethrough/links/code *coloring* already comes
// from the tag-based HighlightStyle in Editor.tsx - this module only adds
// the "hide the markup" + widget behavior on top of it.

import { type EditorState, type Range, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";

function isRangeFocused(state: EditorState, from: number, to: number): boolean {
  return state.selection.ranges.some((r) => r.from <= to && r.to >= from);
}

function hideableRange(from: number, to: number): Range<Decoration> {
  return Decoration.replace({}).range(from, to);
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-list-bullet";
    span.textContent = "•";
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
  constructor(raw: string, pos: number) {
    super();
    this.raw = raw;
    this.pos = pos;
  }
  eq(other: TableWidget) {
    return other.raw === this.raw && other.pos === this.pos;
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
      let pipeCount = 0;
      let i = 0;
      if (line[0] === "|") {
        pipeCount++;
        i = 1;
      }
      if (colIndex === 0) {
        while (line[i] === " ") i++;
        return lineStart + i;
      }
      for (; i < line.length; i++) {
        if (line[i] === "|") {
          pipeCount++;
          if (pipeCount === colIndex) {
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
            const match = raw.match(/^\[([^\]]*)]\(([^)]*)\)$/);
            if (match && !isRangeFocused(state, nf, nt)) {
              const textLen = match[1].length;
              decorations.push(hideableRange(nf, nf + 1));
              decorations.push(hideableRange(nf + 1 + textLen, nt));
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
              decorations.push(Decoration.replace({ widget: new BulletWidget() }).range(nf, nt));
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
        }
      },
    });
  }

  return Decoration.set(decorations, true);
}

/** Builds the block-widget decorations that render GFM tables as real
 * `<table>` elements. Must live in a StateField (not the ViewPlugin above)
 * because CodeMirror requires block/line-break-replacing decorations to be
 * provided that way. */
function buildTableDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];

  syntaxTree(state).iterate({
    enter(ref) {
      if (ref.name !== "Table") return;
      const { from: nf, to: nt } = ref;
      if (!isRangeFocused(state, nf, nt)) {
        const fromLine = state.doc.lineAt(nf);
        const toLine = state.doc.lineAt(nt);
        decorations.push(
          Decoration.replace({
            widget: new TableWidget(state.doc.sliceString(fromLine.from, toLine.to), fromLine.from),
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
    if (!tr.docChanged && !tr.selection) return value;
    return buildTableDecorations(tr.state);
  },
  provide: (field) => EditorView.decorations.from(field),
});

const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged) {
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
  return [livePreviewPlugin, tableField, linkClickHandler];
}
