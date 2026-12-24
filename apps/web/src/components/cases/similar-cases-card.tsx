import type { LifecycleState } from '@judexlabs/docket-protocol';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import { lifecycleBadgeVariant } from '@/lib/case/ui.ts';
import { createDocketRpcClient } from '@/lib/orpc-client.ts';

export interface SimilarCaseMatch {
  id: string;
  slug: string;
  title: string;
  oneLiner: string;
  lifecycleState: string;
  qualityTier: string;
  scoreComposite: number;
  dismissReason: string | null;
}

type SimilarCasesLookup = (
  input: { title: string; oneLiner?: string },
  signal: AbortSignal,
) => Promise<SimilarCaseMatch[]>;

const DEBOUNCE_MS = 500;

const MIN_TITLE_LENGTH = 6;

const MIN_ONELINER_LENGTH = 15;

async function defaultSimilarLookup(
  input: { title: string; oneLiner?: string },
  signal: AbortSignal,
) {
  const rpc = createDocketRpcClient();

  return rpc.cases.findSimilar(
    {
      title: input.title,
      oneLiner: input.oneLiner,
      limit: 5,
    },
    { signal },
  );
}

/**
 * Debounces pre-filing FTS5 similar-case lookups on `/submit` and discards
 * stale in-flight responses via a monotonic sequence counter and AbortController.
 */
export function useSimilarCases(
  title: string,
  oneLiner: string,
  lookup: SimilarCasesLookup = defaultSimilarLookup,
) {
  const [items, setItems] = useState<SimilarCaseMatch[]>([]);

  const [loading, setLoading] = useState(false);

  const requestSeqRef = useRef(0);

  const abortRef = useRef<AbortController | null>(null);

  const lookupRef = useRef(lookup);

  lookupRef.current = lookup;

  useEffect(() => {
    const trimmedTitle = title.trim();

    const trimmedOneLiner = oneLiner.trim();

    const meetsThreshold =
      trimmedTitle.length >= MIN_TITLE_LENGTH || trimmedOneLiner.length >= MIN_ONELINER_LENGTH;

    if (!meetsThreshold) {
      requestSeqRef.current += 1;

      abortRef.current?.abort();

      abortRef.current = null;

      setItems([]);

      setLoading(false);

      return undefined;
    }

    const timer = globalThis.setTimeout(() => {
      const seq = requestSeqRef.current + 1;

      requestSeqRef.current = seq;

      abortRef.current?.abort();

      const controller = new AbortController();

      abortRef.current = controller;

      setLoading(true);

      void lookupRef
        .current(
          {
            title: trimmedTitle,
            oneLiner: trimmedOneLiner.length > 0 ? trimmedOneLiner : undefined,
          },
          controller.signal,
        )
        .then((matches) => {
          if (seq !== requestSeqRef.current || controller.signal.aborted) {
            return;
          }

          setItems(matches);

          setLoading(false);
        })
        .catch(() => {
          if (seq !== requestSeqRef.current || controller.signal.aborted) {
            return;
          }

          setLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [title, oneLiner]);

  useEffect(
    () => () => {
      requestSeqRef.current += 1;

      abortRef.current?.abort();
    },
    [],
  );

  return { items, loading };
}

interface SimilarCasesCardProps {
  items: SimilarCaseMatch[];
  loading?: boolean;
}

export function SimilarCasesCard({ items, loading = false }: SimilarCasesCardProps) {
  if (!loading && items.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <AlertTriangle className="size-4 text-warn" aria-hidden="true" />
          <CardTitle>Prior Art &amp; Kill Log Matches</CardTitle>
        </div>
        <CardDescription>
          Existing dossiers and dismissed cases sharing keywords with your draft.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading && items.length === 0 ? (
          <p className="text-xs text-ink-muted">Checking prior art and Kill Log...</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 rounded-md border border-border bg-canvas p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant={lifecycleBadgeVariant(item.lifecycleState as LifecycleState)}>
                    {item.lifecycleState}
                  </Badge>
                  <span className="font-mono text-xs text-ink-muted tabular-nums">
                    Composite {item.scoreComposite}
                  </span>
                </div>
                <a
                  href={`/cases/${encodeURIComponent(item.slug)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-start gap-1.5 text-sm font-medium leading-snug text-ink underline-offset-4 hover:text-accent-ink hover:underline"
                >
                  <span>{item.title}</span>
                  <ExternalLink className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                </a>
                <p className="line-clamp-2 text-xs leading-relaxed text-ink-muted">
                  {item.oneLiner}
                </p>
                {item.lifecycleState === 'DISMISSED' && item.dismissReason?.trim() ? (
                  <p className="line-clamp-2 rounded-sm border border-accent/25 bg-accent/5 px-2.5 py-1.5 text-xs leading-relaxed text-ink">
                    <span className="font-medium text-accent-ink">Kill Log reason: </span>
                    {item.dismissReason}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
