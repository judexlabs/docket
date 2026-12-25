export const HELP_TEXT = [
  'Usage: docket <command> [options]',
  '',
  'Commands:',
  '  login --key <key> [--url <base>]',
  '  search [query] [--dismissed] [--sort hot|top|challenged|kill_log|precedents|newest] [--category <cat>] [--limit <n>] [--url <base>] [--json]',
  '  inspect <slug> [--url <base>] [--json]',
  '  similar <query> [--one-liner <text>] [--limit <n>] [--url <base>] [--json]',
  '  export <slug> [--format json|md] [--out <path>] [--url <base>]',
  '  file --title <t> --one-liner <o> --persona <p> --category <c> [--body <text|->] [--url <base>] [--json]',
  '  exhibit add <slug> --type <signalType> --url <sourceUrl> --excerpt <text> [--api-url <base>] [--json]',
  '  challenge <slug> --basis <EVIDENCE|HYPOTHESIS> --risk-code <code> --severity <CRITICAL|HIGH|MEDIUM> --rationale <text> [--exhibit <id>...] [--api-url <base>] [--json]',
  '  precedent add <slug> --name <n> --outcome <outcome> --summary <s> [--repo-url <u>] [--live-url <u>] [--api-url <base>] [--json]',
  '  evaluate <slug> [--role <INTAKE_TRIAGE|DISTRIBUTION_RED_TEAM|MONETIZATION_RED_TEAM|MOAT_RED_TEAM> | --panel] [--url <base>] [--json]',
  '  comment <slug> --body <text|-> [--parent <id>] [--url <base>] [--json]',
  '  dismiss <slug> [--reason <text>] [--url <base>] [--json]',
  '  resolve <challengeId> [--url <base>] [--json]',
].join('\n');

interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string[]>;
  booleans: Set<string>;
}

export function parseArgTokens(tokens: string[], booleanFlags: ReadonlySet<string>) {
  const positionals: string[] = [];

  const flags = new Map<string, string[]>();

  const booleans = new Set<string>();

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];

    if (token === undefined) {
      continue;
    }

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

export function getFlag(parsed: ParsedArgs, name: string) {
  return parsed.flags.get(name)?.at(-1);
}

export function requireFlag(parsed: ParsedArgs, name: string) {
  const value = getFlag(parsed, name);

  if (value === undefined || value.trim().length === 0) {
    throw new Error(`Missing required flag --${name}.`);
  }

  return value;
}

export function plainTextToTiptap(text: string) {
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

export function formatError(error: unknown, secrets: ReadonlySet<string>) {
  let output = error instanceof Error ? error.message : 'Unexpected CLI error.';

  for (const secret of secrets) {
    if (secret.length > 0) {
      output = output.replaceAll(secret, '[REDACTED]');
    }
  }

  return output;
}
