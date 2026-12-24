import {
  CaseInputSchema,
  ChallengeInputSchema,
  ExhibitInputSchema,
  PrecedentInputSchema,
} from '@judexlabs/docket-protocol';
import {
  HELP_TEXT,
  formatError,
  getFlag,
  parseArgTokens,
  plainTextToTiptap,
  requireFlag,
} from './args.ts';
import { createDocketHttpClient } from './client.ts';
import { DEFAULT_API_URL, readCliConfig, resolveRuntimeConfig, writeCliConfig } from './config.ts';
import { formatCaseDossier } from './format.ts';
import { dispatchWorkflowCommand } from './workflow-commands.ts';

export interface RunCliDeps {
  configPath?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof globalThis.fetch;
  writeOut?: (line: string) => void;
  writeErr?: (line: string) => void;
  readStdin?: () => Promise<string>;
}

const VALID_SORTS = new Set(['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest']);

function createClientForRequest(
  deps: RunCliDeps,
  urlOverride: string | undefined,
  trackSecret: (secret?: string) => void,
) {
  const config = resolveRuntimeConfig({
    urlOverride,
    env: deps.env,
    configPath: deps.configPath,
  });

  trackSecret(config.apiKey);

  return createDocketHttpClient({
    baseUrl: config.apiUrl,
    apiKey: config.apiKey,
    fetchImpl: deps.fetchImpl,
  });
}

async function readDefaultStdin() {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString('utf8');
}

async function handleLogin(
  rest: string[],
  deps: RunCliDeps,
  writeOut: (line: string) => void,
  trackSecret: (secret?: string) => void,
) {
  const parsed = parseArgTokens(rest, new Set());

  const apiKey = requireFlag(parsed, 'key');

  trackSecret(apiKey);

  trackSecret(apiKey.trim());

  const apiUrl = getFlag(parsed, 'url') ?? DEFAULT_API_URL;

  writeCliConfig({ apiUrl, apiKey }, deps.configPath);

  writeOut(`Saved Docket credentials for ${apiUrl.replace(/\/+$/, '')} (mode 0600).`);
}

async function handleSearch(
  rest: string[],
  deps: RunCliDeps,
  writeOut: (line: string) => void,
  trackSecret: (secret?: string) => void,
) {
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

  const client = createClientForRequest(
    deps,
    getFlag(parsed, 'url') ?? getFlag(parsed, 'api-url'),
    trackSecret,
  );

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

async function handleInspect(
  rest: string[],
  deps: RunCliDeps,
  writeOut: (line: string) => void,
  trackSecret: (secret?: string) => void,
) {
  const parsed = parseArgTokens(rest, new Set(['json']));

  const slug = parsed.positionals[0];

  if (!slug) {
    throw new Error('Usage: docket inspect <slug> [--json]');
  }

  const client = createClientForRequest(
    deps,
    getFlag(parsed, 'url') ?? getFlag(parsed, 'api-url'),
    trackSecret,
  );

  const dossier = await client.getCaseBySlug(slug);

  if (parsed.booleans.has('json')) {
    writeOut(JSON.stringify(dossier, null, 2));

    return;
  }

  writeOut(formatCaseDossier(dossier));
}

async function handleFile(
  rest: string[],
  deps: RunCliDeps,
  writeOut: (line: string) => void,
  trackSecret: (secret?: string) => void,
) {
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

  const client = createClientForRequest(
    deps,
    getFlag(parsed, 'url') ?? getFlag(parsed, 'api-url'),
    trackSecret,
  );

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
  trackSecret: (secret?: string) => void,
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

  const client = createClientForRequest(deps, getFlag(parsed, 'api-url'), trackSecret);

  const target = await client.getCaseBySlug(slug);

  const exhibit = await client.addExhibit({ caseId: target.id, ...validated });

  writeOut(
    parsed.booleans.has('json')
      ? JSON.stringify(exhibit, null, 2)
      : `Added exhibit ${exhibit.id} (${exhibit.verificationStatus})`,
  );
}

async function handleChallenge(
  rest: string[],
  deps: RunCliDeps,
  writeOut: (line: string) => void,
  trackSecret: (secret?: string) => void,
) {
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

  const client = createClientForRequest(
    deps,
    getFlag(parsed, 'api-url') ?? getFlag(parsed, 'url'),
    trackSecret,
  );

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
  trackSecret: (secret?: string) => void,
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

  const client = createClientForRequest(
    deps,
    getFlag(parsed, 'api-url') ?? getFlag(parsed, 'url'),
    trackSecret,
  );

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

  const knownSecrets = new Set<string>();

  const trackSecret = (value?: string) => {
    const trimmed = value?.trim();

    if (trimmed) {
      knownSecrets.add(trimmed);
    }
  };

  trackSecret((deps.env ?? process.env).DOCKET_API_KEY);

  trackSecret(readCliConfig(deps.configPath).apiKey);

  const [command, subcommand, ...tail] = argv;

  if (!command || command === '--help' || command === '-h') {
    writeOut(HELP_TEXT);

    return 0;
  }

  try {
    switch (command) {
      case 'login':
        await handleLogin(argv.slice(1), deps, writeOut, trackSecret);

        return 0;
      case 'search':
        await handleSearch(argv.slice(1), deps, writeOut, trackSecret);

        return 0;
      case 'inspect':
        await handleInspect(argv.slice(1), deps, writeOut, trackSecret);

        return 0;
      case 'file':
        await handleFile(argv.slice(1), deps, writeOut, trackSecret);

        return 0;
      case 'exhibit':
        if (subcommand !== 'add') {
          throw new Error('Usage: docket exhibit add <slug> ...');
        }

        await handleExhibitAdd(tail, deps, writeOut, trackSecret);

        return 0;
      case 'challenge':
        await handleChallenge(argv.slice(1), deps, writeOut, trackSecret);

        return 0;
      case 'precedent':
        if (subcommand !== 'add') {
          throw new Error('Usage: docket precedent add <slug> ...');
        }

        await handlePrecedentAdd(tail, deps, writeOut, trackSecret);

        return 0;
      default: {
        const handled = await dispatchWorkflowCommand(command, argv.slice(1), {
          createClient: (urlOverride) => createClientForRequest(deps, urlOverride, trackSecret),
          writeOut,
          readStdin: deps.readStdin ?? readDefaultStdin,
        });

        if (handled) {
          return 0;
        }

        throw new Error(`Unknown command: ${command}`);
      }
    }
  } catch (error) {
    writeErr(formatError(error, knownSecrets));

    return 1;
  }
}
