import {
  CaseInputSchema,
  ChallengeInputSchema,
  ExhibitInputSchema,
  PrecedentInputSchema,
} from '@judexlabs/docket-protocol';
import { createDocketHttpClient } from './client.ts';
import { DEFAULT_API_URL, resolveRuntimeConfig, writeCliConfig } from './config.ts';

export interface RunCliDeps {
  configPath?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof globalThis.fetch;
  writeOut?: (line: string) => void;
  writeErr?: (line: string) => void;
  readStdin?: () => Promise<string>;
}

const VALID_SORTS = new Set(['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest']);

const HELP_TEXT = [
  'Usage: docket <command> [options]',
  '',
  'Commands:',
  '  login --key <key> [--url <base>]',
  '  search [query] [--dismissed] [--sort hot|top|challenged|kill_log|precedents|newest] [--category <cat>] [--limit <n>] [--url <base>] [--json]',
  '  inspect <slug> [--url <base>] [--json]',
  '  file --title <t> --one-liner <o> --persona <p> --category <c> [--body <text|->] [--url <base>] [--json]',
  '  exhibit add <slug> --type <signalType> --url <sourceUrl> --excerpt <text> [--api-url <base>] [--json]',
  '  challenge <slug> --basis <EVIDENCE|HYPOTHESIS> --risk-code <code> --severity <CRITICAL|HIGH|MEDIUM> --rationale <text> [--exhibit <id>...] [--api-url <base>] [--json]',
  '  precedent add <slug> --name <n> --outcome <outcome> --summary <s> [--repo-url <u>] [--live-url <u>] [--api-url <base>] [--json]',
].join('\n');

interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string[]>;
  booleans: Set<string>;
}

function parseArgTokens(tokens: string[], booleanFlags: ReadonlySet<string>) {
  const positionals: string[] = [];

  const flags = new Map<string, string[]>();

  const booleans = new Set<string>();

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;

    if (token === '--') {
      positionals.push(...tokens.slice(i + 1));

      break;
    }

    if (token === '-h' || token === '--help') {
      booleans.add('help');

      continue;
    }

    if (token.startsWith('--')) {
      const eqIndex = token.indexOf('=');

      const rawName = eqIndex >= 0 ? token.slice(2, eqIndex) : token.slice(2);

      if (booleanFlags.has(rawName) && eqIndex < 0) {
        booleans.add(rawName);

        continue;
      }

      const value = eqIndex >= 0 ? token.slice(eqIndex + 1) : tokens[i + 1];

      if (value === undefined) {
        throw new Error(`Missing value for flag --${rawName}.`);
      }

      if (eqIndex < 0) {
        i += 1;
      }

      const existing = flags.get(rawName) ?? [];

      existing.push(value);

      flags.set(rawName, existing);

      continue;
    }

    positionals.push(token);
  }

  return { positionals, flags, booleans } satisfies ParsedArgs;
}

function getFlag(parsed: ParsedArgs, name: string) {
  return parsed.flags.get(name)?.at(-1);
}

function requireFlag(parsed: ParsedArgs, name: string) {
  const value = getFlag(parsed, name);

  if (value === undefined || value.trim().length === 0) {
    throw new Error(`Missing required flag --${name}.`);
  }

  return value;
}

function plainTextToTiptap(text: string) {
  const paragraphs = text
    .split(/\r?\n\s*\r?\n/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);

  return {
    type: 'doc',
    content: paragraphs.map((paragraph) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: paragraph }],
    })),
  };
}

function formatError(error: unknown, apiKey?: string) {
  const raw = error instanceof Error ? error.message : 'Unexpected CLI error.';

  return apiKey ? raw.replaceAll(apiKey, '[REDACTED]') : raw;
}

async function readDefaultStdin() {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString('utf8');
}

async function handleLogin(rest: string[], deps: RunCliDeps, writeOut: (line: string) => void) {
  const parsed = parseArgTokens(rest, new Set());

  const apiKey = requireFlag(parsed, 'key');

  const apiUrl = getFlag(parsed, 'url') ?? DEFAULT_API_URL;

  writeCliConfig({ apiUrl, apiKey }, deps.configPath);

  writeOut(`Saved Docket credentials for ${apiUrl.replace(/\/+$/, '')} (mode 0600).`);
}

