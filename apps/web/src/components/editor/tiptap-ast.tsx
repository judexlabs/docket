import { sanitizeTiptapDoc } from '@judexlabs/docket-protocol';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils.ts';

interface SanitizedMark {
  type: string;
  attrs?: { href?: unknown };
}

interface SanitizedNode {
  type: string;
  attrs?: { level?: number; language?: string };
  marks?: SanitizedMark[];
  text?: string;
  content?: SanitizedNode[];
}

export function isSafeHttpUrl(raw: unknown) {
  if (typeof raw !== 'string') {
    return null;
  }

  try {
    const parsed = new URL(raw.trim());

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }

    return parsed.href;
  } catch {
    return null;
  }
}

export function emptyTiptapDoc() {
  return {
    type: 'doc',
    content: [{ type: 'paragraph' }],
  } as Record<string, unknown>;
}

export function plainTextToTiptapDoc(text: string) {
  const trimmed = text.trim();

  if (trimmed.length === 0) {
    return emptyTiptapDoc();
  }

  const paragraphs = trimmed
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: chunk }],
    }));

  return sanitizeTiptapDoc({
    type: 'doc',
    content: paragraphs.length > 0 ? paragraphs : [{ type: 'paragraph' }],
  }).json as Record<string, unknown>;
}

function renderTextWithMarks(node: SanitizedNode, key: string) {
  const baseText = node.text ?? '';

  if (!node.marks || node.marks.length === 0) {
    return baseText;
  }

  return node.marks.reduce<ReactNode>((acc, mark, index) => {
    const markKey = `${key}-m-${index}`;

    if (mark.type === 'bold') {
      return <strong key={markKey}>{acc}</strong>;
    }

    if (mark.type === 'italic') {
      return <em key={markKey}>{acc}</em>;
    }

    if (mark.type === 'code') {
      return (
        <code
          key={markKey}
          className="rounded-sm bg-surface-elevated px-1 py-0.5 font-mono text-[0.85em] text-ink"
        >
          {acc}
        </code>
      );
    }

    if (mark.type === 'link') {
      const safeHref = isSafeHttpUrl(mark.attrs?.href);

      if (safeHref) {
        return (
          <a
            key={markKey}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-accent-ink underline underline-offset-4 hover:opacity-85"
          >
            {acc}
          </a>
        );
      }
    }

    return acc;
  }, baseText);
}

function renderSanitizedNode(node: SanitizedNode, key: string): ReactNode {
  if (node.type === 'text') {
    return <span key={key}>{renderTextWithMarks(node, key)}</span>;
  }

  if (node.type === 'hardBreak') {
    return <br key={key} />;
  }

  const children = (node.content ?? []).map((child, idx) =>
    renderSanitizedNode(child, `${key}-${idx}`),
  );

  switch (node.type) {
    case 'paragraph':
      return (
        <p key={key} className="leading-relaxed text-ink">
          {children}
        </p>
      );
    case 'heading': {
      const level = node.attrs?.level ?? 2;

      if (level === 2) {
        return (
          <h2 key={key} className="pt-2 text-xl font-semibold tracking-tight text-ink">
            {children}
          </h2>
        );
      }

      if (level === 3) {
        return (
          <h3 key={key} className="pt-1 text-lg font-semibold tracking-tight text-ink">
            {children}
          </h3>
        );
      }

      return (
        <h4 key={key} className="text-base font-semibold tracking-tight text-ink">
          {children}
        </h4>
      );
    }
    case 'bulletList':
      return (
        <ul key={key} className="list-disc space-y-1 pl-6 text-ink">
          {children}
        </ul>
      );
    case 'orderedList':
      return (
        <ol key={key} className="list-decimal space-y-1 pl-6 text-ink">
          {children}
        </ol>
      );
    case 'listItem':
      return <li key={key}>{children}</li>;
    case 'blockquote':
      return (
        <blockquote
          key={key}
          className="border-l-2 border-border pl-4 leading-relaxed text-ink-muted"
        >
          {children}
        </blockquote>
      );
    case 'codeBlock':
      return (
        <pre
          key={key}
          className="overflow-x-auto rounded-md border border-border bg-surface-elevated p-3 font-mono text-xs text-ink"
        >
          <code>{children}</code>
        </pre>
      );
    default:
      return null;
  }
}

export function renderSanitizedBody(
  bodyJson: string | Record<string, unknown> | null | undefined,
  fallbackText: string,
  className?: string,
) {
  let parsedRaw: unknown = null;

  if (typeof bodyJson === 'string') {
    try {
      parsedRaw = JSON.parse(bodyJson);
    } catch {
      parsedRaw = null;
    }
  } else if (bodyJson && typeof bodyJson === 'object') {
    parsedRaw = bodyJson;
  }

  const sanitized = sanitizeTiptapDoc(parsedRaw);

  if (sanitized.json.content.length === 0) {
    const paragraphs = fallbackText
      .split(/\n{2,}/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    return (
      <div className={cn('space-y-3 text-sm leading-relaxed text-ink', className)}>
        {paragraphs.length > 0 ? (
          paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)
        ) : (
          <p className="text-ink-muted">No details provided.</p>
        )}
      </div>
    );
  }

  return (
    <div
      data-slot="tiptap-json-viewer"
      className={cn('space-y-3 text-sm leading-relaxed text-ink', className)}
    >
      {sanitized.json.content.map((node, index) =>
        renderSanitizedNode(node as SanitizedNode, `doc-${index}`),
      )}
    </div>
  );
}
