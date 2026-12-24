import { randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import {
  CaseExportSchema,
  PanelRoleSchema,
  formatCaseExportMarkdown,
} from '@judexlabs/docket-protocol';
import { getFlag, parseArgTokens, plainTextToTiptap, requireFlag } from './args.ts';
import type { createDocketHttpClient } from './client.ts';
import { formatSimilarCases } from './format.ts';

export interface WorkflowCommandDeps {
  createClient: (urlOverride: string | undefined) => ReturnType<typeof createDocketHttpClient>;
  writeOut: (line: string) => void;
  readStdin: () => Promise<string>;
}

function getBaseUrlFlag(parsed: ReturnType<typeof parseArgTokens>) {
  return getFlag(parsed, 'url') ?? getFlag(parsed, 'api-url');
}

function writeUtf8FileSafely(outPath: string, content: string) {
  if (outPath.trim().length === 0) {
    throw new Error('--out path cannot be empty.');
  }

  if (outPath.includes('\0')) {
    throw new Error('--out path contains an invalid null byte.');
  }

  let existingStat: ReturnType<typeof lstatSync> | null = null;

  try {
    existingStat = lstatSync(outPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }

  if (existingStat) {
    if (existingStat.isSymbolicLink()) {
      throw new Error('Refusing to write export through a symbolic link.');
    }

    if (!existingStat.isFile()) {
      throw new Error('Refusing to overwrite a non-regular file.');
    }
  }

  const dir = dirname(outPath);

  mkdirSync(dir, { recursive: true });

  const tempPath = join(dir, `.docket-export.${randomBytes(8).toString('hex')}.tmp`);
  let fd: number | null = null;

  try {
    fd = openSync(tempPath, 'wx', 0o644);

    writeFileSync(fd, content, 'utf8');

    closeSync(fd);

    fd = null;

    renameSync(tempPath, outPath);
  } catch (error) {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        fd = null;
      }
    }

    if (existsSync(tempPath)) {
      unlinkSync(tempPath);
    }

    throw error;
  }
}

async function handleSimilar(rest: string[], deps: WorkflowCommandDeps) {
  const parsed = parseArgTokens(rest, new Set(['json']));
  const title = parsed.positionals.join(' ').trim();

  if (!title) {
    throw new Error(
      'Usage: docket similar <query> [--one-liner <text>] [--limit <n>] [--url <base>] [--json]',
    );
  }

  const rawLimit = getFlag(parsed, 'limit');
  const limit = rawLimit !== undefined ? Number.parseInt(rawLimit, 10) : undefined;

  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 5)) {
    throw new Error('--limit must be an integer between 1 and 5.');
  }

  const oneLiner = getFlag(parsed, 'one-liner');
  const client = deps.createClient(getBaseUrlFlag(parsed));

  const items = await client.findSimilar({
    title,
    ...(oneLiner !== undefined ? { oneLiner } : {}),
    ...(limit !== undefined ? { limit } : {}),
  });

  deps.writeOut(
    parsed.booleans.has('json') ? JSON.stringify(items, null, 2) : formatSimilarCases(items),
  );
}

async function handleEvaluate(rest: string[], deps: WorkflowCommandDeps) {
  const parsed = parseArgTokens(rest, new Set(['panel', 'json']));
  const slug = parsed.positionals[0];

  if (!slug) {
    throw new Error(
      'Usage: docket evaluate <slug> [--role <role> | --panel] [--url <base>] [--json]',
    );
  }

  const isPanel = parsed.booleans.has('panel');
  const rawRole = getFlag(parsed, 'role');

  if (isPanel && rawRole !== undefined) {
    throw new Error('Cannot combine --panel and --role.');
  }

  const client = deps.createClient(getBaseUrlFlag(parsed));

  const target = await client.getCaseBySlug(slug);

  if (isPanel) {
    const run = await client.triggerPanel({ caseId: target.id });

    if (parsed.booleans.has('json')) {
      deps.writeOut(JSON.stringify(run, null, 2));

      return;
    }

    const verdict = run.consensusVerdict ? ` — verdict: ${run.consensusVerdict}` : '';

    deps.writeOut(
      `Panel run ${run.id} [${run.status}] (${run.seatsCompleted ?? 0}/${run.seatsTotal ?? 4} seats)${verdict}`,
    );

    return;
  }

  const panelRole = PanelRoleSchema.parse(rawRole ?? 'INTAKE_TRIAGE');

  const evaluation = await client.triggerEvaluation({ caseId: target.id, panelRole });

  if (parsed.booleans.has('json')) {
    deps.writeOut(JSON.stringify(evaluation, null, 2));

    return;
  }

  const modelSuffix = evaluation.modelId ? ` (${evaluation.modelId})` : '';

  deps.writeOut(
    `Evaluation ${evaluation.id} [${evaluation.panelRole}] — ${evaluation.verdict}${modelSuffix}`,
  );

  if (evaluation.summary) {
    deps.writeOut(evaluation.summary);
  }
}

