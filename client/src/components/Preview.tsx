import { useEffect, useMemo, useState } from "react";
import { renderMarkdown } from "../lib/markdown";
import { highlightNoteText } from "../lib/noteSearch";

interface PreviewProps {
  content: string;
  searchPattern: string;
}

export function Preview({ content, searchPattern }: PreviewProps) {
  const [html, setHtml] = useState("");

  useEffect(() => {
    let cancelled = false;
    renderMarkdown(content).then((rendered) => {
      if (!cancelled) setHtml(rendered);
    });
    return () => {
      cancelled = true;
    };
  }, [content]);

  const highlightedHtml = useMemo(() => {
    if (!searchPattern) return html;
    const template = document.createElement("template");
    template.innerHTML = html;
    highlightNoteText(template.content, searchPattern);
    return template.innerHTML;
  }, [html, searchPattern]);

  return (
    <div className="preview-pane">
      <div className="preview-content markdown-body" dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
    </div>
  );
}
