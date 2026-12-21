import type { VerificationStatus } from '@judexlabs/docket-protocol';
import { stripInvisibleAndComments } from '@judexlabs/docket-protocol';

export const MAX_SNAPSHOT_BYTES = 32_768;

const MAX_RESPONSE_BODY_BYTES = 262_144;

const SKIPPED_HTML_BLOCKS = ['script', 'style', 'noscript', 'svg'];

export interface ExhibitSnapshotPayload {
  schemaVersion: '1.0.0';
  normalizedUrl: string;
  httpStatus: number | null;
  verificationStatus: VerificationStatus;
  source: 'fetch' | 'browser' | 'error';
  snapshotSha256: string;
  capturedAt: string;
  truncated: boolean;
  excerpt: string;
}

function decodeBasicEntities(input: string) {
  return input
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'");
}

function normalizeWhitespace(input: string) {
  return stripInvisibleAndComments(input).replace(/\s+/g, ' ').trim();
}

export function extractReadableTextFromHtml(rawHtml: string) {
  const withoutComments = stripInvisibleAndComments(rawHtml);

  const lower = withoutComments.toLowerCase();

  let out = '';

  let index = 0;

  while (index < withoutComments.length) {
    if (withoutComments[index] !== '<') {
      out += withoutComments[index];

      index += 1;

      continue;
    }

    let skipped = false;

    for (const tag of SKIPPED_HTML_BLOCKS) {
      const openPrefix = `<${tag}`;

      if (lower.startsWith(openPrefix, index)) {
        const afterName = lower[index + openPrefix.length] ?? '';

        if (afterName === '>' || afterName === ' ' || afterName === '\n' || afterName === '\t') {
          const closeMarker = `</${tag}`;

          const closeIdx = lower.indexOf(closeMarker, index + openPrefix.length);

          if (closeIdx === -1) {
            return normalizeWhitespace(out);
          }

          const closeEnd = lower.indexOf('>', closeIdx + closeMarker.length);

          index = closeEnd === -1 ? withoutComments.length : closeEnd + 1;

          out += ' ';

          skipped = true;

          break;
        }
      }
    }

    if (skipped) {
      continue;
    }

    const tagEnd = withoutComments.indexOf('>', index + 1);

    if (tagEnd === -1) {
      break;
    }

    out += ' ';

    index = tagEnd + 1;
  }

  return normalizeWhitespace(decodeBasicEntities(out));
}

export function extractTextFromBody(rawBody: string, contentType: string | null) {
  const normalizedType = contentType?.toLowerCase() ?? '';

  if (normalizedType.includes('application/json') || normalizedType.includes('text/plain')) {
    return normalizeWhitespace(rawBody);
  }

  return extractReadableTextFromHtml(rawBody);
}

export async function readBoundedBody(response: Response) {
  if (!response.body) {
    const raw = await response.text();

    return raw.slice(0, MAX_RESPONSE_BODY_BYTES);
  }

  const reader = response.body.getReader();

  const chunks: Uint8Array[] = [];

  let totalBytes = 0;

  try {
    while (totalBytes < MAX_RESPONSE_BODY_BYTES) {
      const { done, value } = await reader.read();

      if (done || !value) {
        break;
      }

      const remaining = MAX_RESPONSE_BODY_BYTES - totalBytes;

      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));

        totalBytes += remaining;

        await reader.cancel();

        break;
      }

      chunks.push(value);

      totalBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);

  let offset = 0;

  for (const chunk of chunks) {
    combined.set(chunk, offset);

    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

export function encodeBoundedSnapshotJson(
  payload: ExhibitSnapshotPayload,
  maxBytes = MAX_SNAPSHOT_BYTES,
) {
  const encoder = new TextEncoder();

  const fullBytes = encoder.encode(JSON.stringify(payload));

  if (fullBytes.byteLength <= maxBytes) {
    return fullBytes;
  }

  const codePoints = Array.from(payload.excerpt);

  let low = 0;

  let high = codePoints.length;

  let bestBytes = encoder.encode(JSON.stringify({ ...payload, truncated: true, excerpt: '' }));

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);

    const candidate: ExhibitSnapshotPayload = {
      ...payload,
      truncated: true,
      excerpt: codePoints.slice(0, mid).join(''),
    };

    const candidateBytes = encoder.encode(JSON.stringify(candidate));

    if (candidateBytes.byteLength <= maxBytes) {
      bestBytes = candidateBytes;

      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return bestBytes;
}
