import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeHighlight from "rehype-highlight";
import rehypeSanitize, { defaultSchema, type Options } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { noteTextBlocks } from "./noteSearch";

/** Minimal shape shared by every mdast node, just enough to walk the tree
 * without pulling in the `mdast`/`unist-util-visit` type packages as new
 * dependencies for a one-off transform. */
interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

/** Typographic replacement: "->" becomes the right-arrow ligature (→). Only
 * visits `text` nodes, so inline code / fenced code blocks (separate mdast
 * node types) are left untouched. */
function remarkArrowLigature() {
  return (tree: MdastNode) => {
    const visit = (node: MdastNode) => {
      if (node.type === "text" && typeof node.value === "string") {
        node.value = node.value.replace(/->/g, "→");
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

// Sanitization runs AFTER syntax highlighting so we must explicitly allow the
// className attributes that highlight.js / GFM task lists add. Nothing else
// (scripts, event handlers, inline styles, raw HTML from user input) is permitted.
const schema: Options = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "input"],
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), "className"],
    span: [...(defaultSchema.attributes?.span ?? []), "className"],
    div: [...(defaultSchema.attributes?.div ?? []), "className"],
    input: ["type", "checked", "disabled"],
  },
};

const markdownToHtml = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkArrowLigature)
  .use(remarkRehype)
  .freeze();

const processor = markdownToHtml()
  .use(rehypeHighlight, { detect: true, ignoreMissing: true })
  .use(rehypeSanitize, schema)
  .use(rehypeStringify);

const searchProcessor = markdownToHtml()
  .use(rehypeSanitize, schema)
  .use(rehypeStringify);

export function markdownSearchText(markdown: string): string {
  const template = document.createElement("template");
  template.innerHTML = String(searchProcessor.processSync(markdown));
  return [...noteTextBlocks(template.content)]
    .map((nodes) => nodes.map((node) => node.data).join(""))
    .join("\n");
}

export async function renderMarkdown(markdown: string): Promise<string> {
  const file = await processor.process(markdown);
  return String(file);
}
