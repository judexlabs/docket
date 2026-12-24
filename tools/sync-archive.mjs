import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CaseExportSchema } from '../packages/protocol/dist/index.js';

const DEFAULT_API_URL = 'https://docket.judexlabs.com';
const LIST_PAGE_LIMIT = 50;
const MAX_LIST_PAGES = 1000;
const SAFE_SLUG_RE = /^[a-z0-9-]+$/;
const SAFE_YEAR_RE = /^\d{4}$/;
const ELIGIBLE_STATES = new Set(['PRECEDENT', 'VIABLE', 'DISMISSED']);

function validateApiUrl(rawUrl) {
  const trimmed = rawUrl.trim();

  if (trimmed.length === 0) throw new Error('API URL cannot be empty.');

  const parsed = new URL(trimmed);

  if (parsed.username || parsed.password) {
    throw new Error('API URL must not contain embedded credentials.');
  }

  if (parsed.search || parsed.hash) {
    throw new Error('API URL must not contain query parameters or fragments.');
  }

  const isLoopback =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('API URL must use HTTPS (HTTP is allowed only for loopback addresses).');
  }

  return parsed.toString().replace(/\/+$/, '');
}

function assertSafeSlug(slug) {
  if (typeof slug !== 'string' || !SAFE_SLUG_RE.test(slug)) {
    throw new Error(`Unsafe case slug rejected: ${String(slug)}`);
  }
}

function resolveSafeArchiveTarget(resolvedRoot, year, slug) {
  if (!SAFE_YEAR_RE.test(year)) {
    throw new Error(`Invalid archive year derived for slug "${slug}": ${year}`);
  }

  assertSafeSlug(slug);

  const relativePath = `${year}/${slug}.json`;
  const targetPath = path.resolve(resolvedRoot, relativePath);

  if (!targetPath.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`Archive path escaped root directory: ${relativePath}`);
  }

  return { relativePath, targetPath };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepEqual(a, b) {
  if (Object.is(a, b) || a === b) return true;

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;

    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }

    return true;
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a).filter((key) => a[key] !== undefined);
    const keysB = Object.keys(b).filter((key) => b[key] !== undefined);

    if (keysA.length !== keysB.length) return false;

    for (const key of keysA) {
      if (!Object.hasOwn(b, key) || b[key] === undefined || !deepEqual(a[key], b[key])) {
        return false;
      }
    }

    return true;
  }

  return false;
}

function stripVolatileFields(exported) {
  const { voteScore: _voteScore, updatedAt: _updatedAt, scores, ...rest } = exported;
  const { heatScore: _heatScore, ...restScores } = scores;

  return { ...rest, scores: restScores };
}

/**
 * Returns `true` when two case exports differ in substantive content, ignoring
 * volatile ranking/timestamp fields (`voteScore`, `scores.heatScore`, `updatedAt`).
 *
 * @param {import('../packages/protocol/dist/index.js').CaseExport} prev
 * @param {import('../packages/protocol/dist/index.js').CaseExport} next
 * @returns {boolean}
 */
export function isSubstantiveExportDiff(prev, next) {
  return !deepEqual(stripVolatileFields(prev), stripVolatileFields(next));
}

function isEligibleExport(exported) {
  const hasVerifiedExhibit = exported.exhibits.some((e) => e.verificationStatus === 'VERIFIED');

  if (exported.lifecycleState === 'PRECEDENT') {
    return exported.precedents.some((p) => p.verificationStatus === 'VERIFIED');
  }

  if (exported.lifecycleState === 'VIABLE') return hasVerifiedExhibit;

  if (exported.lifecycleState === 'DISMISSED') {
    return (
      hasVerifiedExhibit || exported.evaluations.length >= 1 || exported.challenges.length >= 1
    );
  }

  return false;
}

