import type { LifecycleState, QualityTier, SignalType } from '@judexlabs/docket-protocol';

export function formatUtcDate(timestampMs: number) {
  if (!Number.isFinite(timestampMs)) {
    return '—';
  }

  return new Date(timestampMs).toISOString().slice(0, 10);
}

export function lifecycleBadgeVariant(state: LifecycleState) {
  switch (state) {
    case 'VIABLE':
    case 'PRECEDENT':
      return 'pass' as const;
    case 'CHALLENGED':
    case 'DISMISSED':
      return 'accent' as const;
    case 'EXAMINING':
      return 'warn' as const;
    default:
      return 'secondary' as const;
  }
}

export function qualityTierLabel(tier: QualityTier) {
  switch (tier) {
    case 'PRECEDENT_BACKED':
      return 'PRECEDENT BACKED';
    case 'STRESS_TESTED':
      return 'STRESS TESTED';
    case 'EVIDENCED':
      return 'EVIDENCED';
    default:
      return 'UNVERIFIED';
  }
}

export function signalTypeLabel(signalType: SignalType) {
  switch (signalType) {
    case 'USER_COMPLAINT':
      return 'User Complaint';
    case 'COMPETITOR_PRICING':
      return 'Competitor Pricing';
    case 'SEARCH_TREND':
      return 'Search Trend';
    case 'OPEN_ISSUE':
      return 'Open Issue';
    case 'FIELD_DATA':
      return 'Field Data';
    default:
      return 'Other';
  }
}

export function formatShortSha256(hash: string) {
  const cleaned = hash.trim().toLowerCase();

  return cleaned.length > 12 ? cleaned.slice(0, 12) : cleaned;
}

export function parseLinkedExhibitIds(raw: string) {
  try {
    const parsed = JSON.parse(raw) as unknown;

    if (!Array.isArray(parsed)) {
      return [] as string[];
    }

    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [] as string[];
  }
}
