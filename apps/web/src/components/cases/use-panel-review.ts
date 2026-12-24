import type { ChallengeSeverity } from '@judexlabs/docket-protocol';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createDocketRpcClient } from '@/lib/orpc-client.ts';
import { consumePanelStreamResponse } from '@/lib/panel-stream.ts';
import type { ByokProvider } from '@/server/ai/rubrics.ts';
import { buildByokHeaders } from './byok-controls.tsx';
import type { PanelRunItem } from './panel-synthesis-card.tsx';

function scrollToCaseElement(elementId: string) {
  const target = document.getElementById(elementId);

  if (!target) {
    return;
  }

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
}

export function useCaseAnchorActions(canPromote: boolean) {
  const [prefillChallenge, setPrefillChallenge] = useState<{
    key: number;
    riskCode: string;
    severity: ChallengeSeverity;
    rationale: string;
  } | null>(null);

  const [highlightedExhibitId, setHighlightedExhibitId] = useState<string | null>(null);

  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const promoteKillCriterion = useCallback(
    (item: { code: string; severity: string; statement: string; status: string }) => {
      if (!canPromote) {
        return;
      }

      const severity: ChallengeSeverity =
        item.severity === 'CRITICAL' || item.severity === 'HIGH' ? item.severity : 'MEDIUM';

      setPrefillChallenge({
        key: Date.now(),
        riskCode: item.code,
        severity,
        rationale: item.statement,
      });

      scrollToCaseElement('challenges-section');
    },
    [canPromote],
  );

  const focusExhibit = useCallback((exhibitId: string) => {
    setHighlightedExhibitId(exhibitId);

    scrollToCaseElement(`exhibit-${exhibitId}`);

    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }

    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedExhibitId((prev) => (prev === exhibitId ? null : prev));
    }, 2500);
  }, []);

  return { prefillChallenge, highlightedExhibitId, promoteKillCriterion, focusExhibit };
}

function isNotFoundRpcError(error: unknown) {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const record = error as { code?: unknown; status?: unknown };

  return record.code === 'NOT_FOUND' || record.status === 404;
}

