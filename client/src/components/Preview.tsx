import { useEffect, useState } from "react";
import { renderMarkdown } from "../lib/markdown";

interface PreviewProps {
  content: string;
}

export function Preview({ content }: PreviewProps) {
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

  return (
    <div className="preview-pane">
      <div className="preview-content markdown-body" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