async function readExistingEntry(targetPath) {
  try {
    const raw = await readFile(targetPath, 'utf8');

    const checked = CaseExportSchema.safeParse(JSON.parse(raw));

    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

async function scanExistingArchive(resolvedRoot) {
  const existingBySlug = new Map();
  let yearEntries;

  try {
    yearEntries = await readdir(resolvedRoot, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return existingBySlug;
    }

    throw error;
  }

  for (const yearEntry of yearEntries) {
    if (
      yearEntry.isSymbolicLink() ||
      !yearEntry.isDirectory() ||
      !SAFE_YEAR_RE.test(yearEntry.name)
    ) {
      continue;
    }

    const fileEntries = await readdir(path.join(resolvedRoot, yearEntry.name), {
      withFileTypes: true,
    });

    for (const fileEntry of fileEntries) {
      if (fileEntry.isSymbolicLink() || !fileEntry.isFile() || !fileEntry.name.endsWith('.json')) {
        continue;
      }

      const slug = fileEntry.name.slice(0, -'.json'.length);

      if (!SAFE_SLUG_RE.test(slug)) continue;

      const { relativePath, targetPath } = resolveSafeArchiveTarget(
        resolvedRoot,
        yearEntry.name,
        slug,
      );

      const parsed = await readExistingEntry(targetPath);

      if (
        relativePath === '2026/sample-case.json' &&
        parsed?.id === 'case_2026_invoice_reconciler_001' &&
        parsed.slug !== 'sample-case'
      ) {
        continue;
      }

      existingBySlug.set(slug, { filePath: targetPath, relativePath, parsed });
    }
  }

  return existingBySlug;
}

async function fetchAllListedCases(baseUrl, fetchImpl) {
  const items = [];
  const seenCursors = new Set();
  let cursor;

  for (let pageIndex = 0; pageIndex < MAX_LIST_PAGES; pageIndex += 1) {
    const response = await fetchImpl(`${baseUrl}/api/rpc/cases/list`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        json: { sort: 'newest', limit: LIST_PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
      }),
    });

    if (!response.ok) throw new Error(`cases/list failed with HTTP ${response.status}.`);

    const payload = await response.json();

    const data =
      isPlainObject(payload) && 'json' in payload && isPlainObject(payload.json)
        ? payload.json
        : payload;

    if (!isPlainObject(data) || !Array.isArray(data.items)) {
      throw new Error('cases/list returned an unexpected payload shape.');
    }

    for (const row of data.items) {
      if (isPlainObject(row) && typeof row.slug === 'string') {
        items.push({
          slug: row.slug,
          lifecycleState: typeof row.lifecycleState === 'string' ? row.lifecycleState : undefined,
        });
      }
    }

    const nextCursor =
      typeof data.nextCursor === 'string' && data.nextCursor.length > 0
        ? data.nextCursor
        : undefined;

    if (!nextCursor || seenCursors.has(nextCursor)) break;

    seenCursors.add(nextCursor);

    cursor = nextCursor;
  }

  return items;
}

async function fetchCaseExport(baseUrl, slug, fetchImpl) {
  assertSafeSlug(slug);

  const response = await fetchImpl(`${baseUrl}/cases/${encodeURIComponent(slug)}/export.json`, {
    method: 'GET',
    headers: { accept: 'application/json' },
  });

  if (response.status === 404) return null;

  if (!response.ok) {
    throw new Error(`GET /cases/${slug}/export.json failed with HTTP ${response.status}.`);
  }

  const parsed = CaseExportSchema.safeParse(await response.json());

  if (!parsed.success) {
    throw new Error(`Export payload for "${slug}" failed CaseExportSchema validation.`);
  }

  return parsed.data;
}

async function writeArchiveFile(targetPath, exported, dryRun) {
  if (dryRun) return;

  await mkdir(path.dirname(targetPath), { recursive: true });

  await writeFile(targetPath, `${JSON.stringify(exported, null, 2)}\n`, 'utf8');
}

