export function noteSearchPattern(query: string): string {
  return query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const textBlock = "p, h1, h2, h3, h4, h5, h6, li, th, td, pre, blockquote, div";

export function* noteTextBlocks(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let block: Element | null | undefined;
  let nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node instanceof Text) || !node.length) continue;
    const nextBlock = node.parentElement?.closest(textBlock);
    if (nodes.length && nextBlock !== block) {
      yield nodes;
      nodes = [];
    }
    block = nextBlock;
    nodes.push(node);
  }
  if (nodes.length) yield nodes;
}

export function highlightNoteText(root: Node, pattern: string) {
  if (!pattern) return;
  const regex = new RegExp(pattern, "giu");

  for (const nodes of [...noteTextBlocks(root)]) {
    const text = nodes.map((node) => node.data).join("");
    const matches = text.matchAll(regex);
    let match = matches.next().value;
    let offset = 0;
    for (const node of nodes) {
      if (!match) break;
      const end = offset + node.length;
      let written = 0;
      const fragment = document.createDocumentFragment();
      while (match && match.index < end) {
        const from = Math.max(0, match.index - offset);
        const to = Math.min(node.length, match.index + match[0].length - offset);
        const mark = document.createElement("mark");
        mark.className = "note-search-match";
        mark.textContent = node.data.slice(from, to);
        fragment.append(node.data.slice(written, from), mark);
        written = to;
        if (match.index + match[0].length > end) break;
        match = matches.next().value;
      }
      if (written) {
        fragment.append(node.data.slice(written));
        node.replaceWith(fragment);
      }
      offset = end;
    }
  }
}
