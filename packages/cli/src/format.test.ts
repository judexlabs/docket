import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli } from './commands.ts';
import { formatCaseDossier } from './format.ts';

const tempDirs: string[] = [];

function createFakeFetch(responder: () => Response) {
  const fetchImpl: typeof globalThis.fetch = async () => responder();

  return fetchImpl;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();

    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('docket CLI rich inspect formatting', () => {
  it('prints composite/risk scores, exhibits with match status, open challenges, kill criteria, and precedents', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'docket-cli-inspect-'));

    tempDirs.push(dir);

    const stdout: string[] = [];

    const stderr: string[] = [];

    const fetchImpl = createFakeFetch(() =>
      Response.json({
        json: {
          id: 'case_99',
          slug: 'invoice-matcher',
          title: 'Invoice Matcher',
          oneLiner: 'Automatically detect billing discrepancies across freight PDFs.',
          targetPersona: 'Small freight brokers',
          category: 'logistics',
          authorHandle: 'alice',
          lifecycleState: 'CHALLENGED',
          qualityTier: 'STRESS_TESTED',
          scoreComposite: 64,
          scoreEvidence: 74,
          scoreMarket: 68,
          scoreMoat: 41,
          scoreRisk: 62,
          heatScore: 28.5,
          voteScore: 12,
          exhibits: [
            {
              id: 'exh_42',
              signalType: 'USER_COMPLAINT',
              sourceUrl: 'https://example.com/forum/post',
              excerptText: 'Five hours weekly checking PDFs.',
              verificationStatus: 'VERIFIED',
              excerptMatchStatus: 'EXACT',
              httpStatus: 200,
            },
          ],
          challenges: [
            {
              id: 'chl_7',
              basis: 'EVIDENCE',
              riskCode: 'OCR_NOISE',
              severity: 'HIGH',
              rationale: 'Skewed scans hurt extraction.',
              linkedExhibitIdsJson: '["exh_42"]',
              status: 'OPEN',
            },
          ],
          evaluations: [
            {
              id: 'evl_1',
              panelRole: 'DISTRIBUTION_RED_TEAM',
              verdict: 'CHALLENGED',
              summary: 'Brokerage acquisition relies on slow ERP integrations.',
              killCriteriaJson: JSON.stringify([
                {
                  code: 'CAC_PAYBACK',
                  severity: 'CRITICAL',
                  statement: 'CAC exceeds 12 months of revenue.',
                  status: 'OPEN',
                },
              ]),
            },
          ],
          precedents: [
            {
              id: 'prc_3',
              name: 'LedgerDiff',
              outcome: 'IN_PROGRESS',
              verificationStatus: 'VERIFIED',
              summary: 'Early open prototype validating invoice matching.',
            },
          ],
        },
      }),
    );

    const code = await runCli(['inspect', 'invoice-matcher'], {
      configPath: join(dir, 'config.json'),
      env: {},
      fetchImpl,
      writeOut: (line) => {
        stdout.push(line);
      },
      writeErr: (line) => {
        stderr.push(line);
      },
    });

    expect(code).toBe(0);
    expect(stderr).toEqual([]);

    const out = stdout.join('\n');

    expect(out).toContain('Invoice Matcher (invoice-matcher)');
    expect(out).toContain('Composite: 64');
    expect(out).toContain('Risk: 62');
    expect(out).toContain('VERIFIED / EXACT');
    expect(out).toContain('[OPEN]');
    expect(out).toContain('OCR_NOISE');
    expect(out).toContain('CAC_PAYBACK');
    expect(out).toContain('CAC exceeds 12 months of revenue.');
    expect(out).toContain('LedgerDiff');
  });

  it('strips ANSI escape sequences and control characters from untrusted dossier fields', () => {
    const output = formatCaseDossier({
      id: 'case_1',
      slug: 'ansi-test',
      title: `Case ${String.fromCharCode(0x1b)}[31mTitle${String.fromCharCode(0x1b)}[0m`,
      oneLiner: 'Clean one-liner text.',
    });

    expect(output).toContain('Case Title (ansi-test)');
    expect(output).not.toContain(String.fromCharCode(0x1b));
  });
});
