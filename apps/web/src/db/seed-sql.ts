import { buildSeedData } from './seed.ts';

function sqlValue(value: string | number | boolean | null) {
  if (value === null) {
    return 'NULL';
  }

  if (typeof value === 'boolean') {
    return value ? '1' : '0';
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }

  return `'${value.replaceAll("'", "''")}'`;
}

function insertSql(table: string, row: Record<string, string | number | boolean | null>) {
  const columns = Object.keys(row)
    .map((key) => `\`${key}\``)
    .join(', ');

  const values = Object.values(row)
    .map((value) => sqlValue(value))
    .join(', ');

  return `INSERT OR IGNORE INTO \`${table}\` (${columns}) VALUES (${values});`;
}

export function buildSeedSql() {
  const seed = buildSeedData();

  const statements: string[] = [];

  for (const u of seed.users) {
    statements.push(
      insertSql('user', {
        id: u.id,
        name: u.name,
        email: u.email,
        email_verified: u.emailVerified,
        image: u.image,
        handle: u.handle,
        reputation_score: u.reputationScore,
        role: u.role,
        banned: u.banned,
        created_at: u.createdAt,
        updated_at: u.updatedAt,
      }),
    );
  }

  for (const c of seed.cases) {
    statements.push(
      insertSql('cases', {
        id: c.id,
        slug: c.slug,
        author_id: c.authorId,
        title: c.title,
        one_liner: c.oneLiner,
        target_persona: c.targetPersona,
        category: c.category,
        body_json: c.bodyJson,
        body_text: c.bodyText,
        lifecycle_state: c.lifecycleState,
        quality_tier: c.qualityTier,
        score_composite: c.scoreComposite,
        score_evidence: c.scoreEvidence,
        score_market: c.scoreMarket,
        score_moat: c.scoreMoat,
        score_risk: c.scoreRisk,
        heat_score: c.heatScore,
        exhibit_count: c.exhibitCount,
        verified_exhibit_count: c.verifiedExhibitCount,
        challenge_count: c.challengeCount,
        comment_count: c.commentCount,
        precedent_count: c.precedentCount,
        vote_score: c.voteScore,
        dismiss_reason: c.dismissReason,
        hidden_at: c.hiddenAt,
        hidden_reason: c.hiddenReason,
        deleted_at: c.deletedAt,
        edited_at: c.editedAt,
        created_at: c.createdAt,
        updated_at: c.updatedAt,
      }),
    );
  }

  for (const e of seed.exhibits) {
    statements.push(
      insertSql('exhibits', {
        id: e.id,
        case_id: e.caseId,
        author_id: e.authorId,
        signal_type: e.signalType,
        source_url: e.sourceUrl,
        excerpt_text: e.excerptText,
        snapshot_sha256: e.snapshotSha256,
        r2_snapshot_key: e.r2SnapshotKey,
        http_status: e.httpStatus,
        verification_status: e.verificationStatus,
        excerpt_match_status: e.excerptMatchStatus,
        excerpt_match_score: e.excerptMatchScore,
        fetched_preview: e.fetchedPreview,
        verification_note: e.verificationNote,
        captured_at: e.capturedAt,
        verified_at: e.verifiedAt,
        created_at: e.createdAt,
      }),
    );
  }

  for (const ch of seed.challenges) {
    statements.push(
      insertSql('challenges', {
        id: ch.id,
        case_id: ch.caseId,
        author_id: ch.authorId,
        basis: ch.basis,
        risk_code: ch.riskCode,
        severity: ch.severity,
        rationale: ch.rationale,
        linked_exhibit_ids_json: ch.linkedExhibitIdsJson,
        status: ch.status,
        created_at: ch.createdAt,
      }),
    );
  }

  for (const ev of seed.evaluations) {
    statements.push(
      insertSql('evaluations', {
        id: ev.id,
        case_id: ev.caseId,
        panel_role: ev.panelRole,
        model_id: ev.modelId,
        verdict: ev.verdict,
        scores_json: ev.scoresJson,
        kill_criteria_json: ev.killCriteriaJson,
        evidence_ledger_json: ev.evidenceLedgerJson,
        summary: ev.summary,
        openui_spec: ev.openuiSpec,
        panel_run_id: ev.panelRunId,
        created_at: ev.createdAt,
      }),
    );
  }

  for (const cm of seed.comments) {
    statements.push(
      insertSql('comments', {
        id: cm.id,
        case_id: cm.caseId,
        parent_id: cm.parentId,
        author_id: cm.authorId,
        body_json: cm.bodyJson,
        body_text: cm.bodyText,
        hidden_at: cm.hiddenAt,
        deleted_at: cm.deletedAt,
        created_at: cm.createdAt,
        updated_at: cm.updatedAt,
      }),
    );
  }

  for (const pr of seed.precedents) {
    statements.push(
      insertSql('precedents', {
        id: pr.id,
        case_id: pr.caseId,
        author_id: pr.authorId,
        name: pr.name,
        repo_url: pr.repoUrl,
        live_url: pr.liveUrl,
        outcome: pr.outcome,
        summary: pr.summary,
        verification_status: pr.verificationStatus,
        verified_by: pr.verifiedBy,
        verified_at: pr.verifiedAt,
        created_at: pr.createdAt,
      }),
    );
  }

  for (const v of seed.caseVotes) {
    statements.push(
      insertSql('case_votes', {
        case_id: v.caseId,
        user_id: v.userId,
        value: v.value,
        created_at: v.createdAt,
      }),
    );
  }

  for (const r of seed.reputationEvents) {
    statements.push(
      insertSql('reputation_events', {
        id: r.id,
        user_id: r.userId,
        delta: r.delta,
        reason: r.reason,
        ref_id: r.refId,
        created_at: r.createdAt,
      }),
    );
  }

  return `${statements.join('\n')}\n`;
}