/**
 * Synchronizes eligible public cases into `<archiveDir>/<year>/<slug>.json`.
 *
 * @param {{
 *   apiUrl?: string;
 *   archiveDir?: string;
 *   fetchImpl?: typeof globalThis.fetch;
 *   dryRun?: boolean;
 * }} [options]
 * @returns {Promise<{ added: string[]; updated: string[]; removed: string[]; unchanged: string[] }>}
 */
export async function syncArchive(options = {}) {
  const baseUrl = validateApiUrl(options.apiUrl ?? DEFAULT_API_URL);
  const resolvedRoot = path.resolve(options.archiveDir ?? path.resolve(process.cwd(), 'cases'));
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const dryRun = options.dryRun ?? false;

  const existingBySlug = await scanExistingArchive(resolvedRoot);

  const listedCases = await fetchAllListedCases(baseUrl, fetchImpl);

  const added = [];
  const updated = [];
  const removed = [];
  const unchanged = [];
  const handledSlugs = new Set();

  async function syncSingleSlug(slug, existing) {
    const exported = await fetchCaseExport(baseUrl, slug, fetchImpl);

    if (exported === null) {
      if (existing) {
        if (!dryRun) await unlink(existing.filePath);

        removed.push(existing.relativePath);
      }

      return;
    }

    assertSafeSlug(exported.slug);

    if (exported.slug !== slug) {
      throw new Error(`Export slug mismatch: expected "${slug}", got "${exported.slug}".`);
    }

    const year = String(new Date(exported.createdAt).getUTCFullYear());

    const { relativePath, targetPath } = resolveSafeArchiveTarget(
      resolvedRoot,
      year,
      exported.slug,
    );

    if (!existing) {
      if (!isEligibleExport(exported)) return;

      await writeArchiveFile(targetPath, exported, dryRun);

      added.push(relativePath);

      return;
    }

    if (
      existing.parsed &&
      existing.relativePath === relativePath &&
      !isSubstantiveExportDiff(existing.parsed, exported)
    ) {
      unchanged.push(relativePath);

      return;
    }

    await writeArchiveFile(targetPath, exported, dryRun);

    if (!dryRun && existing.relativePath !== relativePath) await unlink(existing.filePath);

    updated.push(relativePath);
  }

  for (const item of listedCases) {
    assertSafeSlug(item.slug);

    if (handledSlugs.has(item.slug)) continue;

    const existing = existingBySlug.get(item.slug);

    if (!existing && item.lifecycleState && !ELIGIBLE_STATES.has(item.lifecycleState)) {
      handledSlugs.add(item.slug);

      continue;
    }

    handledSlugs.add(item.slug);

    await syncSingleSlug(item.slug, existing);
  }

  for (const [slug, existing] of existingBySlug) {
    if (handledSlugs.has(slug)) continue;

    handledSlugs.add(slug);

    await syncSingleSlug(slug, existing);
  }

  return { added, updated, removed, unchanged };
}

function parseCliArgs(argv) {
  let apiUrl = process.env.DOCKET_API_URL || DEFAULT_API_URL;
  let archiveDir = path.resolve(process.cwd(), 'cases');
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--api-url') {
      const value = argv[i + 1];

      if (!value) throw new Error('Missing value for --api-url.');

      apiUrl = value;

      i += 1;
    } else if (arg?.startsWith('--api-url=')) {
      apiUrl = arg.slice('--api-url='.length);
    } else if (arg === '--dir') {
      const value = argv[i + 1];

      if (!value) throw new Error('Missing value for --dir.');

      archiveDir = value;

      i += 1;
    } else if (arg?.startsWith('--dir=')) {
      archiveDir = arg.slice('--dir='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { apiUrl, archiveDir, dryRun };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  try {
    const cliOptions = parseCliArgs(process.argv.slice(2));

    const summary = await syncArchive(cliOptions);

    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    process.stderr.write(`sync-archive error: ${message}\n`);

    process.exitCode = 1;
  }
}
