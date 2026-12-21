import type { SignalType } from '@judexlabs/docket-protocol';

export const DOCKET_CATEGORIES = [
  'devtools',
  'ai-infra',
  'data',
  'security',
  'workflow',
  'general',
] as const;

export const SIGNAL_TYPES: readonly SignalType[] = [
  'USER_COMPLAINT',
  'COMPETITOR_PRICING',
  'SEARCH_TREND',
  'OPEN_ISSUE',
  'FIELD_DATA',
  'OTHER',
];
