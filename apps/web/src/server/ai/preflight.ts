import type { PanelRole } from '@judexlabs/docket-protocol';
import type { DocketDb } from '../../db/index.ts';
import { getDailyBudgetUsed, tryConsumeDailyBudget } from '../budgets.ts';
import { type DocketEnv, isFlagEnabled, parsePositiveInt } from '../env.ts';
import { consumeRateLimit } from '../rate-limit.ts';
import {
  type ResolvedAiModel,
  createAiLanguageModel,
  normalizeByokKey,
  resolveAiProviderConfig,
} from './provider.ts';
import { type AiTier, type ByokOptions, resolveAiTier } from './rubrics.ts';

export const DEFAULT_AI_LIMITS = {
  maxDailyEvals: 50,
  maxDailyCopilot: 100,
  userDailyEvals: 2,
  userDailyCopilot: 5,
  evaluateMaxOutputTokens: 1500,
  draftCopilotMaxOutputTokens: 800,
} as const;

export type PreflightDegradedReason =
  | 'DISABLED'
  | 'NO_API_KEY'
  | 'INVALID_BYOK'
  | 'DAILY_BUDGET_EXHAUSTED'
  | 'USER_DAILY_LIMIT';

export type AiExecutionPlan =
  | {
      kind: 'fallback';
      degradedReason: PreflightDegradedReason;
      tier: AiTier;
      secretsToRedact: Array<string | null | undefined>;
    }
  | {
      kind: 'model';
      resolvedModel: ResolvedAiModel;
      tier: AiTier;
      secretsToRedact: Array<string | null | undefined>;
    };

export async function prepareAiExecution(input: {
  mode: 'evaluate' | 'draft' | 'copilot';
  panelRole: PanelRole;
  env: DocketEnv;
  db: DocketDb;
  userId?: string;
  byokApiKey?: string | null;
  byokProvider?: string | null;
  byokModel?: string | null;
  modelFactory?: (
    env: DocketEnv,
    byok?: ByokOptions | string | null,
    tier?: AiTier,
  ) => ResolvedAiModel | null;
}) {
  const tier = resolveAiTier(input.mode, input.panelRole);

  const normalizedByok = normalizeByokKey(input.byokApiKey);

  const secretsToRedact = [
    normalizedByok,
    input.env.AI_API_KEY,
    input.env.AI_FAST_API_KEY,
    input.env.AI_PANEL_API_KEY,
  ];

  if (!isFlagEnabled(input.env.ENABLE_AI_EVALUATIONS, true)) {
    return {
      kind: 'fallback',
      degradedReason: 'DISABLED',
      tier,
      secretsToRedact,
    } satisfies AiExecutionPlan;
  }

  const byokOptions: ByokOptions = {
    apiKey: normalizedByok,
    provider: input.byokProvider,
    model: input.byokModel,
  };

  const providerConfig = resolveAiProviderConfig(input.env, byokOptions, tier);

  if (!providerConfig.enabled) {
    if (providerConfig.reason === 'DISABLED') {
      return {
        kind: 'fallback',
        degradedReason: 'DISABLED',
        tier,
        secretsToRedact,
      } satisfies AiExecutionPlan;
    }

    if (normalizedByok && providerConfig.reason === 'INVALID_CONFIG') {
      return {
        kind: 'fallback',
        degradedReason: 'INVALID_BYOK',
        tier,
        secretsToRedact,
      } satisfies AiExecutionPlan;
    }

    return {
      kind: 'fallback',
      degradedReason: 'NO_API_KEY',
      tier,
      secretsToRedact,
    } satisfies AiExecutionPlan;
  }

  if (providerConfig.apiKeySource === 'platform') {
    const isEvalMode = input.mode === 'evaluate';

    const budgetResource = isEvalMode ? 'ai_eval' : 'ai_copilot';

    const maxDaily = isEvalMode
      ? parsePositiveInt(input.env.MAX_DAILY_AI_EVALS, DEFAULT_AI_LIMITS.maxDailyEvals)
      : parsePositiveInt(input.env.MAX_DAILY_AI_COPILOT, DEFAULT_AI_LIMITS.maxDailyCopilot);

    const usedToday = await getDailyBudgetUsed(input.db, budgetResource);

    if (usedToday >= maxDaily) {
      return {
        kind: 'fallback',
        degradedReason: 'DAILY_BUDGET_EXHAUSTED',
        tier,
        secretsToRedact,
      } satisfies AiExecutionPlan;
    }

    if (input.userId) {
      const rateLimit = await consumeRateLimit(input.db, {
        userId: input.userId,
        action: isEvalMode ? 'eval:trigger' : 'ai:copilot',
        limit: isEvalMode ? DEFAULT_AI_LIMITS.userDailyEvals : DEFAULT_AI_LIMITS.userDailyCopilot,
        windowSeconds: 86_400,
      });

      if (!rateLimit.allowed) {
        return {
          kind: 'fallback',
          degradedReason: 'USER_DAILY_LIMIT',
          tier,
          secretsToRedact,
        } satisfies AiExecutionPlan;
      }
    }

    const budget = await tryConsumeDailyBudget(input.db, budgetResource, maxDaily);

    if (!budget.allowed) {
      return {
        kind: 'fallback',
        degradedReason: 'DAILY_BUDGET_EXHAUSTED',
        tier,
        secretsToRedact,
      } satisfies AiExecutionPlan;
    }
  }

  const factory = input.modelFactory ?? createAiLanguageModel;

  const resolvedModel = factory(input.env, byokOptions, tier);

  if (!resolvedModel) {
    return {
      kind: 'fallback',
      degradedReason: 'NO_API_KEY',
      tier,
      secretsToRedact,
    } satisfies AiExecutionPlan;
  }

  return {
    kind: 'model',
    resolvedModel,
    tier,
    secretsToRedact,
  } satisfies AiExecutionPlan;
}
