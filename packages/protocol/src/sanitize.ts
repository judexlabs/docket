const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

const SAFE_LANGUAGE_RE = /^[a-zA-Z0-9_+-]{1,32}$/;

const MAX_DEPTH = 32;

const DEFAULT_MAX_CHARS = 10_000;

type TiptapMark =
  | { type: 'bold' }
  | { type: 'italic' }
  | { type: 'code' }
  | { type: 'link'; attrs: { href: string } };

type TiptapNode = {
  type: string;
  attrs?: { level?: number; language?: string };
  marks?: TiptapMark[];
  text?: string;
  content?: TiptapNode[];
};

type TiptapDoc = {
  type: 'doc';
  content: TiptapNode[];
};

const CONTAINER_NODES = new Set<string>([
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
]);

const SIMPLE_MARKS = new Set<string>(['bold', 'italic', 'code']);

const BLOCK_SEPARATOR_NODES = new Set<string>([
  'paragraph',
  'heading',
  'listItem',
  'blockquote',
  'codeBlock',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stripControlChars(text: string) {
  let out = '';

  for (const ch of text) {
    const code = ch.charCodeAt(0);

    const isControl =
      code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127;

    if (!isControl) {
      out += ch;
    }
  }

  return out;
}

export function stripInvisibleAndComments(text: string) {
  let current = text.replaceAll('\r\n', '\n');
  let previous = '';

  while (current !== previous) {
    previous = current;

    current = current.replace(HTML_COMMENT_RE, '');
  }

  return stripControlChars(current.replace(INVISIBLE_CHARS_RE, ''));
}

function sanitizeHref(raw: unknown) {
  if (typeof raw !== 'string') {
    return null;
  }

  const cleaned = stripInvisibleAndComments(raw).trim();

  if (cleaned.length === 0 || cleaned.length > 2048) {
    return null;
  }

  try {
    const parsed = new URL(cleaned);

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }

    return parsed.href;
  } catch {
    return null;
  }
}

function sanitizeMarks(rawMarks: unknown) {
  if (!Array.isArray(rawMarks)) {
    return undefined;
  }

  const sanitized: TiptapMark[] = [];

  for (const item of rawMarks) {
    if (!isRecord(item) || typeof item['type'] !== 'string') {
      continue;
    }

    const markType = item['type'];

    if (markType === 'bold' || markType === 'italic' || markType === 'code') {
      if (SIMPLE_MARKS.has(markType)) {
        sanitized.push({ type: markType });
      }

      continue;
    }

    if (markType === 'link' && isRecord(item['attrs'])) {
      const href = sanitizeHref(item['attrs']['href']);

      if (href !== null) {
        sanitized.push({ type: 'link', attrs: { href } });
      }
    }
  }

  return sanitized.length > 0 ? sanitized : undefined;
}

function sanitizeAttrs(nodeType: string, rawAttrs: unknown) {
  if (nodeType === 'heading') {
    const rawLevel = isRecord(rawAttrs) ? rawAttrs['level'] : 2;
    const numeric = typeof rawLevel === 'number' && Number.isInteger(rawLevel) ? rawLevel : 2;
    const clamped = Math.max(2, Math.min(4, numeric));

    return { level: clamped };
  }

  if (nodeType === 'codeBlock' && isRecord(rawAttrs)) {
    const language = rawAttrs['language'];

    if (typeof language === 'string' && SAFE_LANGUAGE_RE.test(language)) {
      return { language };
    }
  }

  return undefined;
}

type Budget = {
  remaining: number;
};

function sanitizeNode(
  raw: unknown,
  depth: number,
  budget: Budget,
): { node: TiptapNode; text: string } | null {
  if (depth > MAX_DEPTH || budget.remaining <= 0 || !isRecord(raw)) {
    return null;
  }

  const nodeType = raw['type'];

  if (typeof nodeType !== 'string') {
    return null;
  }

  if (nodeType === 'hardBreak') {
    if (budget.remaining < 1) {
      return null;
    }

    budget.remaining -= 1;

    return { node: { type: 'hardBreak' }, text: '\n' };
  }

  if (nodeType === 'text') {
    if (typeof raw['text'] !== 'string') {
      return null;
    }

    const cleaned = stripInvisibleAndComments(raw['text']);

    if (cleaned.length === 0) {
      return null;
    }

    const clipped = cleaned.slice(0, budget.remaining);

    budget.remaining -= clipped.length;

    const marks = sanitizeMarks(raw['marks']);

    const node: TiptapNode = marks
      ? { type: 'text', text: clipped, marks }
      : { type: 'text', text: clipped };

    return { node, text: clipped };
  }

  if (!CONTAINER_NODES.has(nodeType)) {
    return null;
  }

  const rawChildren = Array.isArray(raw['content']) ? raw['content'] : [];
  const children: TiptapNode[] = [];
  const textParts: string[] = [];

  for (const child of rawChildren) {
    if (budget.remaining <= 0) {
      break;
    }

    const childNodeType = isRecord(child) ? child['type'] : undefined;

    const needsSeparator =
      textParts.length > 0 &&
      typeof childNodeType === 'string' &&
      BLOCK_SEPARATOR_NODES.has(childNodeType);

    if (needsSeparator) {
      if (budget.remaining <= 1) {
        break;
      }

      budget.remaining -= 1;

      textParts.push('\n');
    }

    const result = sanitizeNode(child, depth + 1, budget);

    if (result !== null) {
      children.push(result.node);

      if (result.text.length > 0) {
        textParts.push(result.text);
      }
    } else if (needsSeparator) {
      budget.remaining += 1;

      textParts.pop();
    }
  }

  const attrs = sanitizeAttrs(nodeType, raw['attrs']);
  const node: TiptapNode = { type: nodeType };

  if (attrs !== undefined) {
    node.attrs = attrs;
  }

  if (children.length > 0) {
    node.content = children;
  }

  return { node, text: textParts.join('') };
}

export function sanitizeTiptapDoc(input: unknown, opts?: { maxChars?: number }) {
  const requestedMax = opts?.maxChars;

  const maxChars =
    typeof requestedMax === 'number' && Number.isFinite(requestedMax) && requestedMax >= 0
      ? Math.floor(requestedMax)
      : DEFAULT_MAX_CHARS;

  if (!isRecord(input) || input['type'] !== 'doc') {
    return {
      json: { type: 'doc', content: [] } satisfies TiptapDoc,
      plainText: '',
    };
  }

  const rawContent = Array.isArray(input['content']) ? input['content'] : [];
  const budget: Budget = { remaining: maxChars };
  const content: TiptapNode[] = [];
  const textParts: string[] = [];

  for (const child of rawContent) {
    if (budget.remaining <= 0) {
      break;
    }

    const needsSeparator = textParts.length > 0;

    if (needsSeparator) {
      if (budget.remaining <= 1) {
        break;
      }

      budget.remaining -= 1;

      textParts.push('\n');
    }

    const result = sanitizeNode(child, 1, budget);

    if (result !== null) {
      content.push(result.node);

      if (result.text.length > 0) {
        textParts.push(result.text);
      }
    } else if (needsSeparator) {
      budget.remaining += 1;

      textParts.pop();
    }
  }

  return {
    json: { type: 'doc', content } satisfies TiptapDoc,
    plainText: textParts.join(''),
  };
}
