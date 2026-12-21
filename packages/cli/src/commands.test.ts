import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli } from './commands.ts';
import { resolveRuntimeConfig, writeCliConfig } from './config.ts';

interface RecordedCall {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

function createIo() {
  const stdout: string[] = [];

  const stderr: string[] = [];

  return {
    stdout,
    stderr,
    io: {
      writeOut: (line: string) => {
        stdout.push(line);
      },
      writeErr: (line: string) => {
        stderr.push(line);
      },
      readStdin: async () => 'Detailed case body from stdin.',
    },
  };
}

function createFakeFetch(responder: (call: RecordedCall) => Response) {
  const calls: RecordedCall[] = [];

  const fetchImpl: typeof globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    const method = init?.method ?? 'GET';

    const headers = new Headers(init?.headers);

    const rawBody = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

    const call = { url, method, headers, body: rawBody };

    calls.push(call);

    return responder(call);
  };

  return { calls, fetchImpl };
}

const tempDirs: string[] = [];

function makeTempConfigPath() {
  const dir = mkdtempSync(join(tmpdir(), 'docket-cli-test-'));

  tempDirs.push(dir);

  return join(dir, 'config.json');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();

    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('docket CLI commands', () => {
  it('saves login config with 0600 permissions, enforces HTTPS outside loopback, and never echoes the key', async () => {
    const configPath = makeTempConfigPath();

    const secretKey = 'dk_test_secret_cli_key_do_not_echo';

    const badIo = createIo();

    const badCode = await runCli(
      ['login', '--url', 'http://docket.example.com', '--key', secretKey],
      { configPath, env: {}, ...badIo.io },
    );

    expect(badCode).toBe(1);
    expect(badIo.stderr.join('\n')).toMatch(/https/i);
    expect(badIo.stdout.join('\n') + badIo.stderr.join('\n')).not.toContain(secretKey);

    const okIo = createIo();

    const okCode = await runCli(['login', '--url', 'http://127.0.0.1:8787', '--key', secretKey], {
      configPath,
      env: {},
      ...okIo.io,
    });

    expect(okCode).toBe(0);
    expect(okIo.stdout.join('\n')).not.toContain(secretKey);

    const raw = JSON.parse(readFileSync(configPath, 'utf8')) as { apiUrl: string; apiKey: string };

    expect(raw).toEqual({ apiUrl: 'http://127.0.0.1:8787', apiKey: secretKey });

    const mode = statSync(configPath).mode & 0o777;

    expect(mode).toBe(0o600);
  });

  it('dispatches search --dismissed and inspect --json over /api/rpc without Authorization when anonymous', async () => {
    const configPath = makeTempConfigPath();

    const { calls, fetchImpl } = createFakeFetch((call) => {
      if (call.url.endsWith('/api/rpc/cases/list')) {
        return Response.json({
          json: {
            items: [
              {
                id: 'case_1',
                slug: 'paid-rss-reader',
                title: 'Paid RSS Reader',
                oneLiner: 'Minimal RSS reader with team billing.',
                category: 'devtools',
                lifecycleState: 'DISMISSED',
                qualityTier: 'STRESS_TESTED',
                scoreComposite: 32,
                heatScore: 10,
                exhibitCount: 1,
                challengeCount: 1,
              },
            ],
            nextCursor: null,
          },
        });
      }

      return Response.json({
        json: {
          id: 'case_1',
          slug: 'paid-rss-reader',
          title: 'Paid RSS Reader',
          lifecycleState: 'DISMISSED',
          exhibits: [],
          challenges: [],
          evaluations: [],
          precedents: [],
        },
      });
    });

    const searchIo = createIo();

    const searchCode = await runCli(
      ['search', 'rss', '--dismissed', '--category', 'devtools', '--json'],
      { configPath, env: {}, fetchImpl, ...searchIo.io },
    );

    expect(searchCode).toBe(0);
    expect(calls[0]?.url).toBe('https://docket.judexlabs.com/api/rpc/cases/list');
    expect(calls[0]?.headers.get('authorization')).toBeNull();

    expect(calls[0]?.body).toEqual({
      json: {
        sort: 'kill_log',
        query: 'rss',
        category: 'devtools',
        limit: 20,
      },
    });

    const searchJson = JSON.parse(searchIo.stdout.join('\n')) as { items: Array<{ slug: string }> };

    expect(searchJson.items[0]?.slug).toBe('paid-rss-reader');

    const inspectIo = createIo();

    const inspectCode = await runCli(['inspect', 'paid-rss-reader', '--json'], {
      configPath,
      env: {},
      fetchImpl,
      ...inspectIo.io,
    });

    expect(inspectCode).toBe(0);
    expect(calls[1]?.url).toBe('https://docket.judexlabs.com/api/rpc/cases/getBySlug');
    expect(calls[1]?.body).toEqual({ json: { slug: 'paid-rss-reader' } });

    const inspectJson = JSON.parse(inspectIo.stdout.join('\n')) as { slug: string };

    expect(inspectJson.slug).toBe('paid-rss-reader');
  });

  it('dispatches exhibit add, file, challenge, and precedent add with Bearer auth and slug resolution', async () => {
    const configPath = makeTempConfigPath();

    const { calls, fetchImpl } = createFakeFetch((call) => {
      if (call.url.endsWith('/api/rpc/cases/getBySlug')) {
        return Response.json({ json: { id: 'case_99', slug: 'invoice-matcher' } });
      }

      if (call.url.endsWith('/api/rpc/cases/create')) {
        return Response.json({
          json: { id: 'case_99', slug: 'invoice-matcher', lifecycleState: 'FILED' },
        });
      }

      if (call.url.endsWith('/api/rpc/exhibits/add')) {
        return Response.json({ json: { id: 'exh_42', verificationStatus: 'PENDING' } });
      }

      if (call.url.endsWith('/api/rpc/challenges/add')) {
        return Response.json({ json: { id: 'chl_7', status: 'OPEN' } });
      }

      return Response.json({ json: { id: 'prc_3', outcome: 'IN_PROGRESS' } });
    });

    const env = {
      DOCKET_API_URL: 'https://docket.example.org',
      DOCKET_API_KEY: 'dk_live_test_token',
    };

    const exhibitIo = createIo();

    const exhibitCode = await runCli(
      [
        'exhibit',
        'add',
        'invoice-matcher',
        '--type',
        'USER_COMPLAINT',
        '--url',
        'https://example.com/forum/post',
        '--excerpt',
        'We spend five hours weekly checking PDFs.',
        '--json',
      ],
      { configPath, env, fetchImpl, ...exhibitIo.io },
    );

    expect(exhibitCode).toBe(0);
    expect(calls[0]?.url).toBe('https://docket.example.org/api/rpc/cases/getBySlug');
    expect(calls[1]?.url).toBe('https://docket.example.org/api/rpc/exhibits/add');
    expect(calls[1]?.headers.get('authorization')).toBe('Bearer dk_live_test_token');

    expect(calls[1]?.body).toEqual({
      json: {
        caseId: 'case_99',
        signalType: 'USER_COMPLAINT',
        sourceUrl: 'https://example.com/forum/post',
        excerptText: 'We spend five hours weekly checking PDFs.',
      },
    });

    const fileIo = createIo();

    const fileCode = await runCli(
      [
        'file',
        '--title',
        'Invoice Matcher Case',
        '--one-liner',
        'Automatically detect billing discrepancies across freight PDFs.',
        '--persona',
        'Small freight brokers',
        '--category',
        'logistics',
        '--body',
        '-',
        '--json',
      ],
      { configPath, env, fetchImpl, ...fileIo.io },
    );

    expect(fileCode).toBe(0);
    expect(calls[2]?.url).toBe('https://docket.example.org/api/rpc/cases/create');

    const challengeIo = createIo();

    const challengeCode = await runCli(
      [
        'challenge',
        'invoice-matcher',
        '--basis',
        'EVIDENCE',
        '--risk-code',
        'OCR_NOISE',
        '--severity',
        'HIGH',
        '--rationale',
        'Carrier invoices arrive as skewed scans that degrade extraction accuracy.',
        '--exhibit',
        'exh_42',
        '--json',
      ],
      { configPath, env, fetchImpl, ...challengeIo.io },
    );

    expect(challengeCode).toBe(0);
    expect(calls[4]?.url).toBe('https://docket.example.org/api/rpc/challenges/add');

    expect(calls[4]?.body).toEqual({
      json: {
        caseId: 'case_99',
        basis: 'EVIDENCE',
        riskCode: 'OCR_NOISE',
        severity: 'HIGH',
        rationale: 'Carrier invoices arrive as skewed scans that degrade extraction accuracy.',
        linkedExhibitIds: ['exh_42'],
      },
    });

    const precIo = createIo();

    const precCode = await runCli(
      [
        'precedent',
        'add',
        'invoice-matcher',
        '--name',
        'LedgerDiff',
        '--outcome',
        'IN_PROGRESS',
        '--summary',
        'Early open prototype validating carrier invoice matching accuracy.',
        '--repo-url',
        'https://github.com/example/ledger-diff',
        '--json',
      ],
      { configPath, env, fetchImpl, ...precIo.io },
    );

    expect(precCode).toBe(0);
    expect(calls[6]?.url).toBe('https://docket.example.org/api/rpc/precedents/add');
  });

  it('treats blank DOCKET_API_URL as unset, rejects symlink writes, and redacts config.json keys in errors', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'docket-cli-hardening-'));

    tempDirs.push(dir);

    const configPath = join(dir, 'nested', 'config.json');

    const storedSecret = 'dk_stored_secret_must_redact';

    writeCliConfig({ apiUrl: 'https://docket.example.org', apiKey: storedSecret }, configPath);

    expect(statSync(join(dir, 'nested')).mode & 0o777).toBe(0o700);

    expect(statSync(configPath).mode & 0o777).toBe(0o600);

    const resolvedBlank = resolveRuntimeConfig({
      configPath: join(dir, 'nonexistent.json'),
      env: { DOCKET_API_URL: '   ' },
    });

    expect(resolvedBlank.apiUrl).toBe('https://docket.judexlabs.com');

    const symlinkTarget = join(dir, 'victim.json');

    writeFileSync(symlinkTarget, '{}', 'utf8');

    const symlinkPath = join(dir, 'symlink-config.json');

    symlinkSync(symlinkTarget, symlinkPath);

    expect(() =>
      writeCliConfig({ apiUrl: 'https://docket.example.org', apiKey: 'dk_test_sym' }, symlinkPath),
    ).toThrow(/symlink|symbolic link/i);

    const errorIo = createIo();

    const { fetchImpl } = createFakeFetch(() =>
      Response.json({ message: `Auth rejected for token ${storedSecret}` }, { status: 401 }),
    );

    const code = await runCli(['search', '--json'], {
      configPath,
      env: {},
      fetchImpl,
      ...errorIo.io,
    });

    expect(code).toBe(1);

    const stderrText = errorIo.stderr.join('\n');

    expect(stderrText).not.toContain(storedSecret);

    expect(stderrText).toContain('[REDACTED]');
  });
});
