import { Facet } from "@codemirror/state";
import { Decoration, MatchDecorator, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";

export const searchPattern = Facet.define<string, string>({
  combine: (patterns) => patterns[0] ?? "",
});

export const searchMatch = Decoration.mark({ class: "note-search-match" });

export function searchHighlights(pattern: string, sourceMode: boolean) {
  if (!pattern) return [];
  if (!sourceMode) return searchPattern.of(pattern);
  const matches = new MatchDecorator({
    regexp: new RegExp(pattern, "giu"),
    decoration: searchMatch,
  });
  return [
    searchPattern.of(pattern),
    ViewPlugin.fromClass(class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = matches.createDeco(view);
      }
      update(update: ViewUpdate) {
        this.decorations = matches.updateDeco(update, this.decorations);
      }
    }, { decorations: (plugin) => plugin.decorations }),
  ];
}
