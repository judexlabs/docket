import {
  type EvaluationOutput,
  type EvaluationVerdict,
  EvaluationVerdictSchema,
  EvidenceLedgerEntrySchema,
  KillCriterionSchema,
  type PanelRole,
  PanelRoleSchema,
  type ScoreDimensions,
  ScoreDimensionsSchema,
  type SignalType,
  SignalTypeSchema,
  type VerificationStatus,
  VerificationStatusSchema,
  stripInvisibleAndComments,
} from '@judexlabs/docket-protocol';
import { z } from 'zod';

const VerdictBannerBlockSchema = z.object({
  type: z.literal('VerdictBanner'),
  verdict: EvaluationVerdictSchema,
  role: PanelRoleSchema.default('INTAKE_TRIAGE'),
  composite: z.number().finite().min(0).max(100).default(0),
  summary: z.string().min(1).max(2000),
  modelId: z.string().min(1).max(160).nullable().optional(),
  degradedReason: z.string().min(1).max(80).nullable().optional(),
});

const ScoreBreakdownBlockSchema = z.object({
  type: z.literal('ScoreBreakdown'),
  scores: ScoreDimensionsSchema,
});

const KillCriteriaListBlockSchema = z.object({
  type: z.literal('KillCriteriaList'),
  items: z.array(KillCriterionSchema),
});

const EvidenceLedgerTableBlockSchema = z.object({
  type: z.literal('EvidenceLedgerTable'),
  entries: z.array(EvidenceLedgerEntrySchema),
});

const ExhibitReferenceCardBlockSchema = z.object({
  type: z.literal('ExhibitReferenceCard'),
  id: z.string().min(1).max(120),
  signalType: SignalTypeSchema,
  sourceUrl: z.string().max(2048),
  excerptText: z.string().min(1).max(4000),
  verificationStatus: VerificationStatusSchema,
});

const DraftReadinessSchema = z.enum(['READY', 'NEEDS_EVIDENCE', 'UNCLEAR_SCOPE']);

const DraftReadinessCardBlockSchema = z.object({
  type: z.literal('DraftReadinessCard'),
  readiness: DraftReadinessSchema,
  summary: z.string().min(1).max(2000),
  missingSignals: z.array(z.string().min(1).max(400)).max(8),
  weakAssumptions: z.array(z.string().min(1).max(400)).max(8),
  suggestedSearchQueries: z.array(z.string().min(1).max(240)).max(6),
  modelId: z.string().min(1).max(160).nullable().optional(),
  degradedReason: z.string().min(1).max(80).nullable().optional(),
});

const NextExperimentCardBlockSchema = z.object({
  type: z.literal('NextExperimentCard'),
  title: z.string().min(1).max(160),
  hypothesis: z.string().min(1).max(600),
  successMetric: z.string().min(1).max(400),
  falsificationThreshold: z.string().min(1).max(400),
});

const DocketOpenUIBlockSchema = z.discriminatedUnion('type', [
  VerdictBannerBlockSchema,
  ScoreBreakdownBlockSchema,
  KillCriteriaListBlockSchema,
  EvidenceLedgerTableBlockSchema,
  ExhibitReferenceCardBlockSchema,
  DraftReadinessCardBlockSchema,
  NextExperimentCardBlockSchema,
]);

export type DocketOpenUIBlock = z.infer<typeof DocketOpenUIBlockSchema>;

export const DocketOpenUISpecSchema = z.object({
  version: z.literal('1.0.0'),
  blocks: z.array(DocketOpenUIBlockSchema).min(1),
  openuiLang: z.string().min(1),
});

export type DocketOpenUISpec = z.infer<typeof DocketOpenUISpecSchema>;

const StoredBlocksOnlySchema = z.object({
  version: z.literal('1.0.0'),
  blocks: z.array(DocketOpenUIBlockSchema).min(1),
  openuiLang: z.string().optional(),
});

function cleanText(value: string, maxLength: number) {
  return stripInvisibleAndComments(value).replace(/\r\n/g, '\n').trim().slice(0, maxLength);
}

function lit(value: unknown) {
  return JSON.stringify(value);
}

function blockToStatement(name: string, block: DocketOpenUIBlock) {
  switch (block.type) {
    case 'VerdictBanner':
      return `${name} = VerdictBanner(${lit(block.verdict)}, ${lit(block.role)}, ${block.composite}, ${lit(block.summary)}, ${lit(block.modelId ?? null)}, ${lit(block.degradedReason ?? null)})`;
    case 'ScoreBreakdown':
      return `${name} = ScoreBreakdown(${block.scores.evidenceStrength}, ${block.scores.marketSignal}, ${block.scores.executionMoat}, ${block.scores.survivalRisk}, ${block.scores.composite})`;
    case 'KillCriteriaList':
      return `${name} = KillCriteriaList(${lit(block.items)})`;
    case 'EvidenceLedgerTable':
      return `${name} = EvidenceLedgerTable(${lit(block.entries)})`;
    case 'ExhibitReferenceCard':
      return `${name} = ExhibitReferenceCard(${lit(block.id)}, ${lit(block.signalType)}, ${lit(block.sourceUrl)}, ${lit(block.excerptText)}, ${lit(block.verificationStatus)})`;
    case 'DraftReadinessCard':
      return `${name} = DraftReadinessCard(${lit(block.readiness)}, ${lit(block.summary)}, ${lit(block.missingSignals)}, ${lit(block.weakAssumptions)}, ${lit(block.suggestedSearchQueries)}, ${lit(block.modelId ?? null)}, ${lit(block.degradedReason ?? null)})`;
    case 'NextExperimentCard':
      return `${name} = NextExperimentCard(${lit(block.title)}, ${lit(block.hypothesis)}, ${lit(block.successMetric)}, ${lit(block.falsificationThreshold)})`;
  }
}

