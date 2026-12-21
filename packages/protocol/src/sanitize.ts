const SAFE_LANGUAGE_RE = /^[a-zA-Z0-9_+-]{1,32}$/;

const MAX_DEPTH = 32;

const MAX_NODES = 1000;

const MAX_RAW_TEXT_CHARS = 100_000;

const MAX_RAW_HREF_CHARS = 4096;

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

function endsWithTail(out: string[], tail: string) {
  if (out.length < tail.length) {
    return false;
  }

  const offset = out.length - tail.length;

  for (let index = 0; index < tail.length; index += 1) {
    if (out[offset + index] !== tail[index]) {
      return false;
    }
  }

  return true;
}

function reassembledCommentAdvance(out: string[], text: string, pos: number) {
  if (endsWithTail(out, '<!-') && text.startsWith('-', pos)) {
    return { popCount: 3, advance: 1 };
  }

  if (endsWithTail(out, '<!') && text.startsWith('--', pos)) {
    return { popCount: 2, advance: 2 };
  }

  if (endsWithTail(out, '<') && text.startsWith('!--', pos)) {
    return { popCount: 1, advance: 3 };
  }

  return null;
}

function stripHtmlCommentsLinear(text: string) {
  const out: string[] = [];
  let inComment = false;
  let index = 0;

  while (index < text.length) {
    if (!inComment) {
      if (text.startsWith('<!--', index)) {
        inComment = true;

        index += 4;

        continue;
      }

      out.push(text[index] ?? '');

      index += 1;

      continue;
    }

    let closeAdvance = 0;

    if (text.startsWith('-->', index)) {
      closeAdvance = 3;
    } else if (text.startsWith('--!>', index)) {
      closeAdvance = 4;
    }

    if (closeAdvance === 0) {
      index += 1;

      continue;
    }

    const nextIndex = index + closeAdvance;
    const reassembled = reassembledCommentAdvance(out, text, nextIndex);

    if (reassembled !== null) {
      out.length -= reassembled.popCount;

      index = nextIndex + reassembled.advance;

      continue;
    }

    inComment = false;

    index = nextIndex;
  }

  return out.join('');
}

function isStrippedCodePoint(code: number) {
  if (code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) {
    return true;
  }

  if (code === 0x00ad || code === 0x034f || code === 0x061c || code === 0x180e || code === 0xfeff) {
    return true;
  }

  if (
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2060 && code <= 0x2069)
  ) {
    return true;
  }

  return code >= 0xe0000 && code <= 0xe007f;
}

function stripControlAndInvisibleChars(text: string) {
  const out: string[] = [];

  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;

    if (!isStrippedCodePoint(code)) {
      out.push(ch);
    }
  }

  return out.join('');
}

export function stripInvisibleAndComments(text: string) {
  const normalized = text.replaceAll('\r\n', '\n');
  const withoutInvisible = stripControlAndInvisibleChars(normalized);

  return stripHtmlCommentsLinear(withoutInvisible);
}

function sanitizeHref(raw: unknown) {
  if (typeof raw !== 'string') {
    return null;
  }

  const capped = raw.length > MAX_RAW_HREF_CHARS ? raw.slice(0, MAX_RAW_HREF_CHARS) : raw;
  const cleaned = stripInvisibleAndComments(capped).trim();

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
  processedNodes: number;
};

function sanitizeNode(
  raw: unknown,
  depth: number,
  budget: Budget,
): { node: TiptapNode; text: string } | null {
  if (
    depth > MAX_DEPTH ||
    budget.remaining <= 0 ||
    budget.processedNodes >= MAX_NODES ||
    !isRecord(raw)
  ) {
    return null;
  }

  budget.processedNodes += 1;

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

    const capped =
      raw['text'].length > MAX_RAW_TEXT_CHARS
        ? raw['text'].slice(0, MAX_RAW_TEXT_CHARS)
        : raw['text'];

    const cleaned = stripInvisibleAndComments(capped);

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
    if (budget.remaining <= 0 || budget.processedNodes >= MAX_NODES) {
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
    }

    const result = sanitizeNode(child, depth + 1, budget);

    if (result !== null && result.text.length > 0) {
      if (needsSeparator) {
        textParts.push('\n');
      }

      children.push(result.node);

      textParts.push(result.text);
    } else if (needsSeparator) {
      budget.remaining += 1;
    }
  }

  if (children.length === 0 || textParts.length === 0) {
    return null;
  }

  const attrs = sanitizeAttrs(nodeType, raw['attrs']);
  const node: TiptapNode = { type: nodeType, content: children };

  if (attrs !== undefined) {
    node.attrs = attrs;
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
  const budget: Budget = { remaining: maxChars, processedNodes: 0 };
  const content: TiptapNode[] = [];
  const textParts: string[] = [];

  for (const child of rawContent) {
    if (budget.remaining <= 0 || budget.processedNodes >= MAX_NODES) {
      break;
    }

    const needsSeparator = textParts.length > 0;

    if (needsSeparator) {
      if (budget.remaining <= 1) {
        break;
      }

      budget.remaining -= 1;
    }

    const result = sanitizeNode(child, 1, budget);

    if (result !== null && result.text.length > 0) {
      if (needsSeparator) {
        textParts.push('\n');
      }

      content.push(result.node);

      textParts.push(result.text);
    } else if (needsSeparator) {
      budget.remaining += 1;
    }
  }

  return {
    json: { type: 'doc', content } satisfies TiptapDoc,
    plainText: textParts.join(''),
  };
}