async function handleSearch(rest: string[], deps: RunCliDeps, writeOut: (line: string) => void) {
  const parsed = parseArgTokens(rest, new Set(['dismissed', 'json']));

  const query = parsed.positionals.length > 0 ? parsed.positionals.join(' ') : undefined;

  const rawSort = parsed.booleans.has('dismissed')
    ? 'kill_log'
    : (getFlag(parsed, 'sort') ?? 'hot');

  if (!VALID_SORTS.has(rawSort)) {
    throw new Error(`Invalid --sort value: ${rawSort}.`);
  }

  const rawLimit = getFlag(parsed, 'limit');

  const limit = rawLimit !== undefined ? Number.parseInt(rawLimit, 10) : 20;

  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new Error('--limit must be an integer between 1 and 50.');
  }

  const category = getFlag(parsed, 'category');

  const config = resolveRuntimeConfig({
    urlOverride: getFlag(parsed, 'url') ?? getFlag(parsed, 'api-url'),
    env: deps.env,
    configPath: deps.configPath,
  });

  const client = createDocketHttpClient({
    baseUrl: config.apiUrl,
    apiKey: config.apiKey,
    fetchImpl: deps.fetchImpl,
  });

  const result = await client.listCases({
    sort: rawSort as 'hot' | 'top' | 'challenged' | 'kill_log' | 'precedents' | 'newest',
    ...(query !== undefined ? { query } : {}),
    ...(category !== undefined ? { category } : {}),
    limit,
  });

  if (parsed.booleans.has('json')) {
    writeOut(JSON.stringify(result, null, 2));

    return;
  }

  if (result.items.length === 0) {
    writeOut('No cases found.');

    return;
  }

  for (const item of result.items) {
    writeOut(`[${item.lifecycleState}] ${item.slug} — ${item.title} (${item.scoreComposite})`);
  }
}

async function handleInspect(rest: string[], deps: RunCliDeps, writeOut: (line: string) => void) {
  const parsed = parseArgTokens(rest, new Set(['json']));

  const slug = parsed.positionals[0];

  if (!slug) {
    throw new Error('Usage: docket inspect <slug> [--json]');
  }

  const config = resolveRuntimeConfig({
    urlOverride: getFlag(parsed, 'url') ?? getFlag(parsed, 'api-url'),
    env: deps.env,
    configPath: deps.configPath,
  });

  const client = createDocketHttpClient({
    baseUrl: config.apiUrl,
    apiKey: config.apiKey,
    fetchImpl: deps.fetchImpl,
  });

  const dossier = await client.getCaseBySlug(slug);

  if (parsed.booleans.has('json')) {
    writeOut(JSON.stringify(dossier, null, 2));

    return;
  }

  writeOut(`${dossier.title} (${dossier.slug})`);

  writeOut(
    `State: ${dossier.lifecycleState ?? 'UNKNOWN'} | Tier: ${dossier.qualityTier ?? 'UNKNOWN'}`,
  );

  if (dossier.oneLiner) {
    writeOut(dossier.oneLiner);
  }
}

async function handleFile(rest: string[], deps: RunCliDeps, writeOut: (line: string) => void) {
  const parsed = parseArgTokens(rest, new Set(['json']));

  const bodyFlag = getFlag(parsed, 'body');

  let bodyJson: Record<string, unknown> | undefined;

  if (bodyFlag !== undefined) {
    const rawBody = bodyFlag === '-' ? await (deps.readStdin ?? readDefaultStdin)() : bodyFlag;

    if (rawBody.trim().length > 0) {
      bodyJson = plainTextToTiptap(rawBody);
    }
  }

  const validated = CaseInputSchema.parse({
    title: requireFlag(parsed, 'title'),
    oneLiner: requireFlag(parsed, 'one-liner'),
    targetPersona: requireFlag(parsed, 'persona'),
    category: requireFlag(parsed, 'category'),
    ...(bodyJson ? { bodyJson } : {}),
  });

  const config = resolveRuntimeConfig({
    urlOverride: getFlag(parsed, 'url') ?? getFlag(parsed, 'api-url'),
    env: deps.env,
    configPath: deps.configPath,
  });

  const client = createDocketHttpClient({
    baseUrl: config.apiUrl,
    apiKey: config.apiKey,
    fetchImpl: deps.fetchImpl,
  });

  const created = await client.createCase(validated);

  writeOut(
    parsed.booleans.has('json')
      ? JSON.stringify(created, null, 2)
      : `Filed ${created.slug} (${created.id}) [${created.lifecycleState}]`,
  );
}

async function handleExhibitAdd(
  rest: string[],
  deps: RunCliDeps,
  writeOut: (line: string) => void,
) {
  const parsed = parseArgTokens(rest, new Set(['json']));

  const slug = parsed.positionals[0];

  if (!slug) {
    throw new Error(
      'Usage: docket exhibit add <slug> --type <signalType> --url <sourceUrl> --excerpt <text>',
    );
  }

  const validated = ExhibitInputSchema.parse({
    signalType: requireFlag(parsed, 'type'),
    sourceUrl: getFlag(parsed, 'source-url') ?? requireFlag(parsed, 'url'),
    excerptText: requireFlag(parsed, 'excerpt'),
  });

  const config = resolveRuntimeConfig({
    urlOverride: getFlag(parsed, 'api-url'),
    env: deps.env,
    configPath: deps.configPath,
  });

  const client = createDocketHttpClient({
    baseUrl: config.apiUrl,
    apiKey: config.apiKey,
    fetchImpl: deps.fetchImpl,
  });

  const target = await client.getCaseBySlug(slug);

  const exhibit = await client.addExhibit({ caseId: target.id, ...validated });

  writeOut(
    parsed.booleans.has('json')
      ? JSON.stringify(exhibit, null, 2)
      : `Added exhibit ${exhibit.id} (${exhibit.verificationStatus})`,
  );
}

