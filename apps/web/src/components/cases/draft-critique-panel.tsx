import { Sparkles } from 'lucide-react';
import { DocketOpenUIRenderer } from '@/components/openui/docket-library.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import type { ParsedAiEvaluationEvent } from '@/lib/ai-stream.ts';
import type { ByokProvider } from '@/server/ai/rubrics.ts';
import { ByokControls } from './byok-controls.tsx';

interface DraftCritiquePanelProps {
  byokKey: string;
  byokProvider?: ByokProvider;
  byokModel?: string;
  persistInSession: boolean;
  onUpdateByok: (
    nextKey: string,
    nextPersist: boolean,
    meta?: { provider: ByokProvider; model: string },
  ) => void;
  critiquing: boolean;
  onCritique: () => void;
  partialCritique?: Record<string, unknown> | null;
  critique: {
    assistantText: string;
    evaluation: ParsedAiEvaluationEvent | null;
  } | null;
}

export function DraftCritiquePanel({
  byokKey,
  byokProvider = 'openai',
  byokModel = '',
  persistInSession,
  onUpdateByok,
  critiquing,
  onCritique,
  partialCritique = null,
  critique,
}: DraftCritiquePanelProps) {
  const partialReadiness =
    partialCritique && typeof partialCritique.readiness === 'string'
      ? partialCritique.readiness
      : null;

  const partialSummary =
    partialCritique && typeof partialCritique.summary === 'string' ? partialCritique.summary : null;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-accent-ink" aria-hidden="true" />
            <CardTitle>Live Draft Critique</CardTitle>
          </div>
          <CardDescription>
            Runs Intake Triage without persisting a case. Optional BYOK credentials stay only in tab
            memory or sessionStorage and are sent via <code>x-ai-api-key</code>,{' '}
            <code>x-ai-provider</code>, and <code>x-ai-model</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="gap-3">
          <ByokControls
            apiKey={byokKey}
            provider={byokProvider}
            model={byokModel}
            persistInSession={persistInSession}
            rememberLabel="Remember in sessionStorage for this tab"
            onChange={(next) =>
              onUpdateByok(next.apiKey, next.persistInSession, {
                provider: next.provider,
                model: next.model,
              })
            }
          />
          <Button type="button" variant="secondary" disabled={critiquing} onClick={onCritique}>
            {critiquing ? 'Streaming critique...' : 'Critique Draft'}
          </Button>
        </CardContent>
      </Card>

      {critiquing && !critique?.evaluation?.openuiSpec && (partialReadiness || partialSummary) ? (
        <Card>
          <CardContent className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              {partialReadiness ? <Badge variant="warn">{partialReadiness}</Badge> : null}
              <Badge variant="outline">Streaming...</Badge>
            </div>
            {partialSummary ? (
              <p className="text-sm leading-relaxed text-ink-muted">{partialSummary}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {critique ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              Model: {critique.evaluation?.modelId ?? 'docket-heuristic-v1'}
            </Badge>
            {critique.evaluation?.degradedReason ? (
              <Badge variant="secondary">Fallback: {critique.evaluation.degradedReason}</Badge>
            ) : null}
          </div>
          {critique.evaluation?.openuiSpec ? (
            <DocketOpenUIRenderer spec={critique.evaluation.openuiSpec} isStreaming={critiquing} />
          ) : null}
          {!critique.evaluation?.openuiSpec && critique.assistantText ? (
            <Card>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {critique.assistantText}
                </p>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
