import type {
  CaseInput,
  ChallengeInput,
  ExhibitInput,
  PrecedentInput,
} from '@judexlabs/docket-protocol';
import { validateApiBaseUrl } from './config.ts';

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

    getCaseBySlug: (slug: string) =>
      callRpc<{
        id: string;
        slug: string;
        title: string;
        oneLiner?: string;
        targetPersona?: string;
        category?: string;
        lifecycleState?: string;
        qualityTier?: string;
        exhibits?: unknown[];
        challenges?: unknown[];
        evaluations?: unknown[];
        precedents?: unknown[];
      }>('cases/getBySlug', { slug }),

    createCase: (input: CaseInput) =>
      callRpc<{ id: string; slug: string; lifecycleState: string; qualityTier: string }>(
        'cases/create',
        input,
      ),

    addExhibit: (input: ExhibitInput & { caseId: string }) =>
      callRpc<{ id: string; verificationStatus: string; snapshotSha256: string }>(
        'exhibits/add',
        input,
      ),

    addChallenge: (input: ChallengeInput & { caseId: string }) =>
      callRpc<{ id: string; status: string; severity: string }>('challenges/add', input),

    addPrecedent: (input: PrecedentInput & { caseId: string }) =>
      callRpc<{ id: string; outcome: string }>('precedents/add', input),
  };
}
