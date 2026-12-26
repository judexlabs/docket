import type { PageContent } from './types.ts';

export const HOW_IT_WORKS_EN: PageContent = {
  path: '/how-it-works',
  locale: 'en',
  metaTitle: 'How Docket Works — Evidence Docket & Kill Log',
  metaDescription:
    'Learn Docket’s 5-step falsification loop, core terms, case lifecycle states, scoring model, quality tiers, reputation events, and feed views.',
  title: 'How Docket Works',
  lead: 'Docket is an open evidence docket for falsifying product and engineering ideas before writing code. This guide reflects the exact rules enforced in the codebase.',
  updated: '2026-12-26',
  sections: [
    {
      id: 'five-step-loop',
      heading: '1. The 5-Step Falsification Loop',
      paragraphs: [
        'Every idea starts as a structured claim designed to be tested against verifiable external signals rather than optimistic prose.',
      ],
      items: [
        'File a Case: Define the target persona, problem, one-line hypothesis, and category.',
        'Attach Exhibits: Add public https:// URLs with concise attributed excerpts. Docket checks reachability, computes a SHA-256 fingerprint, and compares the excerpt against the source.',
        'Challenge: Raise EVIDENCE challenges (linked to exhibits) or lower-weight HYPOTHESIS objections with a risk code and severity (CRITICAL, HIGH, or MEDIUM).',
        'Panel Review: Run single-seat AI evaluations or a 4-seat adversarial panel review anchored in an evidence ledger.',
        'Precedent or Kill Log: Attach real-world shipped, pivoted, or shutdown precedents, or dismiss falsified ideas into the searchable public Kill Log.',
      ],
    },
    {
      id: 'glossary',
      heading: '2. Core Terms',
      items: [
        'Case: A public dossier containing a title, one-liner, target persona, category, optional rich-text body, exhibits, challenges, evaluations, precedents, comments, and votes.',
        'Exhibit: A sourced https:// URL with a signal type (USER_COMPLAINT, COMPETITOR_PRICING, SEARCH_TREND, OPEN_ISSUE, FIELD_DATA, or OTHER), excerpt, SHA-256 snapshot hash, verification status (PENDING, VERIFIED, or UNVERIFIED), and excerpt match status (PENDING, EXACT, PARTIAL, MISMATCH, or UNCHECKED).',
        'Challenge (EVIDENCE vs. HYPOTHESIS): EVIDENCE challenges must link at least one exhibit and carry higher ranking weight than HYPOTHESIS challenges. Status transitions through OPEN, ADDRESSED, or CONFIRMED_FATAL.',
        'Precedent: A real-world product outcome linked to a case: SHIPPED_ACTIVE, SHIPPED_PIVOTED, SHUTDOWN_CONFIRMED_KILL, or IN_PROGRESS. Moderators verify or reject submitted precedents (PENDING, VERIFIED, or REJECTED).',
        'Kill Log: The public view (?sort=kill_log) of cases moved to DISMISSED, recording why ideas failed so other builders and agents can avoid repeating dead ends.',
      ],
    },
    {
      id: 'panel-roles',
      heading: '3. AI Panel Roles & Evidence Ledger',
      paragraphs: [
        'Structured evaluations inspect a case from up to four adversarial seats and return one of four verdicts: VIABLE, CHALLENGED, FATAL_KILL, or NEEDS_EVIDENCE.',
      ],
      items: [
        'INTAKE_TRIAGE: Tests falsifiability, recurring problem frequency, and whether the target persona can be reached within two weeks. Assigns NEEDS_EVIDENCE when zero verified exhibits exist.',
        'DISTRIBUTION_RED_TEAM: Audits organic acquisition wedges, channel gatekeeper risk, and customer acquisition feasibility without paid ads.',
        'MONETIZATION_RED_TEAM: Separates daily users from paying buyers, checks free substitutes, and tests evidence of real spend.',
        'MOAT_RED_TEAM: Evaluates switching costs, replication risk, and whether incumbents or wrappers neutralize defensibility.',
        'Evidence ledger tiers: Claims inside an evaluation are labeled VERIFIED_FACT, COMPUTED, INFERENCE, or UNSUPPORTED.',
      ],
    },
    {
      id: 'lifecycle',
      heading: '4. Case Lifecycle States',
      paragraphs: [
        'Cases move through six lifecycle states governed by explicit transition rules:',
      ],
      items: [
        'FILED: Newly created case awaiting exhibit verification and triage.',
        'EXAMINING: Under active review. Moderators or admins may reopen a DISMISSED case back to EXAMINING, and substantive edits can return a VIABLE case to EXAMINING.',
        'VIABLE: Automated evaluation only. Requires at least one verified exhibit and zero open critical evidence challenges or open critical kill criteria.',
        'CHALLENGED: Triggered when an open critical evidence challenge, open critical kill criterion, or CHALLENGED evaluation verdict applies (or by moderators/admins from FILED or EXAMINING).',
        'DISMISSED: Moved into the Kill Log by the author, a moderator/admin, or automated evaluation when a FATAL_KILL verdict is backed by at least one verified exhibit.',
        'PRECEDENT: Terminal state assigned by the system when linked to a SHIPPED_ACTIVE, SHIPPED_PIVOTED, or SHUTDOWN_CONFIRMED_KILL precedent.',
      ],
    },
    {
      id: 'scoring',
      heading: '5. Ranking, Dimension Scores & Quality Tiers',
      paragraphs: [
        'Docket computes weighted points, time-decayed heat score, four dimension scores (0–100), and a quality tier directly from verified evidence.',
      ],
      items: [
        'Weighted points: Verified exhibits (+6 each), evidence challenges (+4 each), hypothesis challenges (+1 each), verified shipped/shutdown precedents (+12 each), plus vote score clamped to [-50, 200].',
        'Heat score: Uses log10(max(1, weightedPoints)) plus age decay over a 45,000-second scale, minus a 1.92 penalty when a case has zero verified exhibits.',
        'Dimension scores: evidenceStrength, marketSignal, executionMoat, and survivalRisk come from the latest evaluation per panel role when present, otherwise deterministic fallbacks based on exhibits, votes, open critical challenges, and precedents.',
        'Quality tiers: UNVERIFIED (no verified exhibits), EVIDENCED (at least 1 verified exhibit), STRESS_TESTED (at least 1 verified exhibit plus at least 1 evaluation or evidence challenge), and PRECEDENT_BACKED (at least 1 verified shipped or shutdown precedent).',
      ],
    },
    {
      id: 'reputation',
      heading: '6. Reputation Events',
      paragraphs: [
        'Reputation scores are floored at 0 and updated idempotently from recorded reputation events. Self-votes and self-resolved challenges award zero points.',
      ],
      items: [
        'Verified exhibit: +5 points (reverted to 0 net if the exhibit later becomes unverified).',
        'Addressed EVIDENCE challenge: +4 points to the challenger when the challenge links a verified exhibit and is resolved by someone else.',
        'Confirmed fatal challenge: +20 points to the challenger (when confirmed by someone other than the challenger or case author).',
        'Honest self-dismiss: +10 points to the case author when dismissing with a reason of at least 20 characters on a case with substantive activity.',
        'Verified terminal precedent: +15 points for SHIPPED_ACTIVE, SHIPPED_PIVOTED, or SHUTDOWN_CONFIRMED_KILL precedents.',
        'Votes on your case: Net reputation delta from other users’ votes is clamped between -10 and +50 per case.',
      ],
    },
    {
      id: 'views',
      heading: '7. Feed Views & Subscriptions',
      paragraphs: [
        'Public cases can be browsed across six views and subscribed to via the Atom feed at /feed.xml:',
      ],
      items: [
        'hot — Default ranking ordered by time-decayed heat score.',
        'top — Highest viable/composite ranking.',
        'challenged — Cases currently under active challenge.',
        'kill_log — Confirmed dismissed cases and fatal kill criteria.',
        'precedents — Cases backed by real-world precedents.',
        'newest — Most recently filed cases. Subscribe with /feed.xml?view=<view>&category=<slug>.',
      ],
    },
  ],
};
