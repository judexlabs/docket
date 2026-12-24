import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli } from './commands.ts';

interface RecordedCall {
  url: string;
  headers: Headers;
  body: unknown;
}

const tempDirs: string[] = [];

function makeTempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));

  tempDirs.push(dir);

  return dir;
}

function createIo(stdinText = 'Reply with UTF-8 café note.') {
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
      readStdin: async () => stdinText,
    },
  };
}

function createFakeFetch(responder: (call: RecordedCall) => Response) {
  const calls: RecordedCall[] = [];

  const fetchImpl: typeof globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    const call = {
      url,
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    };

    calls.push(call);

    return responder(call);
  };

  return { calls, fetchImpl };
}

function buildSampleExport() {
  return {
    schemaVersion: '1.1.0',
    license: 'CC-BY-SA-4.0',
    attributionNote: 'Original case structure is licensed under CC BY-SA 4.0.',
    id: 'case_99',
    slug: 'invoice-matcher',
    title: 'Invoice Matcher — café 検証',
    oneLiner: 'Automatically detect billing discrepancies across freight PDFs.',
    targetPersona: 'Small freight brokers',
    category: 'logistics',
    lifecycleState: 'CHALLENGED',
    qualityTier: 'STRESS_TESTED',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-02T00:00:00.000Z',
    editedAt: null,
    dismissReason: null,
    voteScore: 12,
    scores: {
      evidenceStrength: 74,
      marketSignal: 68,
      executionMoat: 41,
      survivalRisk: 62,
      composite: 64,
      heatScore: 28.5,
    },
    exhibits: [
      {
        id: 'exh_42',
        signalType: 'USER_COMPLAINT',
        sourceUrl: 'https://example.com/forum/post',
        excerptText: 'Five hours weekly checking café PDFs.',
        snapshotSha256: 'a'.repeat(64),
        httpStatus: 200,
        verificationStatus: 'VERIFIED',
        excerptMatchStatus: 'EXACT',
        capturedAt: '2026-10-01T01:00:00.000Z',
        verifiedAt: '2026-10-01T01:05:00.000Z',
      },
    ],
    challenges: [
      {
        id: 'chl_7',
        basis: 'EVIDENCE',
        riskCode: 'OCR_NOISE',
        severity: 'HIGH',
        rationale: 'Skewed scans degrade extraction accuracy.',
        linkedExhibitIds: ['exh_42'],
        status: 'OPEN',
        createdAt: '2026-10-01T02:00:00.000Z',
      },
    ],
    evaluations: [
      {
        id: 'evl_1',
        panelRole: 'DISTRIBUTION_RED_TEAM',
        verdict: 'CHALLENGED',
        summary: 'Brokerage acquisition relies on slow ERP integrations.',
        scores: {
          evidenceStrength: 74,
          marketSignal: 68,
          executionMoat: 41,
          survivalRisk: 62,
          composite: 64,
        },
        killCriteria: [
          {
            code: 'CAC_PAYBACK',
            severity: 'CRITICAL',
            statement: 'CAC exceeds 12 months of broker revenue.',
            status: 'OPEN',
          },
        ],
        evidenceLedger: [
          {
            tier: 'INFERENCE',
            claim: 'ERP switching slows adoption.',
            linkedExhibitIds: ['exh_42'],
          },
        ],
        createdAt: '2026-10-01T03:00:00.000Z',
      },
    ],
    precedents: [
      {
        id: 'prc_3',
        name: 'LedgerDiff',
        repoUrl: 'https://github.com/example/ledger-diff',
        outcome: 'IN_PROGRESS',
        summary: 'Early open prototype validating invoice matching accuracy.',
        verificationStatus: 'VERIFIED',
        createdAt: '2026-10-01T04:00:00.000Z',
      },
    ],
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();

    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('docket CLI workflow parity and rich inspect', () => {
  it('dispatches similar, evaluate (--role and --panel), comment, dismiss --reason, and resolve', async () => {
    const configPath = join(makeTempDir('docket-cli-wf-'), 'config.json');

    const env = { DOCKET_API_URL: 'https://docket.example.org', DOCKET_API_KEY: 'dk_phase2_token' };

    const { calls, fetchImpl } = createFakeFetch((call) => {
      if (call.url.endsWith('/api/rpc/cases/findSimilar')) {
        return Response.json({
          json: [
            {
              id: 'case_1',
              slug: 'paid-rss',
              title: 'Paid RSS',
              oneLiner: 'Paid RSS tool.',
              lifecycleState: 'DISMISSED',
              qualityTier: 'STRESS_TESTED',
              scoreComposite: 28,
              dismissReason: 'Free incumbents dominate.',
            },
          ],
        });
      }

      if (call.url.endsWith('/api/rpc/cases/getBySlug')) {
        return Response.json({ json: { id: 'case_99', slug: 'invoice-matcher' } });
      }

      if (call.url.endsWith('/api/rpc/evaluations/trigger')) {
        return Response.json({
          json: {
            id: 'evl_1',
            panelRole: 'DISTRIBUTION_RED_TEAM',
            verdict: 'CHALLENGED',
            modelId: 'heuristic-v1',
            summary: 'Channel risk remains high.',
          },
        });
      }

      if (call.url.endsWith('/api/rpc/evaluations/triggerPanel')) {
        return Response.json({
          json: {
            id: 'pnl_1',
            caseId: 'case_99',
            status: 'QUEUED',
            seatsCompleted: 0,
            seatsTotal: 4,
            consensusVerdict: null,
          },
        });
      }

      if (call.url.endsWith('/api/rpc/comments/add')) {
        return Response.json({
          json: { id: 'cmt_2', caseId: 'case_99', parentId: 'cmt_1', createdAt: 1700000000000 },
        });
      }

      if (call.url.endsWith('/api/rpc/cases/dismiss')) {
        return Response.json({
          json: {
            id: 'case_99',
            slug: 'invoice-matcher',
            lifecycleState: 'DISMISSED',
            dismissReason: 'Channel CAC exceeds ACV.',
          },
        });
      }

      return Response.json({ json: { id: 'chl_42', caseId: 'case_99', status: 'ADDRESSED' } });
    });

    const simIo = createIo();

    expect(
      await runCli(['similar', 'paid rss', '--one-liner', 'Team RSS billing', '--limit', '3'], {
        configPath,
        env: {},
        fetchImpl,
        ...simIo.io,
      }),
    ).toBe(0);

    expect(calls[0]?.headers.get('authorization')).toBeNull();

    expect(calls[0]?.body).toEqual({
      json: { title: 'paid rss', oneLiner: 'Team RSS billing', limit: 3 },
    });

    expect(simIo.stdout.join('\n')).toContain('Free incumbents dominate.');

    expect(
      await runCli(['similar', 'rss', '--limit', '6'], {
        configPath,
        env: {},
        fetchImpl,
        ...createIo().io,
      }),
    ).toBe(1);

    const evalIo = createIo();

    expect(
      await runCli(['evaluate', 'invoice-matcher', '--role', 'DISTRIBUTION_RED_TEAM'], {
        configPath,
        env,
        fetchImpl,
        ...evalIo.io,
      }),
    ).toBe(0);

    expect(calls[2]?.url).toBe('https://docket.example.org/api/rpc/evaluations/trigger');

    expect(calls[2]?.body).toEqual({
      json: { caseId: 'case_99', panelRole: 'DISTRIBUTION_RED_TEAM' },
    });

    expect(evalIo.stdout.join('\n')).toContain('CHALLENGED');

    const panelIo = createIo();

    expect(
      await runCli(['evaluate', 'invoice-matcher', '--panel', '--json'], {
        configPath,
        env,
        fetchImpl,
        ...panelIo.io,
      }),
    ).toBe(0);

    expect(calls[4]?.url).toBe('https://docket.example.org/api/rpc/evaluations/triggerPanel');

    expect(calls[4]?.body).toEqual({ json: { caseId: 'case_99' } });

    expect(
      await runCli(['evaluate', 'invoice-matcher', '--panel', '--role', 'INTAKE_TRIAGE'], {
        configPath,
        env,
        fetchImpl,
        ...createIo().io,
      }),
    ).toBe(1);

    const cmtIo = createIo();

    expect(
      await runCli(['comment', 'invoice-matcher', '--body', '-', '--parent', 'cmt_1'], {
        configPath,
        env,
        fetchImpl,
        ...cmtIo.io,
      }),
    ).toBe(0);

    expect(calls[6]?.url).toBe('https://docket.example.org/api/rpc/comments/add');

    expect(calls[6]?.body).toEqual({
      json: {
        caseId: 'case_99',
        parentId: 'cmt_1',
        bodyJson: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Reply with UTF-8 café note.' }] },
          ],
        },
      },
    });

    const dismissIo = createIo();

    expect(
      await runCli(['dismiss', 'invoice-matcher', '--reason', 'Channel CAC exceeds ACV.'], {
        configPath,
        env,
        fetchImpl,
        ...dismissIo.io,
      }),
    ).toBe(0);

    expect(calls[8]?.body).toEqual({
      json: { caseId: 'case_99', reason: 'Channel CAC exceeds ACV.' },
    });

    expect(dismissIo.stdout.join('\n')).toContain('DISMISSED');

    expect(
      await runCli(['dismiss', 'invoice-matcher', '--reason', 'x'.repeat(501)], {
        configPath,
        env,
        fetchImpl,
        ...createIo().io,
      }),
    ).toBe(1);

    const resIo = createIo();

    expect(await runCli(['resolve', 'chl_42'], { configPath, env, fetchImpl, ...resIo.io })).toBe(
      0,
    );

    expect(calls[9]?.url).toBe('https://docket.example.org/api/rpc/challenges/resolve');

    expect(calls[9]?.body).toEqual({ json: { challengeId: 'chl_42' } });

    expect(resIo.stdout.join('\n')).toContain('ADDRESSED');
  });

  it('exports json and md, writes UTF-8 safely with --out, refuses symlinks, and redacts API keys on failure', async () => {
    const dir = makeTempDir('docket-cli-export-');

    const configPath = join(dir, 'config.json');

    const apiKey = 'dk_export_secret_must_redact';

    const env = { DOCKET_API_URL: 'https://docket.example.org', DOCKET_API_KEY: apiKey };

    const { fetchImpl } = createFakeFetch(() => Response.json({ json: buildSampleExport() }));

    const jsonIo = createIo();

    expect(
      await runCli(['export', 'invoice-matcher', '--format', 'json'], {
        configPath,
        env,
        fetchImpl,
        ...jsonIo.io,
      }),
    ).toBe(0);

    expect((JSON.parse(jsonIo.stdout.join('\n')) as { schemaVersion: string }).schemaVersion).toBe(
      '1.1.0',
    );

    const mdIo = createIo();

    expect(
      await runCli(['export', 'invoice-matcher', '--format', 'md'], {
        configPath,
        env,
        fetchImpl,
        ...mdIo.io,
      }),
    ).toBe(0);

    const mdText = mdIo.stdout.join('\n');

    expect(mdText).toContain('# Invoice Matcher — café 検証');
    expect(mdText).toContain('EXACT');
    expect(mdText).toContain('CAC_PAYBACK');
    expect(mdText).toContain('CC-BY-SA-4.0');

    const outPath = join(dir, 'out', 'dossier.md');

    expect(
      await runCli(['export', 'invoice-matcher', '--format', 'md', '--out', outPath], {
        configPath,
        env,
        fetchImpl,
        ...createIo().io,
      }),
    ).toBe(0);

    expect(readFileSync(outPath, 'utf8')).toContain('# Invoice Matcher — café 検証');

    const symTarget = join(dir, 'keep.md');

    writeFileSync(symTarget, 'ORIGINAL', 'utf8');

    const symPath = join(dir, 'link.md');

    symlinkSync(symTarget, symPath);

    expect(
      await runCli(['export', 'invoice-matcher', '--format', 'md', '--out', symPath], {
        configPath,
        env,
        fetchImpl,
        ...createIo().io,
      }),
    ).toBe(1);

    expect(readFileSync(symTarget, 'utf8')).toBe('ORIGINAL');

    const failPath = join(dir, 'should-not-exist.md');

    const errIo = createIo();

    const { fetchImpl: failFetch } = createFakeFetch(() =>
      Response.json({ message: `Unauthorized ${apiKey}` }, { status: 401 }),
    );

    expect(
      await runCli(['export', 'invoice-matcher', '--format', 'md', '--out', failPath], {
        configPath,
        env,
        fetchImpl: failFetch,
        ...errIo.io,
      }),
    ).toBe(1);

    expect(existsSync(failPath)).toBe(false);
    expect(errIo.stderr.join('\n')).not.toContain(apiKey);
    expect(errIo.stderr.join('\n')).toContain('[REDACTED]');

    expect(
      await runCli(['export', 'invoice-matcher', '--format', 'xml'], {
        configPath,
        env,
        fetchImpl,
        ...createIo().io,
      }),
    ).toBe(1);
  });
});
