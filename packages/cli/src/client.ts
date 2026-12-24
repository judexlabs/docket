import type {
  CaseInput,
  ChallengeInput,
  ExhibitInput,
  PanelRole,
  PrecedentInput,
} from '@judexlabs/docket-protocol';
import { validateApiBaseUrl } from './config.ts';
import type { CaseDossier, SimilarCaseItem } from './format.ts';

export class DocketHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);

    this.name = 'DocketHttpError';
    this.status = status;
  }
}

export interface DocketClientOptions {
  baseUrl: string;
  apiKey?: string;
  fetchImpl?: typeof globalThis.fetch;
}

function extractRpcErrorMessage(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== 'object') {
    return fallback;
  }

  const record = payload as Record<string, unknown>;

  if (typeof record.message === 'string' && record.message.trim().length > 0) {
    return record.message;
  }

  const wrapped = record.json;

  if (wrapped && typeof wrapped === 'object') {
    const inner = wrapped as Record<string, unknown>;

    if (typeof inner.message === 'string' && inner.message.trim().length > 0) {
      return inner.message;
    }
  }

  return fallback;
}

export function createDocketHttpClient(options: DocketClientOptions) {
  const baseUrl = validateApiBaseUrl(options.baseUrl);

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  async function callRpc<TOutput>(path: string, input: unknown) {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
    };

    if (options.apiKey) {
      headers.authorization = `Bearer ${options.apiKey}`;
    }

    const response = await fetchImpl(`${baseUrl}/api/rpc/${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ json: input }),
    });

    const text = await response.text();

    let parsed: unknown = null;

    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const message = extractRpcErrorMessage(
        parsed,
        `Request failed with HTTP ${response.status}.`,
      );

      throw new DocketHttpError(response.status, message);
    }

    if (parsed && typeof parsed === 'object' && 'json' in parsed) {
      return (parsed as { json: TOutput }).json;
    }

    return parsed as TOutput;
  }

  return {
    listCases: (input: {
      sort: 'hot' | 'top' | 'challenged' | 'kill_log' | 'precedents' | 'newest';
      query?: string;
      category?: string;
      cursor?: string;
      limit?: number;
    }) =>
      callRpc<{
        items: Array<{
          id: string;
          slug: string;
          title: string;
          oneLiner: string;
          category: string;
          lifecycleState: string;
          qualityTier: string;
          scoreComposite: number;
          heatScore: number;
          exhibitCount: number;
          challengeCount: number;
        }>;
        nextCursor: string | null;
      }>('cases/list', input),

    getCaseBySlug: (slug: string) => callRpc<CaseDossier>('cases/getBySlug', { slug }),

    findSimilar: (input: { title: string; oneLiner?: string; limit?: number }) =>
      callRpc<SimilarCaseItem[]>('cases/findSimilar', input),

    exportCase: (slug: string) => callRpc<unknown>('cases/export', { slug }),

    createCase: (input: CaseInput) =>
      callRpc<{ id: string; slug: string; lifecycleState: string; qualityTier: string }>(
        'cases/create',
        input,
      ),

    dismissCase: (input: { caseId: string; reason?: string }) =>
      callRpc<{
        id: string;
        slug?: string;
        lifecycleState: string;
        dismissReason?: string | null;
      }>('cases/dismiss', input),

    addExhibit: (input: ExhibitInput & { caseId: string }) =>
      callRpc<{ id: string; verificationStatus: string; snapshotSha256: string }>(
        'exhibits/add',
        input,
      ),

    addChallenge: (input: ChallengeInput & { caseId: string }) =>
      callRpc<{ id: string; status: string; severity: string }>('challenges/add', input),

    resolveChallenge: (input: { challengeId: string }) =>
      callRpc<{ id: string; caseId?: string; status: string }>('challenges/resolve', input),

    addComment: (input: { caseId: string; parentId?: string; bodyJson: Record<string, unknown> }) =>
      callRpc<{ id: string; caseId?: string; parentId?: string | null; createdAt?: number }>(
        'comments/add',
        input,
      ),

    triggerEvaluation: (input: { caseId: string; panelRole: PanelRole }) =>
      callRpc<{
        id: string;
        caseId?: string;
        panelRole: string;
        verdict: string;
        modelId?: string;
        summary?: string;
      }>('evaluations/trigger', input),

    triggerPanel: (input: { caseId: string }) =>
      callRpc<{
        id: string;
        caseId?: string;
        status: string;
        seatsCompleted?: number;
        seatsTotal?: number;
        consensusVerdict?: string | null;
      }>('evaluations/triggerPanel', input),

    addPrecedent: (input: PrecedentInput & { caseId: string }) =>
      callRpc<{ id: string; outcome: string }>('precedents/add', input),
  };
}
