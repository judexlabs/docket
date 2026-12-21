import { buildActiveCases } from './seed-active-cases.ts';
import { buildArchiveAndFiledCases } from './seed-archive-cases.ts';
import { BASE_MS, DAY_MS } from './seed-helpers.ts';
import type { SeedData } from './seed-types.ts';

export type { SeedData } from './seed-types.ts';

type SeedUser = SeedData['users'][number];

type SeedVote = SeedData['caseVotes'][number];

type SeedReputationEvent = SeedData['reputationEvents'][number];

export function buildSeedData() {
  const users: SeedUser[] = [
    {
      id: 'usr_mira',
      name: 'Mira Chen',
      email: 'mira@example.org',
      emailVerified: true,
      image: null,
      handle: 'mirachen',
      reputationScore: 145,
      role: 'mod',
      banned: false,
      createdAt: BASE_MS - 30 * DAY_MS,
      updatedAt: BASE_MS,
    },
    {
      id: 'usr_devon',
      name: 'Devon Patel',
      email: 'devon@example.org',
      emailVerified: true,
      image: null,
      handle: 'dpatel',
      reputationScore: 92,
      role: 'user',
      banned: false,
      createdAt: BASE_MS - 20 * DAY_MS,
      updatedAt: BASE_MS,
    },
    {
      id: 'usr_soren',
      name: 'Soren Lindqvist',
      email: 'soren@example.org',
      emailVerified: true,
      image: null,
      handle: 'slindqvist',
      reputationScore: 68,
      role: 'user',
      banned: false,
      createdAt: BASE_MS - 14 * DAY_MS,
      updatedAt: BASE_MS,
    },
  ];

  const active = buildActiveCases();

  const archived = buildArchiveAndFiledCases();

  const caseVotes: SeedVote[] = [
    { caseId: 'case_pg_drift', userId: 'usr_devon', value: 1, createdAt: BASE_MS + 15_000 },
    { caseId: 'case_pg_drift', userId: 'usr_soren', value: 1, createdAt: BASE_MS + 16_000 },
    { caseId: 'case_sqlite_backup', userId: 'usr_mira', value: 1, createdAt: BASE_MS + 4 * DAY_MS },
    {
      caseId: 'case_inv_reconciler',
      userId: 'usr_mira',
      value: 1,
      createdAt: BASE_MS + 5 * DAY_MS,
    },
  ];

  const reputationEvents: SeedReputationEvent[] = [
    {
      id: 'rep_001',
      userId: 'usr_mira',
      delta: 10,
      reason: 'verified_exhibit',
      refId: 'exh_pg_001',
      createdAt: BASE_MS + 2000,
    },
    {
      id: 'rep_002',
      userId: 'usr_devon',
      delta: 25,
      reason: 'shipped_precedent',
      refId: 'prc_sql_001',
      createdAt: BASE_MS + 4 * DAY_MS,
    },
    {
      id: 'rep_003',
      userId: 'usr_mira',
      delta: 15,
      reason: 'fatal_kill_confirmed',
      refId: 'chl_cmt_001',
      createdAt: BASE_MS + 2 * DAY_MS + 240_000,
    },
  ];

  return {
    users,
    cases: [...active.cases, ...archived.cases],
    exhibits: [...active.exhibits, ...archived.exhibits],
    challenges: [...active.challenges, ...archived.challenges],
    evaluations: [...active.evaluations, ...archived.evaluations],
    comments: [...active.comments, ...archived.comments],
    precedents: [...active.precedents, ...archived.precedents],
    caseVotes,
    reputationEvents,
  } satisfies SeedData;
}
