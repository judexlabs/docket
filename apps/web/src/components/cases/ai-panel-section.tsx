import type { PanelRole } from '@judexlabs/docket-protocol';
import { ChevronDown, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  type ParsedAiEvaluationEvent,
  consumeAiStreamResponse,
  extractErrorMessage,
} from '@/lib/ai-stream.ts';
import { clearByokSession, readByokSession, writeByokSession } from '@/lib/byok-session.ts';
import type { EvaluationItem } from '@/lib/case/types.ts';
import { formatUtcDate } from '@/lib/case/ui.ts';
import type { ByokProvider } from '@/server/ai/rubrics.ts';
import { DocketOpenUIActionsProvider, DocketOpenUIRenderer } from '../openui/docket-library.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.tsx';
import { Textarea } from '../ui/textarea.tsx';
import { ByokControls, buildByokHeaders } from './byok-controls.tsx';
import { type PanelRunItem, PanelSynthesisCard } from './panel-synthesis-card.tsx';

interface AiPanelSectionProps {
  caseId: string;
  evaluations: ReadonlyArray<EvaluationItem>;
  panelRuns?: ReadonlyArray<PanelRunItem>;
  panelBusy?: boolean;
  caseEditedAt?: number | null;
  canRunAi: boolean;
  onTriggerEvaluation: (
    panelRole: PanelRole,
    byokKey: string,
    byokMeta?: { provider: ByokProvider; model: string },
  ) => Promise<void>;
  onTriggerPanel?: (
    byokKey: string,
    byokMeta?: { provider: ByokProvider; model: string },
  ) => Promise<void>;
  onPromoteKillCriterion?: (item: {
    code: string;
    severity: string;
    statement: string;
    status: string;
  }) => void;
  onFocusExhibit?: (exhibitId: string) => void;
}

const PANEL_ROLES: readonly PanelRole[] = [
  'INTAKE_TRIAGE',
  'DISTRIBUTION_RED_TEAM',
  'MONETIZATION_RED_TEAM',
  'MOAT_RED_TEAM',
];