async function handleChallenge(rest: string[], deps: RunCliDeps, writeOut: (line: string) => void) {
  const parsed = parseArgTokens(rest, new Set(['json']));

  const slug = parsed.positionals[0];

  if (!slug) {
    throw new Error(
      'Usage: docket challenge <slug> --basis <EVIDENCE|HYPOTHESIS> --risk-code <code> --severity <sev> --rationale <text> [--exhibit <id>...]',
    );
  }

  const validated = ChallengeInputSchema.parse({
    basis: requireFlag(parsed, 'basis'),
    riskCode: requireFlag(parsed, 'risk-code'),
    severity: requireFlag(parsed, 'severity'),
    rationale: requireFlag(parsed, 'rationale'),
    linkedExhibitIds: parsed.flags.get('exhibit') ?? [],
  });

  const config = resolveRuntimeConfig({
    urlOverride: getFlag(parsed, 'api-url') ?? getFlag(parsed, 'url'),
    env: deps.env,
    configPath: deps.configPath,
  });

  const client = createDocketHttpClient({
    baseUrl: config.apiUrl,
    apiKey: config.apiKey,
    fetchImpl: deps.fetchImpl,
  });

  const target = await client.getCaseBySlug(slug);

  const challenge = await client.addChallenge({ caseId: target.id, ...validated });

  writeOut(
    parsed.booleans.has('json')
      ? JSON.stringify(challenge, null, 2)
      : `Added challenge ${challenge.id} (${challenge.severity} / ${challenge.status})`,
  );
}

async function handlePrecedentAdd(
  rest: string[],
  deps: RunCliDeps,
  writeOut: (line: string) => void,
) {
  const parsed = parseArgTokens(rest, new Set(['json']));

  const slug = parsed.positionals[0];

  if (!slug) {
    throw new Error(
      'Usage: docket precedent add <slug> --name <n> --outcome <o> --summary <s> [--repo-url <u>] [--live-url <u>]',
    );
  }

  const validated = PrecedentInputSchema.parse({
    name: requireFlag(parsed, 'name'),
    outcome: requireFlag(parsed, 'outcome'),
    summary: requireFlag(parsed, 'summary'),
    ...(getFlag(parsed, 'repo-url') !== undefined ? { repoUrl: getFlag(parsed, 'repo-url') } : {}),
    ...(getFlag(parsed, 'live-url') !== undefined ? { liveUrl: getFlag(parsed, 'live-url') } : {}),
  });

  const config = resolveRuntimeConfig({
    urlOverride: getFlag(parsed, 'api-url') ?? getFlag(parsed, 'url'),
    env: deps.env,
    configPath: deps.configPath,
  });

  const client = createDocketHttpClient({
    baseUrl: config.apiUrl,
    apiKey: config.apiKey,
    fetchImpl: deps.fetchImpl,
  });

  const target = await client.getCaseBySlug(slug);

  const precedent = await client.addPrecedent({ caseId: target.id, ...validated });

  writeOut(
    parsed.booleans.has('json')
      ? JSON.stringify(precedent, null, 2)
      : `Added precedent ${precedent.id} (${precedent.outcome})`,
  );
}

export async function runCli(argv: string[], deps: RunCliDeps = {}) {
  const writeOut = deps.writeOut ?? ((line: string) => process.stdout.write(`${line}\n`));

  const writeErr = deps.writeErr ?? ((line: string) => process.stderr.write(`${line}\n`));

  const [command, subcommand, ...tail] = argv;

  if (!command || command === '--help' || command === '-h') {
    writeOut(HELP_TEXT);

    return 0;
  }

  try {
    switch (command) {
      case 'login':
        await handleLogin(argv.slice(1), deps, writeOut);

        return 0;
      case 'search':
        await handleSearch(argv.slice(1), deps, writeOut);

        return 0;
      case 'inspect':
        await handleInspect(argv.slice(1), deps, writeOut);

        return 0;
      case 'file':
        await handleFile(argv.slice(1), deps, writeOut);

        return 0;
      case 'exhibit':
        if (subcommand !== 'add') {
          throw new Error('Usage: docket exhibit add <slug> ...');
        }

        await handleExhibitAdd(tail, deps, writeOut);

        return 0;
      case 'challenge':
        await handleChallenge(argv.slice(1), deps, writeOut);

        return 0;
      case 'precedent':
        if (subcommand !== 'add') {
          throw new Error('Usage: docket precedent add <slug> ...');
        }

        await handlePrecedentAdd(tail, deps, writeOut);

        return 0;
      default:
        throw new Error(`Unknown command: ${command}`);
    }
  } catch (error) {
    const activeKey = (deps.env ?? process.env).DOCKET_API_KEY;

    writeErr(formatError(error, activeKey));

    return 1;
  }
}