export function specToOpenUILang(blocks: ReadonlyArray<DocketOpenUIBlock>) {
  const names = blocks.map((_, index) => `b${index}`);

  const lines = [`root = EvaluationReport([${names.join(', ')}])`];

  for (let i = 0; i < blocks.length; i += 1) {
    const name = names[i];

    const block = blocks[i];

    if (name !== undefined && block !== undefined) {
      lines.push(blockToStatement(name, block));
    }
  }

  return lines.join('\n');
}

interface CompileEvaluationInput {
  panelRole: PanelRole;
  verdict: EvaluationVerdict;
  summary: string;
  scores: ScoreDimensions;
  killCriteria: EvaluationOutput['killCriteria'];
  evidenceLedger: EvaluationOutput['evidenceLedger'];
  exhibits?: ReadonlyArray<{
    id: string;
    signalType: SignalType;
    sourceUrl: string;
    excerptText: string;
    verificationStatus: VerificationStatus;
  }>;
  nextExperiment?: {
    title: string;
    hypothesis: string;
    successMetric: string;
    falsificationThreshold: string;
  };
  modelId?: string | null;
  degradedReason?: string | null;
}

export function compileEvaluationToOpenUI(input: CompileEvaluationInput) {
  const blocks: DocketOpenUIBlock[] = [
    {
      type: 'VerdictBanner',
      verdict: input.verdict,
      role: input.panelRole,
      composite: input.scores.composite,
      summary: cleanText(input.summary, 2000) || 'Evaluation completed.',
      modelId: input.modelId ? cleanText(input.modelId, 160) : null,
      degradedReason: input.degradedReason ? cleanText(input.degradedReason, 80) : null,
    },
    {
      type: 'ScoreBreakdown',
      scores: input.scores,
    },
    {
      type: 'KillCriteriaList',
      items: input.killCriteria.map((criterion) => ({
        code: cleanText(criterion.code, 80) || 'UNSPECIFIED',
        severity: criterion.severity,
        statement: cleanText(criterion.statement, 500) || 'Criterion requires verification.',
        status: criterion.status,
      })),
    },
    {
      type: 'EvidenceLedgerTable',
      entries: input.evidenceLedger.map((entry) => ({
        tier: entry.tier,
        claim: cleanText(entry.claim, 1000) || 'Claim omitted.',
        linkedExhibitIds: entry.linkedExhibitIds.slice(0, 20),
      })),
    },
  ];

  const referencedIds = new Set(input.evidenceLedger.flatMap((entry) => entry.linkedExhibitIds));

  const exhibitList = input.exhibits ?? [];

  const matchedExhibits =
    referencedIds.size > 0
      ? exhibitList.filter((exhibit) => referencedIds.has(exhibit.id))
      : exhibitList.slice(0, 3);

  for (const exhibit of matchedExhibits.slice(0, 6)) {
    blocks.push({
      type: 'ExhibitReferenceCard',
      id: cleanText(exhibit.id, 120) || 'exhibit',
      signalType: exhibit.signalType,
      sourceUrl: cleanText(exhibit.sourceUrl, 2048),
      excerptText: cleanText(exhibit.excerptText, 600) || 'Excerpt unavailable.',
      verificationStatus: exhibit.verificationStatus,
    });
  }

  if (input.nextExperiment) {
    blocks.push({
      type: 'NextExperimentCard',
      title: cleanText(input.nextExperiment.title, 160) || 'Run falsification test',
      hypothesis: cleanText(input.nextExperiment.hypothesis, 600) || 'Hypothesis pending.',
      successMetric: cleanText(input.nextExperiment.successMetric, 400) || 'Metric pending.',
      falsificationThreshold:
        cleanText(input.nextExperiment.falsificationThreshold, 400) || 'Threshold pending.',
    });
  }

  const openuiLang = specToOpenUILang(blocks);

  return DocketOpenUISpecSchema.parse({
    version: '1.0.0',
    blocks,
    openuiLang,
  });
}

export function parseStoredOpenUISpec(raw: string | DocketOpenUISpec | null | undefined) {
  if (!raw) {
    return null;
  }

  if (typeof raw === 'object') {
    const parsed = DocketOpenUISpecSchema.safeParse(raw);

    return parsed.success ? parsed.data : null;
  }

  const trimmed = raw.trim();

  if (!trimmed.startsWith('{')) {
    return null;
  }

  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(trimmed);
  } catch {
    return null;
  }

  const normalized = StoredBlocksOnlySchema.safeParse(parsedJson);

  if (!normalized.success) {
    return null;
  }

  const enrichedBlocks = normalized.data.blocks.map((block) => {
    if (block.type === 'VerdictBanner') {
      return {
        ...block,
        role: block.role ?? 'INTAKE_TRIAGE',
        composite: block.composite ?? 0,
      };
    }

    return block;
  });

  const openuiLang =
    normalized.data.openuiLang && normalized.data.openuiLang.trim().startsWith('root =')
      ? normalized.data.openuiLang
      : specToOpenUILang(enrichedBlocks);

  const result = DocketOpenUISpecSchema.safeParse({
    version: '1.0.0',
    blocks: enrichedBlocks,
    openuiLang,
  });

  return result.success ? result.data : null;
}
