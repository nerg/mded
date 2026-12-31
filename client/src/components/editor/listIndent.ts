import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, Transaction } from "@codemirror/state";

// Three spaces is the most CommonMark allows before a top-level list marker.
export const listStartIndent = "   ";

export const autoIndentListStart = EditorState.transactionFilter.of((tr) => {
  const { startState } = tr;
  const { main, ranges } = startState.selection;
  if (!tr.docChanged || !tr.isUserEvent("input.type") || tr.annotation(Transaction.remote)
      || startState.readOnly || ranges.length !== 1 || !main.empty
      || startState.doc.lines !== tr.newDoc.lines) return tr;

  const before = startState.doc.lineAt(main.head);
  if (before.number === 1 || !/^(?:-[ \t]*)?$/.test(before.text)) return tr;
  const line = tr.newDoc.line(before.number);
  if (!/^-[ \t]+\S/.test(line.text)) return tr;

  const marker = ensureSyntaxTree(tr.state, line.to)?.resolveInner(line.from, 1);
  const list = marker?.parent?.parent;
  const paragraph = list?.prevSibling;
  if (marker?.name !== "ListMark" || list?.name !== "BulletList" || list.from !== line.from
      || !list.parent?.type.isTop || paragraph?.name !== "Paragraph"
      || paragraph.to < tr.newDoc.line(line.number - 1).from) return tr;

  return [tr, { changes: { from: line.from, insert: listStartIndent }, sequential: true }];
});