export function AiPanelSection({
  caseId,
  evaluations,
  panelRuns = [],
  panelBusy = false,
  caseEditedAt = null,
  canRunAi,
  onTriggerEvaluation,
  onTriggerPanel,
  onPromoteKillCriterion,
  onFocusExhibit,
}: AiPanelSectionProps) {
  const [panelRole, setPanelRole] = useState<PanelRole>('INTAKE_TRIAGE');

  const [selectedEvalId, setSelectedEvalId] = useState<string | null>(evaluations[0]?.id ?? null);

  const [byokKey, setByokKey] = useState('');

  const [byokProvider, setByokProvider] = useState<ByokProvider>('openai');

  const [byokModel, setByokModel] = useState('');

  const [persistInSession, setPersistInSession] = useState(false);

  const [runningEval, setRunningEval] = useState(false);

  const [copilotPrompt, setCopilotPrompt] = useState('');

  const [runningCopilot, setRunningCopilot] = useState(false);

  const [copilotResult, setCopilotResult] = useState<{
    assistantText: string;
    evaluation: ParsedAiEvaluationEvent | null;
  } | null>(null);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const saved = readByokSession();

    if (saved.apiKey) {
      setByokKey(saved.apiKey);

      setByokProvider(saved.provider);

      setByokModel(saved.model);

      setPersistInSession(true);
    }
  }, []);

  useEffect(() => {
    const firstEvaluation = evaluations[0];

    if (firstEvaluation && !evaluations.some((item) => item.id === selectedEvalId)) {
      setSelectedEvalId(firstEvaluation.id);
    }
  }, [evaluations, selectedEvalId]);

  const activeEval =
    evaluations.find((item) => item.id === selectedEvalId) ?? evaluations[0] ?? null;

  const latestPanelRun = panelRuns[0];

  function updateByok(next: {
    apiKey: string;
    provider: ByokProvider;
    model: string;
    persistInSession: boolean;
  }) {
    setByokKey(next.apiKey);

    setByokProvider(next.provider);

    setByokModel(next.model);

    setPersistInSession(next.persistInSession);

    if (next.persistInSession) {
      writeByokSession({
        apiKey: next.apiKey,
        provider: next.provider,
        model: next.model,
      });
    } else {
      clearByokSession();
    }
  }

  async function handleRunEvaluation() {
    setRunningEval(true);

    setError(null);

    try {
      await onTriggerEvaluation(panelRole, byokKey.trim(), {
        provider: byokProvider,
        model: byokModel.trim(),
      });
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to run panel evaluation.'));
    } finally {
      setRunningEval(false);
    }
  }

  async function handleRunFullPanel() {
    if (!onTriggerPanel) {
      return;
    }

    setError(null);

    try {
      await onTriggerPanel(byokKey.trim(), {
        provider: byokProvider,
        model: byokModel.trim(),
      });
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to run 4-seat panel review.'));
    }
  }

  async function handleCopilotSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedPrompt = copilotPrompt.trim();

    if (!trimmedPrompt) {
      return;
    }

    setRunningCopilot(true);

    setError(null);

    setCopilotResult({ assistantText: '', evaluation: null });

    try {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        ...buildByokHeaders({ apiKey: byokKey, provider: byokProvider, model: byokModel }),
      };

      const response = await fetch('/api/ai/evaluate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: 'copilot',
          caseId,
          panelRole,
          prompt: trimmedPrompt,
        }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;

        throw new Error(body?.message ?? `Copilot failed (${response.status}).`);
      }

      const parsed = await consumeAiStreamResponse(response, {
        onTextDelta: (delta) => {
          setCopilotResult((prev) => ({
            assistantText: `${prev?.assistantText ?? ''}${delta}`,
            evaluation: prev?.evaluation ?? null,
          }));
        },
        onEvaluation: (evaluation) => {
          setCopilotResult((prev) => ({
            assistantText: prev?.assistantText ?? '',
            evaluation,
          }));
        },
      });

      setCopilotResult(parsed);
    } catch (err) {
      setError(extractErrorMessage(err, 'Copilot request failed.'));
    } finally {
      setRunningCopilot(false);
    }
  }

  return (
    <section aria-labelledby="ai-panel-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-accent-ink" aria-hidden="true" />
          <h2 id="ai-panel-heading" className="text-xl font-semibold tracking-tight text-ink">
            AI Evaluation Panel
          </h2>
        </div>

        {canRunAi ? (
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2">
                  <span>{panelRole}</span>
                  <ChevronDown className="size-3.5 text-ink-muted" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {PANEL_ROLES.map((role) => (
                  <DropdownMenuItem key={role} onSelect={() => setPanelRole(role)}>
                    {role}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" disabled={runningEval || panelBusy} onClick={handleRunEvaluation}>
              {runningEval ? 'Evaluating...' : 'Run Evaluation'}
            </Button>
            {onTriggerPanel ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={panelBusy || runningEval}
                onClick={handleRunFullPanel}
              >
                {panelBusy ? 'Running Panel...' : 'Run Full 4-Seat Panel'}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {canRunAi ? (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3">
          <ByokControls
            apiKey={byokKey}
            provider={byokProvider}
            model={byokModel}
            persistInSession={persistInSession}
            keyPlaceholder="Optional stateless BYOK API key (sent only in x-ai-api-key header)"
            onChange={updateByok}
          />
          <p className="text-xs text-ink-muted">
            Never stored on the server. When omitted, Docket uses the server model or heuristic
            fallback.
          </p>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
        >
          {error}
        </p>
      ) : null}

      {latestPanelRun ? (
        <PanelSynthesisCard run={latestPanelRun} onPromoteKillCriterion={onPromoteKillCriterion} />
      ) : null}

      {evaluations.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          {evaluations.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={activeEval?.id === item.id ? 'secondary' : 'outline'}
              onClick={() => setSelectedEvalId(item.id)}
            >
              <span>{item.panelRole}</span>
              <span className="font-mono text-xs text-ink-muted tabular-nums">
                {formatUtcDate(item.createdAt)}
              </span>
            </Button>
          ))}
        </div>
      ) : null}

      {activeEval ? (
        <div className="flex flex-col gap-2">
          {caseEditedAt && activeEval.createdAt < caseEditedAt ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="warn">Outdated (edited)</Badge>
              <span className="text-xs text-ink-muted">
                This case was edited after this evaluation ran (
                {formatUtcDate(activeEval.createdAt)}
                ).
              </span>
            </div>
          ) : null}
          <DocketOpenUIActionsProvider value={{ onPromoteKillCriterion, onFocusExhibit }}>
            <DocketOpenUIRenderer response={activeEval.openuiSpec} />
          </DocketOpenUIActionsProvider>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-border bg-surface p-5 text-sm text-ink-muted">
          No persisted evaluations yet.
        </div>
      )}

      {canRunAi ? (
        <form
          onSubmit={handleCopilotSubmit}
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">Copilot Follow-up</h3>
            <span className="font-mono text-xs text-ink-muted">mode: copilot</span>
          </div>
          <Textarea
            value={copilotPrompt}
            onChange={(event) => setCopilotPrompt(event.target.value)}
            placeholder="Ask for a narrower falsification test, pricing stress-test, or distribution critique."
            aria-label="Copilot follow-up prompt"
            className="min-h-20"
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" variant="secondary" disabled={runningCopilot}>
              {runningCopilot ? 'Streaming...' : 'Ask Copilot'}
            </Button>
          </div>
          {copilotResult ? (
            <div className="flex flex-col gap-3 border-t border-border pt-3">
              {copilotResult.evaluation ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">Model: {copilotResult.evaluation.modelId}</Badge>
                  {copilotResult.evaluation.degradedReason ? (
                    <Badge variant="secondary">
                      Fallback: {copilotResult.evaluation.degradedReason}
                    </Badge>
                  ) : null}
                </div>
              ) : null}
              {copilotResult.assistantText ? (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {copilotResult.assistantText}
                </p>
              ) : null}
              {copilotResult.evaluation?.openuiSpec ? (
                <DocketOpenUIRenderer
                  spec={copilotResult.evaluation.openuiSpec}
                  isStreaming={runningCopilot}
                />
              ) : null}
            </div>
          ) : null}
        </form>
      ) : null}
    </section>
  );
}
