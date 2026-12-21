const HEX_DIGITS = '0123456789abcdef';

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function bytesToHex(bytes: Uint8Array) {
  let out = '';

  for (const byte of bytes) {
    out += HEX_DIGITS[byte >> 4] ?? '0';

    out += HEX_DIGITS[byte & 0x0f] ?? '0';
  }

  return out;
}

function rotr(value: number, shift: number) {
  return (value >>> shift) | (value << (32 - shift));
}

function sha256HexSync(input: string) {
  const raw = new TextEncoder().encode(input);
  const bitLen = raw.length * 8;
  const paddedLen = Math.ceil((raw.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);

  padded.set(raw);

  padded[raw.length] = 0x80;

  const view = new DataView(padded.buffer);

  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const words = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4, false);
    }

    for (let index = 16; index < 64; index += 1) {
      const w15 = words[index - 15] ?? 0;
      const w2 = words[index - 2] ?? 0;
      const w16 = words[index - 16] ?? 0;
      const w7 = words[index - 7] ?? 0;
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);

      words[index] = (w16 + s0 + w7 + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let index = 0; index < 64; index += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const k = SHA256_K[index] ?? 0;
      const w = words[index] ?? 0;
      const temp1 = (h + s1 + ch + k + w) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;

      g = f;

      f = e;

      e = (d + temp1) >>> 0;

      d = c;

      c = b;

      b = a;

      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;

    h1 = (h1 + b) >>> 0;

    h2 = (h2 + c) >>> 0;

    h3 = (h3 + d) >>> 0;

    h4 = (h4 + e) >>> 0;

    h5 = (h5 + f) >>> 0;

    h6 = (h6 + g) >>> 0;

    h7 = (h7 + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const digestView = new DataView(digest.buffer);

  digestView.setUint32(0, h0, false);

  digestView.setUint32(4, h1, false);

  digestView.setUint32(8, h2, false);

  digestView.setUint32(12, h3, false);

  digestView.setUint32(16, h4, false);

  digestView.setUint32(20, h5, false);

  digestView.setUint32(24, h6, false);

  digestView.setUint32(28, h7, false);

  return bytesToHex(digest);
}

export async function sha256Hex(input: string) {
  const bytes = new TextEncoder().encode(input);

  const buffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);

  return bytesToHex(new Uint8Array(buffer));
}

function parseInetAtonPart(part: string) {
  if (/^0[xX][0-9a-fA-F]+$/.test(part)) {
    return Number.parseInt(part.slice(2), 16);
  }

  if (/^0[0-7]+$/.test(part)) {
    return Number.parseInt(part, 8);
  }

  if (/^(?:0|[1-9][0-9]*)$/.test(part)) {
    return Number.parseInt(part, 10);
  }

  return null;
}

function parseIpv4Octets(value: string) {
  const parts = value.split('.');

  if (parts.length < 1 || parts.length > 4) {
    return null;
  }

  const parsedParts: number[] = [];

  for (const part of parts) {
    const parsed = parseInetAtonPart(part);

    if (parsed === null || !Number.isFinite(parsed) || parsed < 0) {
      return null;
    }

    parsedParts.push(parsed);
  }

  const last = parsedParts.at(-1) ?? 0;

  if (parts.length === 1) {
    if (last > 0xffffffff) {
      return null;
    }

    return [(last >>> 24) & 0xff, (last >>> 16) & 0xff, (last >>> 8) & 0xff, last & 0xff] as [
      number,
      number,
      number,
      number,
    ];
  }

  const leadingLimit = parts.length - 1;

  for (let index = 0; index < leadingLimit; index += 1) {
    if ((parsedParts[index] ?? 0) > 255) {
      return null;
    }
  }

  const remainingBits = (4 - leadingLimit) * 8;
  const maxTail = remainingBits === 32 ? 0xffffffff : (1 << remainingBits) - 1;

  if (last > maxTail) {
    return null;
  }

  const a = parsedParts[0] ?? 0;

  if (parts.length === 2) {
    return [a, (last >>> 16) & 0xff, (last >>> 8) & 0xff, last & 0xff] as [
      number,
      number,
      number,
      number,
    ];
  }

  const b = parsedParts[1] ?? 0;

  if (parts.length === 3) {
    return [a, b, (last >>> 8) & 0xff, last & 0xff] as [number, number, number, number];
  }

  return [a, b, parsedParts[2] ?? 0, last] as [number, number, number, number];
}

function isPrivateIpv4Octets(octets: [number, number, number, number]) {
  const [a, b] = octets;

  if (a === 0 || a === 10 || a === 127) {
    return true;
  }

  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }

  if (a === 169 && b === 254) {
    return true;
  }

  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }

  if (a === 192 && b === 168) {
    return true;
  }

  if (a === 198 && (b === 18 || b === 19)) {
    return true;
  }

  return a >= 224;
}

