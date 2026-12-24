import { Link, createFileRoute } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { CaseCard } from '@/components/cases/case-card.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import type { CaseSummaryItem } from '@/lib/case/types.ts';
import { formatUtcDate } from '@/lib/case/ui.ts';
import { loadUserProfile } from '@/server/web-loaders.ts';

function reputationReasonLabel(reason: string) {
  switch (reason) {
    case 'EXHIBIT_VERIFIED':
      return 'Exhibit verified';
    case 'EXHIBIT_UNVERIFIED':
      return 'Exhibit unverified';
    case 'CHALLENGE_ADDRESSED':
      return 'Challenge addressed';
    case 'CHALLENGE_CONFIRMED_FATAL':
      return 'Fatal challenge confirmed';
    case 'HONEST_SELF_DISMISS':
      return 'Honest self-dismiss';
    case 'PRECEDENT_VERIFIED':
      return 'Precedent verified';
    case 'CASE_VOTE_DELTA':
      return 'Community vote';
    default:
      return reason.replaceAll('_', ' ').toLowerCase();
  }
}

function formatSignedDelta(delta: number) {
  return delta > 0 ? `+${delta}` : String(delta);
}

function formatShortRef(refId: string | null) {
  if (!refId) {
    return '—';
  }

  return refId.length > 14 ? `${refId.slice(0, 14)}…` : refId;
}

function UserProfilePage() {
  const loaderData = Route.useLoaderData();

  if (!loaderData.found || !loaderData.profile) {
    return (
      <section className="flex flex-col items-start gap-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">User not found</h1>
        <p className="text-sm text-ink-muted">No Docket contributor matches this handle.</p>
        <Button asChild variant="outline">
          <Link to="/">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to Cases</span>
          </Link>
        </Button>
      </section>
    );
  }

  const { user, stats, recentCases, recentReputationEvents } = loaderData.profile;

  const statItems = [
    { label: 'Cases Filed', value: stats.casesFiled },
    { label: 'Dismissed (Kill Log)', value: stats.dismissedCases },
    { label: 'Verified Exhibits', value: stats.verifiedExhibits },
    { label: 'Fatal Challenges', value: stats.fatalChallenges },
    { label: 'Verified Precedents', value: stats.verifiedPrecedents },
  ];

  return (
    <article className="flex flex-col gap-8">
      <div className="flex flex-col gap-4 border-b border-border pb-6">
        <Link
          to="/"
          className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>All Cases</span>
        </Link>

        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-3xl font-semibold tracking-tight text-ink">{user.name}</h1>
              <Badge variant={user.role === 'user' ? 'outline' : 'secondary'}>{user.role}</Badge>
            </div>
            <p className="font-mono text-sm text-ink-muted tabular-nums">
              @{user.handle} · joined {formatUtcDate(user.createdAt)}
            </p>
          </div>

          <div className="flex flex-col items-start rounded-lg border border-border bg-surface px-4 py-3 sm:items-end">
            <span className="font-mono text-3xl font-semibold leading-none text-ink tabular-nums">
              {user.reputationScore}
            </span>
            <span className="mt-1 text-xs text-ink-muted">Reputation</span>
          </div>
        </div>
      </div>

      <section
        aria-label="Contributor statistics"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
      >
        {statItems.map((item) => (
          <div
            key={item.label}
            className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4"
          >
            <span className="font-mono text-2xl font-semibold text-ink tabular-nums">
              {item.value}
            </span>
            <span className="text-xs text-ink-muted">{item.label}</span>
          </div>
        ))}
      </section>

      <section aria-labelledby="recent-cases-heading" className="flex flex-col gap-3">
        <h2 id="recent-cases-heading" className="text-xl font-semibold tracking-tight text-ink">
          Recent Cases
        </h2>
        {recentCases.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-surface p-6 text-center text-sm text-ink-muted">
            No public cases filed yet.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {recentCases.map((item) => (
              <CaseCard key={item.id} item={item as CaseSummaryItem} />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="reputation-ledger-heading" className="flex flex-col gap-3">
        <h2
          id="reputation-ledger-heading"
          className="text-xl font-semibold tracking-tight text-ink"
        >
          Recent Reputation Ledger
        </h2>
        {recentReputationEvents.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-surface p-6 text-center text-sm text-ink-muted">
            No reputation events recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border text-xs text-ink-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Delta</th>
                  <th className="px-4 py-2.5 font-medium">Reason</th>
                  <th className="px-4 py-2.5 font-medium">Reference</th>
                  <th className="px-4 py-2.5 font-medium">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recentReputationEvents.map((event) => (
                  <tr key={event.id}>
                    <td
                      className={
                        event.delta >= 0
                          ? 'px-4 py-2.5 font-mono font-semibold text-pass tabular-nums'
                          : 'px-4 py-2.5 font-mono font-semibold text-accent-ink tabular-nums'
                      }
                    >
                      {formatSignedDelta(event.delta)}
                    </td>
                    <td className="px-4 py-2.5 text-ink">{reputationReasonLabel(event.reason)}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-ink-muted">
                      {formatShortRef(event.refId)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-ink-muted tabular-nums">
                      {formatUtcDate(event.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </article>
  );
}

export const Route = createFileRoute('/u/$handle')({
  loader: ({ params }) => loadUserProfile({ data: { handle: params.handle } }),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData?.profile
          ? `@${loaderData.profile.user.handle} (${loaderData.profile.user.name}) — Docket`
          : 'User not found — Docket',
      },
      {
        name: 'description',
        content: loaderData?.profile
          ? `${loaderData.profile.user.name} (@${loaderData.profile.user.handle}) — ${loaderData.profile.user.reputationScore} reputation, ${loaderData.profile.stats.casesFiled} cases filed.`
          : 'Docket contributor profile.',
      },
    ],
  }),
  component: UserProfilePage,
});