async function handleComment(rest: string[], deps: WorkflowCommandDeps) {
  const parsed = parseArgTokens(rest, new Set(['json']));
  const slug = parsed.positionals[0];

  if (!slug) {
    throw new Error(
      'Usage: docket comment <slug> --body <text|-> [--parent <id>] [--url <base>] [--json]',
    );
  }

  const bodyFlag = requireFlag(parsed, 'body');

  const rawBody = bodyFlag === '-' ? await deps.readStdin() : bodyFlag;

  if (rawBody.trim().length === 0) {
    throw new Error('Comment body cannot be empty.');
  }

  const parentFlag = getFlag(parsed, 'parent');

  if (parentFlag !== undefined && parentFlag.trim().length === 0) {
    throw new Error('--parent cannot be empty.');
  }

  const client = deps.createClient(getBaseUrlFlag(parsed));

  const target = await client.getCaseBySlug(slug);

  const comment = await client.addComment({
    caseId: target.id,
    ...(parentFlag ? { parentId: parentFlag.trim() } : {}),
    bodyJson: plainTextToTiptap(rawBody),
  });

  if (parsed.booleans.has('json')) {
    deps.writeOut(JSON.stringify(comment, null, 2));

    return;
  }

  const replySuffix = comment.parentId ? ` (reply to ${comment.parentId})` : '';

  deps.writeOut(`Added comment ${comment.id} on ${slug}${replySuffix}`);
}

async function handleDismiss(rest: string[], deps: WorkflowCommandDeps) {
  const parsed = parseArgTokens(rest, new Set(['json']));
  const slug = parsed.positionals[0];

  if (!slug) {
    throw new Error('Usage: docket dismiss <slug> [--reason <text>] [--url <base>] [--json]');
  }

  const rawReason = getFlag(parsed, 'reason');

  if (rawReason !== undefined && rawReason.length > 500) {
    throw new Error('--reason must be at most 500 characters.');
  }

  const reason = rawReason?.trim();

  const client = deps.createClient(getBaseUrlFlag(parsed));

  const target = await client.getCaseBySlug(slug);

  const updated = await client.dismissCase({
    caseId: target.id,
    ...(reason && reason.length > 0 ? { reason } : {}),
  });

  if (parsed.booleans.has('json')) {
    deps.writeOut(JSON.stringify(updated, null, 2));

    return;
  }

  const reasonSuffix = updated.dismissReason ? ` — ${updated.dismissReason}` : '';

  deps.writeOut(
    `Dismissed ${updated.slug ?? slug} (${updated.id}) [${updated.lifecycleState}]${reasonSuffix}`,
  );
}

async function handleResolve(rest: string[], deps: WorkflowCommandDeps) {
  const parsed = parseArgTokens(rest, new Set(['json']));
  const challengeId = parsed.positionals[0];

  if (!challengeId) {
    throw new Error('Usage: docket resolve <challengeId> [--url <base>] [--json]');
  }

  const client = deps.createClient(getBaseUrlFlag(parsed));

  const updated = await client.resolveChallenge({ challengeId });

  deps.writeOut(
    parsed.booleans.has('json')
      ? JSON.stringify(updated, null, 2)
      : `Resolved challenge ${updated.id} (${updated.status})`,
  );
}

async function handleExport(rest: string[], deps: WorkflowCommandDeps) {
  const parsed = parseArgTokens(rest, new Set());
  const slug = parsed.positionals[0];

  if (!slug) {
    throw new Error('Usage: docket export <slug> [--format json|md] [--out <path>] [--url <base>]');
  }

  const format = getFlag(parsed, 'format') ?? 'json';

  if (format !== 'json' && format !== 'md') {
    throw new Error(`Invalid --format value: ${format}. Expected json or md.`);
  }

  const outPath = getFlag(parsed, 'out');

  if (outPath !== undefined && outPath.trim().length === 0) {
    throw new Error('--out path cannot be empty.');
  }

  const client = deps.createClient(getBaseUrlFlag(parsed));

  const raw = await client.exportCase(slug);

  const exported = CaseExportSchema.parse(raw);

  const content =
    format === 'md' ? formatCaseExportMarkdown(exported) : `${JSON.stringify(exported, null, 2)}\n`;

  if (outPath !== undefined) {
    writeUtf8FileSafely(outPath, content);

    deps.writeOut(`Exported ${slug} (${format}) to ${outPath}`);

    return;
  }

  deps.writeOut(content.endsWith('\n') ? content.slice(0, -1) : content);
}

export async function dispatchWorkflowCommand(
  command: string,
  rest: string[],
  deps: WorkflowCommandDeps,
) {
  switch (command) {
    case 'similar':
      await handleSimilar(rest, deps);

      return true;
    case 'evaluate':
      await handleEvaluate(rest, deps);

      return true;
    case 'comment':
      await handleComment(rest, deps);

      return true;
    case 'dismiss':
      await handleDismiss(rest, deps);

      return true;
    case 'resolve':
      await handleResolve(rest, deps);

      return true;
    case 'export':
      await handleExport(rest, deps);

      return true;
    default:
      return false;
  }
}
