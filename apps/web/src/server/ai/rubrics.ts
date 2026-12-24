import type { PanelRole } from '@judexlabs/docket-protocol';

export type AiTier = 'fast' | 'panel';

export type ByokProvider = 'openai' | 'anthropic' | 'google' | 'openrouter';

export interface ByokOptions {
  apiKey?: string | null;
  provider?: string | null;
  model?: string | null;
}

const SCORING_ANCHORS = [
  'Scoring anchors (apply strictly; never inflate scores without verified exhibits):',
  '- 0-39: Unsupported claim, fatal structural flaw, or verified evidence contradicts viability.',
  '- 40-69: Plausible directional signal, but key assumptions remain unverified or threatened by open risks.',
  '- 70-100: Multiple independent verified exhibits back the claim and major seat-specific risks are mitigated.',
].join('\n');

const PANEL_ROLE_RUBRICS: Record<PanelRole, string> = {
  INTAKE_TRIAGE: [
    'Seat: INTAKE_TRIAGE — Falsifiability & Problem Frequency Gate.',
    'Adversarial checklist:',
    '1. Is the core claim falsifiable with an observable metric and a concrete kill threshold?',
    '2. Do verified independent exhibits confirm recurring (weekly or daily) workflow pain rather than one-off complaints?',
    '3. Is the target persona narrow enough to reach and test within two weeks?',
    '4. Flag any vague buzzwords, circular justifications, or missing baseline measurements.',
    'Assign FATAL_KILL only when the core premise is already disproven by verified evidence; assign NEEDS_EVIDENCE when zero verified exhibits exist.',
    SCORING_ANCHORS,
  ].join('\n'),
  DISTRIBUTION_RED_TEAM: [
    'Seat: DISTRIBUTION_RED_TEAM — Organic Acquisition Wedge & Channel Gatekeeper Risk.',
    'Adversarial checklist:',
    '1. Identify the exact organic wedge where the target persona already searches for, complains about, or shares solutions to this problem.',
    '2. Audit channel gatekeeper risk: platform API/TOS shutdowns, app-store policy locks, SEO/algorithm volatility, or single-vendor dependency.',
    '3. Check whether customer acquisition cost would exceed plausible early revenue without paid ads.',
    '4. Require a falsifiable 20-outreach or organic-channel test before recommending build expansion.',
    SCORING_ANCHORS,
  ].join('\n'),
  MONETIZATION_RED_TEAM: [
    'Seat: MONETIZATION_RED_TEAM — Paying Buyer, Budget Authority & Free Substitutes.',
    'Adversarial checklist:',
    '1. Separate the daily user from the paying buyer and verify who actually controls budget authority.',
    '2. Enumerate concrete free substitutes, DIY scripts, spreadsheets, or bundled suite features users can adopt at zero extra cost.',
    '3. Test willingness to pay: do exhibits prove spend or lost revenue rather than polite verbal interest?',
    '4. Highlight margin traps such as high manual ops, inference cost spikes, or unpredictable usage economics.',
    SCORING_ANCHORS,
  ].join('\n'),
  MOAT_RED_TEAM: [
    'Seat: MOAT_RED_TEAM — Incumbent Absorption Timeline & Switching Cost.',
    'Adversarial checklist:',
    '1. Estimate how quickly an incumbent or commodity wrapper can clone or absorb the core feature (1 quarter vs. multi-year).',
    '2. Evaluate real switching cost: proprietary workflow state, verified data loops, compliance lock-in, or multi-party coordination.',
    '3. Challenge thin UI/prompt wrappers whose accuracy or workflow gap disappears after one upstream model or platform release.',
    '4. Cite verified competitor pricing or field exhibits whenever scoring executionMoat above 60.',
    SCORING_ANCHORS,
  ].join('\n'),
};

export function resolveAiTier(mode: 'evaluate' | 'draft' | 'copilot', panelRole: PanelRole) {
  if (mode !== 'evaluate' || panelRole === 'INTAKE_TRIAGE') {
    return 'fast' satisfies AiTier;
  }

  return 'panel' satisfies AiTier;
}

export function buildPanelRoleInstructions(panelRole: PanelRole) {
  return PANEL_ROLE_RUBRICS[panelRole];
}
