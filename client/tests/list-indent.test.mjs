import assert from "node:assert/strict";
import { test } from "node:test";
import { insertNewlineContinueMarkup, markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { autoIndentListStart } from "../src/components/editor/listIndent.ts";

function editor(doc) {
  return EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [markdown(), autoIndentListStart],
  });
}

function type(state, text, userEvent = "input.type") {
  return state.update({ ...state.replaceSelection(text), userEvent }).state;
}

test("typing a first bullet directly under a paragraph offsets it and preserves Enter continuation", () => {
  const start = type(editor("Paragraph\n"), "- ");
  assert.equal(start.doc.toString(), "Paragraph\n- ");
  const state = type(start, "item");
  assert.equal(state.doc.toString(), "Paragraph\n   - item");
  assert.equal(state.selection.main.head, state.doc.length);

  let continued;
  assert.equal(insertNewlineContinueMarkup({ state, dispatch: (tr) => { continued = tr.state; } }), true);
  assert.equal(continued.doc.toString(), "Paragraph\n   - item\n   - ");
});

test("typing does not reindent existing lists, separated lists, or Markdown that is not a list", () => {
  for (const [before, after] of [
    ["- first\n- ", "second"],
    ["Paragraph\n- item", " text"],
    ["Paragraph\n\n- ", "item"],
    ["Paragraph\n   - ", "item"],
    ["```markdown\n- ", "item"],
    ["Paragraph\n- ", "---"],
  ]) {
    assert.equal(type(editor(before), after).doc.toString(), before + after);
  }
});

test("pasting a bullet preserves its source indentation", () => {
  assert.equal(type(editor("Paragraph\n"), "- item", "input.paste").doc.toString(), "Paragraph\n- item");
});
