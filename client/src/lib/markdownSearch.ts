import type { Tree } from "@lezer/common";

function projectMarkdown(text: string, tree: Tree, from: number) {
  const to = from + text.length;
  const replacements: { from: number; to: number; text?: string }[] = [];
  tree.iterate({
    from,
    to,
    enter(ref) {
      if (ref.name === "EmphasisMark" || ref.name === "StrikethroughMark" ||
          (ref.name === "CodeMark" && ref.node.parent?.name === "InlineCode")) {
        replacements.push({ from: ref.from, to: ref.to });
      } else if (ref.name === "Link" && ref.from >= from && ref.to <= to) {
        const label = inlineLinkLabel(text.slice(ref.from - from, ref.to - from));
        if (label !== undefined) {
          replacements.push({ from: ref.from, to: ref.from + 1 });
          replacements.push({ from: ref.from + 1 + label.length, to: ref.to });
        }
      } else if (ref.name === "Entity" && ref.from >= from && ref.to <= to) {
        const entity = text.slice(ref.from - from, ref.to - from);
        if (!/^&(?:#x[\da-f]+|#\d+|[a-z][a-z\d]*);$/i.test(entity)) return;
        const template = document.createElement("template");
        template.innerHTML = entity;
        const decoded = template.content.textContent;
        if (decoded && decoded !== entity) {
          replacements.push({ from: ref.from, to: ref.to, text: decoded });
        }
      } else if (ref.name === "FencedCode") {
        return false;
      }
    },
  });
  replacements.sort((a, b) => a.from - b.from);

  const segments: { from: number; to: number; offset: number; length: number; atomic?: boolean }[] = [];
  let visible = "";
  let start = from;
  function append(end: number) {
    if (end <= start) return;
    segments.push({ from: start, to: end, offset: visible.length, length: end - start });
    visible += text.slice(start - from, end - from);
  }
  for (const range of replacements) {
    append(Math.min(range.from, to));
    if (range.text && range.from >= start) {
      segments.push({ from: range.from, to: range.to, offset: visible.length, length: range.text.length, atomic: true });
      visible += range.text;
    }
    start = Math.max(start, range.to);
  }
  append(to);
  return { visible, segments };
}

export function inlineLinkLabel(markdown: string): string | undefined {
  return markdown.match(/^\[([^\]]*)]\(([^)]*)\)$/)?.[1];
}

export function* markdownSearchRanges(text: string, tree: Tree, from: number, regex: RegExp) {
  const { visible, segments } = projectMarkdown(text, tree, from);
  let first = 0;
  for (const match of visible.matchAll(regex)) {
    const end = match.index + match[0].length;
    while (first < segments.length && segments[first].offset + segments[first].length <= match.index) first++;
    // Keep hidden punctuation outside matches and highlight entities as a whole.
    for (let i = first; i < segments.length && segments[i].offset < end; i++) {
      const segment = segments[i];
      yield {
        from: segment.atomic ? segment.from : segment.from + Math.max(0, match.index - segment.offset),
        to: segment.atomic ? segment.to : segment.from + Math.min(segment.length, end - segment.offset),
      };
    }
  }
}
