import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import hljs from "highlight.js/lib/common";
import { Check, Copy } from "lucide-react";

/* A small, dependency-light markdown renderer that never injects raw HTML. */

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if (token.startsWith("`")) nodes.push(<code key={key} className="md-code">{token.slice(1, -1)}</code>);
    else if (token.startsWith("**")) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("~~")) nodes.push(<del key={key}>{token.slice(2, -2)}</del>);
    else if (token.startsWith("*")) nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    else {
      const link = /\[([^\]]+)\]\(([^)]+)\)/.exec(token);
      if (link) {
        nodes.push(
          <a key={key} href={link[2]} target="_blank" rel="noreferrer noopener" onClick={(event) => event.preventDefault()}>
            {link[1]}
          </a>,
        );
      }
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function CodeBlock({ code, language }: { code: string; language: string }) {
  const [copied, setCopied] = useState(false);
  const html = useMemo(() => {
    const lang = language && hljs.getLanguage(language) ? language : "";
    try {
      return lang ? hljs.highlight(code, { language: lang }).value : escapeHtml(code);
    } catch {
      return escapeHtml(code);
    }
  }, [code, language]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="code-block">
      <div className="code-head">
        <span>{language || "text"}</span>
        <button type="button" onClick={copy} aria-label="Copy code">
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
}

type Block = { type: string; lines: string[] };

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let current: Block | null = null;
  let inFence = false;
  let fenceLang = "";
  let fenceLines: string[] = [];

  const push = (type: string, line: string) => {
    if (!current || current.type !== type) {
      current = { type, lines: [] };
      blocks.push(current);
    }
    current.lines.push(line);
  };

  for (const line of lines) {
    const fence = /^```(\w+)?/.exec(line.trim());
    if (inFence) {
      if (fence) {
        blocks.push({ type: "code:" + fenceLang, lines: fenceLines });
        inFence = false;
        fenceLines = [];
        fenceLang = "";
        current = null;
      } else fenceLines.push(line);
      continue;
    }
    if (fence) {
      inFence = true;
      fenceLang = fence[1] || "";
      current = null;
      continue;
    }
    if (!line.trim()) {
      current = null;
      continue;
    }
    if (/^#{1,4}\s/.test(line)) {
      blocks.push({ type: "heading:" + line.match(/^#+/)![0].length, lines: [line.replace(/^#+\s*/, "")] });
      current = null;
    } else if (/^>\s?/.test(line)) {
      push("quote", line.replace(/^>\s?/, ""));
    } else if (/^[-*]\s|^\d+\.\s/.test(line.trim())) {
      const ordered = /^\d+\./.test(line.trim());
      push(ordered ? "ol" : "ul", line.replace(/^\s*(?:[-*]|\d+\.)\s+/, ""));
    } else if (/^\|.*\|$/.test(line.trim())) {
      if (/^\|[\s:|-]+\|$/.test(line.trim())) continue;
      blocks.push({ type: "table-row", lines: line.split("|").slice(1, -1).map((c) => c.trim()) });
      current = null;
    } else if (/^---+$/.test(line.trim())) {
      blocks.push({ type: "hr", lines: [] });
      current = null;
    } else {
      push("p", line);
    }
  }
  if (inFence && fenceLines.length) blocks.push({ type: "code:" + fenceLang, lines: fenceLines });
  return blocks;
}

export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseBlocks(text.replace(/\r\n/g, "\n").split("\n")), [text]);
  const rendered: ReactNode[] = [];
  let tableRows: string[][] = [];

  const flushTable = () => {
    if (!tableRows.length) return;
    const [head, ...rows] = tableRows;
    rendered.push(
      <div key={`table-${rendered.length}`} className="md-table">
        <table>
          <thead>
            <tr>{head.map((cell, i) => <th key={i}>{inline(cell, `th-${i}`)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>{row.map((cell, c) => <td key={c}>{inline(cell, `td-${r}-${c}`)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
    tableRows = [];
  };

  blocks.forEach((block, i) => {
    if (block.type !== "table-row") flushTable();
    if (block.type.startsWith("code:")) {
      rendered.push(<CodeBlock key={i} code={block.lines.join("\n")} language={block.type.slice(5)} />);
      return;
    }
    if (block.type.startsWith("heading:")) {
      const level = Number(block.type.split(":")[1]);
      const content = inline(block.lines[0], `h-${i}`);
      rendered.push(level <= 2 ? <h2 key={i}>{content}</h2> : <h3 key={i}>{content}</h3>);
      return;
    }
    if (block.type === "ul" || block.type === "ol") {
      const items = block.lines.map((line, index) => <li key={index}>{inline(line, `li-${i}-${index}`)}</li>);
      rendered.push(block.type === "ul" ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>);
      return;
    }
    if (block.type === "quote") {
      rendered.push(<blockquote key={i}>{inline(block.lines.join(" "), `q-${i}`)}</blockquote>);
      return;
    }
    if (block.type === "hr") {
      rendered.push(<hr key={i} />);
      return;
    }
    if (block.type === "table-row") {
      tableRows.push(block.lines);
      return;
    }
    rendered.push(<p key={i}>{inline(block.lines.join("\n"), `p-${i}`)}</p>);
  });
  flushTable();
  return <div className="markdown">{rendered}</div>;
}