export function usePanelReview(
  caseId: string | null,
  onRefreshDossier: () => Promise<void>,
  rpcOptions?: { baseUrl?: string },
) {
  const [panelRuns, setPanelRuns] = useState<PanelRunItem[]>([]);

  const [panelBusy, setPanelBusy] = useState(false);

  const [stoppedPollRunIds, setStoppedPollRunIds] = useState<string[]>([]);

  const activeCaseIdRef = useRef<string | null>(caseId);

  const loadSeqRef = useRef(0);

  const liveSseRunIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeCaseIdRef.current = caseId;

    return () => {
      activeCaseIdRef.current = null;
    };
  }, [caseId]);

  const loadRuns = useCallback(
    async (targetCaseId: string) => {
      const seq = (loadSeqRef.current += 1);

      try {
        const rpc = createDocketRpcClient(rpcOptions);

        const runs = await rpc.evaluations.listPanelRunsByCase({
          caseId: targetCaseId,
          limit: 5,
        });

        if (activeCaseIdRef.current !== targetCaseId || loadSeqRef.current !== seq) {
          return;
        }

        setPanelRuns(runs as PanelRunItem[]);
      } catch {
        return;
      }
    },
    [rpcOptions?.baseUrl],
  );

  useEffect(() => {
    liveSseRunIdRef.current = null;

    setStoppedPollRunIds([]);

    if (!caseId) {
      setPanelRuns([]);

      return;
    }

    void loadRuns(caseId);
  }, [caseId, loadRuns]);

  const activeRun = panelRuns[0];

  const isLiveSseRun = Boolean(
    activeRun && liveSseRunIdRef.current !== null && activeRun.id === liveSseRunIdRef.current,
  );

  const isStoppedPollRun = Boolean(activeRun && stoppedPollRunIds.includes(activeRun.id));

  const shouldPoll = Boolean(
    !panelBusy &&
    !isLiveSseRun &&
    !isStoppedPollRun &&
    activeRun &&
    (activeRun.status === 'QUEUED' || activeRun.status === 'RUNNING'),
  );

  useEffect(() => {
    if (!shouldPoll || !activeRun) {
      return;
    }

    const targetRunId = activeRun.id;

    let cancelled = false;

    const timer = window.setInterval(async () => {
      if (cancelled || liveSseRunIdRef.current === targetRunId) {
        return;
      }

      try {
        const rpc = createDocketRpcClient(rpcOptions);

        const updated = await rpc.evaluations.getPanelRun({ runId: targetRunId });

        if (cancelled) {
          return;
        }

        setPanelRuns((prev) => [
          updated as PanelRunItem,
          ...prev.filter((item) => item.id !== updated.id),
        ]);

        if (
          updated.status === 'COMPLETED' ||
          updated.status === 'PARTIAL' ||
          updated.status === 'FAILED'
        ) {
          await onRefreshDossier();
        }
      } catch (error) {
        if (cancelled) {
          return;
        }

        if (isNotFoundRpcError(error)) {
          cancelled = true;

          setStoppedPollRunIds((prev) =>
            prev.includes(targetRunId) ? prev : [...prev, targetRunId],
          );
        }
      }
    }, 2000);

    return () => {
      cancelled = true;

      window.clearInterval(timer);
    };
  }, [activeRun, onRefreshDossier, rpcOptions?.baseUrl, shouldPoll]);

  const triggerPanel = useCallback(
    async (byokKey: string, byokMeta?: { provider: ByokProvider; model: string }) => {
      if (!caseId) {
        return;
      }

      setPanelBusy(true);

      try {
        const trimmedKey = byokKey.trim();

        if (trimmedKey) {
          const headers: Record<string, string> = {
            'content-type': 'application/json',
            ...buildByokHeaders({
              apiKey: trimmedKey,
              provider: byokMeta?.provider ?? 'openai',
              model: byokMeta?.model,
            }),
          };

          const panelUrl = rpcOptions?.baseUrl
            ? `${rpcOptions.baseUrl}/api/ai/panel`
            : '/api/ai/panel';

          const response = await fetch(panelUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify({ caseId }),
          });

          if (!response.ok) {
            const body = (await response.json().catch(() => null)) as { message?: string } | null;

            throw new Error(body?.message ?? `Panel review failed (${response.status}).`);
          }

          let liveRunId = '';

          let seatsDone = 0;

          await consumePanelStreamResponse(response, (event) => {
            if (activeCaseIdRef.current !== caseId) {
              return;
            }

            if (event.type === 'seat-started') {
              const id = typeof event.payload.runId === 'string' ? event.payload.runId : liveRunId;

              if (id && id !== liveRunId) {
                liveRunId = id;

                liveSseRunIdRef.current = id;

                setPanelRuns((prev) => [
                  {
                    id,
                    caseId,
                    status: 'RUNNING',
                    seatsCompleted: 0,
                    seatsTotal: 4,
                    consensusVerdict: null,
                    synthesisJson: null,
                    errorMessage: null,
                    createdAt: Date.now(),
                    completedAt: null,
                  },
                  ...prev.filter((item) => item.id !== id),
                ]);
              }
            } else if (event.type === 'seat-completed' && liveRunId) {
              if (event.payload.status === 'completed') {
                seatsDone += 1;
              }

              setPanelRuns((prev) =>
                prev.map((item) =>
                  item.id === liveRunId ? { ...item, seatsCompleted: seatsDone } : item,
                ),
              );
            } else if (event.type === 'panel-synthesized' && liveRunId) {
              const nextStatus =
                typeof event.payload.status === 'string' ? event.payload.status : 'COMPLETED';

              const verdict =
                typeof event.payload.consensusVerdict === 'string'
                  ? event.payload.consensusVerdict
                  : null;

              const synthesisJson = event.payload.synthesis
                ? JSON.stringify(event.payload.synthesis)
                : null;

              const completedCount =
                typeof event.payload.seatsCompleted === 'number'
                  ? event.payload.seatsCompleted
                  : seatsDone;

              setPanelRuns((prev) =>
                prev.map((item) =>
                  item.id === liveRunId
                    ? {
                        ...item,
                        status: nextStatus,
                        consensusVerdict: verdict,
                        seatsCompleted: completedCount,
                        synthesisJson,
                        completedAt: Date.now(),
                      }
                    : item,
                ),
              );
            }
          });

          await onRefreshDossier();

          await loadRuns(caseId);

          return;
        }

        const rpc = createDocketRpcClient(rpcOptions);

        const run = (await rpc.evaluations.triggerPanel({ caseId })) as PanelRunItem;

        setPanelRuns((prev) => [run, ...prev.filter((item) => item.id !== run.id)]);

        if (run.status === 'COMPLETED' || run.status === 'PARTIAL' || run.status === 'FAILED') {
          await onRefreshDossier();
        }
      } finally {
        liveSseRunIdRef.current = null;

        setPanelBusy(false);
      }
    },
    [caseId, loadRuns, onRefreshDossier, rpcOptions?.baseUrl],
  );

  return { panelRuns, panelBusy, triggerPanel };
}
