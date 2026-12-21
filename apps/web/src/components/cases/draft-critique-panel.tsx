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
import { Input } from '@/components/ui/input.tsx';
import type { ParsedAiEvaluationEvent } from '@/lib/ai-stream.ts';

interface DraftCritiquePanelProps {
  byokKey: string;
  persistInSession: boolean;
  onUpdateByok: (nextKey: string, nextPersist: boolean) => void;
  critiquing: boolean;
  onCritique: () => void;
  critique: {
    assistantText: string;
    evaluation: ParsedAiEvaluationEvent | null;
  } | null;
}

export function DraftCritiquePanel({
  byokKey,
  persistInSession,
  onUpdateByok,
  critiquing,
  onCritique,
  critique,
}: DraftCritiquePanelProps) {
  return (
    <aside className="flex flex-col gap-4 lg:col-span-2">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-accent-ink" aria-hidden="true" />
            <CardTitle>Live Draft Critique</CardTitle>
          </div>
          <CardDescription>
            Runs Intake Triage without persisting a case. Optional BYOK key stays only in tab memory
            or sessionStorage and is sent via <code>x-ai-api-key</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="gap-3">
          <div className="flex flex-col gap-2">
            <Input
              type="password"
              autoComplete="off"
              value={byokKey}
              onChange={(event) => onUpdateByok(event.target.value, persistInSession)}
              placeholder="Optional BYOK API key (x-ai-api-key)"
              aria-label="Optional BYOK AI API key"
            />
            <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
              <input
                type="checkbox"
                checked={persistInSession}
                onChange={(event) => onUpdateByok(byokKey, event.target.checked)}
                className="accent-accent-solid"
              />
              <span>Remember in sessionStorage for this tab</span>
            </label>
          </div>
          <Button type="button" variant="secondary" disabled={critiquing} onClick={onCritique}>
            {critiquing ? 'Running critique...' : 'Critique Draft'}
          </Button>
        </CardContent>
      </Card>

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
            <DocketOpenUIRenderer spec={critique.evaluation.openuiSpec} />
          ) : null}
          {critique.assistantText ? (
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
    </aside>
  );
}