function parseIpv6Hextets(rawHost: string) {
  const zoneIndex = rawHost.indexOf('%');
  const withoutZone = zoneIndex >= 0 ? rawHost.slice(0, zoneIndex) : rawHost;

  if (!withoutZone.includes(':')) {
    return null;
  }

  const doubleColonParts = withoutZone.split('::');

  if (doubleColonParts.length > 2) {
    return null;
  }

  const parseSegmentList = (segment: string) => {
    if (segment === '') {
      return [] as number[];
    }

    const items = segment.split(':');
    const values: number[] = [];

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index] ?? '';

      if (item.includes('.')) {
        if (index !== items.length - 1) {
          return null;
        }

        const octets = parseIpv4Octets(item);

        if (octets === null) {
          return null;
        }

        values.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(item)) {
          return null;
        }

        values.push(Number.parseInt(item, 16));
      }
    }

    return values;
  };

  const left = parseSegmentList(doubleColonParts[0] ?? '');

  if (left === null) {
    return null;
  }

  if (doubleColonParts.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseSegmentList(doubleColonParts[1] ?? '');

  if (right === null || left.length + right.length >= 8) {
    return null;
  }

  const zerosNeeded = 8 - left.length - right.length;

  return [...left, ...Array.from({ length: zerosNeeded }, () => 0), ...right];
}

function embeddedIpv4Octets(h6: number, h7: number) {
  return [(h6 >> 8) & 0xff, h6 & 0xff, (h7 >> 8) & 0xff, h7 & 0xff] satisfies [
    number,
    number,
    number,
    number,
  ];
}

function isPrivateIpv6Hextets(hextets: number[]) {
  const h0 = hextets[0] ?? 0;
  const h1 = hextets[1] ?? 0;
  const h2 = hextets[2] ?? 0;
  const h3 = hextets[3] ?? 0;
  const h4 = hextets[4] ?? 0;
  const h5 = hextets[5] ?? 0;
  const h6 = hextets[6] ?? 0;
  const h7 = hextets[7] ?? 0;

  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    if (h6 === 0 && (h7 === 0 || h7 === 1)) {
      return true;
    }

    return isPrivateIpv4Octets(embeddedIpv4Octets(h6, h7));
  }

  if ((h0 & 0xff00) === 0xff00) {
    return true;
  }

  if ((h0 & 0xfe00) === 0xfc00 || (h0 & 0xffc0) === 0xfe80) {
    return true;
  }

  if (h0 === 0x2002) {
    return true;
  }

  if (
    h0 === 0x0064 &&
    h1 === 0xff9b &&
    ((h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) || h2 === 0x0001)
  ) {
    return true;
  }

  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return isPrivateIpv4Octets(embeddedIpv4Octets(h6, h7));
  }

  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0xffff && h5 === 0) {
    return isPrivateIpv4Octets(embeddedIpv4Octets(h6, h7));
  }

  return false;
}

export function isPrivateOrReservedIp(hostOrIp: string) {
  let normalized = hostOrIp.trim().toLowerCase();

  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    normalized = normalized.slice(1, -1);
  }

  while (normalized.endsWith('.')) {
    normalized = normalized.slice(0, -1);
  }

  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized === 'internal' ||
    normalized.endsWith('.internal') ||
    normalized === 'home.arpa' ||
    normalized.endsWith('.home.arpa')
  ) {
    return true;
  }

  const ipv4 = parseIpv4Octets(normalized);

  if (ipv4 !== null) {
    return isPrivateIpv4Octets(ipv4);
  }

  const ipv6 = parseIpv6Hextets(normalized);

  if (ipv6 !== null) {
    return isPrivateIpv6Hextets(ipv6);
  }

  return false;
}

export function validateExhibitUrl(rawUrl: string) {
  const trimmed = rawUrl.trim();

  if (trimmed.length === 0 || trimmed.length > 2048) {
    return {
      ok: false as const,
      reason: 'Exhibit URL must be between 1 and 2048 characters.',
    };
  }

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false as const, reason: 'Exhibit URL is not a valid URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false as const, reason: 'Exhibit URL must use https://.' };
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return {
      ok: false as const,
      reason: 'Exhibit URL must not include embedded credentials.',
    };
  }

  if (isPrivateOrReservedIp(parsed.hostname)) {
    return {
      ok: false as const,
      reason: 'Exhibit URL must not target private, local, or reserved hosts.',
    };
  }

  parsed.hash = '';

  const normalizedUrl = parsed.href;

  return {
    ok: true as const,
    normalizedUrl,
    urlHash: sha256HexSync(normalizedUrl),
  };
}
