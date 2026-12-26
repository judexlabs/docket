import { type SignalType, sanitizeTiptapDoc, validateExhibitUrl } from '@judexlabs/docket-protocol';
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DraftCritiquePanel } from '@/components/cases/draft-critique-panel.tsx';
import { buildByokHeaders } from '@/components/cases/byok-controls.tsx';
import { SimilarCasesCard, useSimilarCases } from '@/components/cases/similar-cases-card.tsx';
import { TiptapEditor, emptyTiptapDoc } from '@/components/editor/tiptap-editor.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { type ParsedAiEvaluationEvent, extractErrorMessage } from '@/lib/ai-stream.ts';
import {
  type StoredByokSession,
  clearByokSession,
  readByokSession,
  writeByokSession,
} from '@/lib/byok-session.ts';
import { streamDraftCritique } from '@/lib/draft-critique.ts';
import type { ByokProvider } from '@/server/ai/rubrics.ts';
import { authClient } from '@/lib/auth-client.ts';
import { DOCKET_CATEGORIES, SIGNAL_TYPES } from '@/lib/case/constants.ts';
import { createDraftExhibitIdGenerator, normalizeDraftBodyText } from '@/lib/case/draft.ts';
import { signalTypeLabel } from '@/lib/case/ui.ts';
import { createDocketRpcClient } from '@/lib/orpc-client.ts';

interface DraftExhibit {
  id: string;
  signalType: SignalType;
  sourceUrl: string;
  excerptText: string;
}

function SubmitCasePage() {
  const navigate = useNavigate();

  const { data: session } = authClient.useSession();

  const [title, setTitle] = useState('');

  const [oneLiner, setOneLiner] = useState('');

  const [targetPersona, setTargetPersona] = useState('');

  const [category, setCategory] = useState<string>('devtools');

  const [bodyJson, setBodyJson] = useState<Record<string, unknown>>(emptyTiptapDoc());

  const [bodyText, setBodyText] = useState('');

  const [exhibits, setExhibits] = useState<DraftExhibit[]>([]);

  const nextExhibitIdRef = useRef(createDraftExhibitIdGenerator(0));

  function addExhibitRow() {
    const id = nextExhibitIdRef.current();

    setExhibits((prev) => [
      ...prev,
      {
        id,
        signalType: 'USER_COMPLAINT',
        sourceUrl: '',
        excerptText: '',
      },
    ]);
  }

  const [byok, setByok] = useState<StoredByokSession>({
    apiKey: '',
    provider: 'openai',
    model: '',
  });

  const [persistInSession, setPersistInSession] = useState(false);

  const [critiquing, setCritiquing] = useState(false);

  const [partialCritique, setPartialCritique] = useState<Record<string, unknown> | null>(null);

  const [critique, setCritique] = useState<{
    assistantText: string;
    evaluation: ParsedAiEvaluationEvent | null;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);

  const [createdSlug, setCreatedSlug] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  const similarCases = useSimilarCases(title, oneLiner);

  useEffect(() => {
    const saved = readByokSession();

    if (saved.apiKey) {
      setByok(saved);

      setPersistInSession(true);
    }
  }, []);

  function updateByok(
    nextKey: string,
    nextPersist: boolean,
    meta?: { provider: ByokProvider; model: string },
  ) {
    const next: StoredByokSession = {
      apiKey: nextKey,
      provider: meta?.provider ?? byok.provider,
      model: meta?.model ?? byok.model,
    };

    setByok(next);

    setPersistInSession(nextPersist);

    if (nextPersist) {
      writeByokSession(next);
    } else {
      clearByokSession();
    }
  }

  function updateExhibitRow(index: number, patch: Partial<DraftExhibit>) {
    setExhibits((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function removeExhibitRow(index: number) {
    setExhibits((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleCritiqueDraft() {
    if (title.trim().length < 3 || oneLiner.trim().length < 10) {
      setError('Enter a title and one-liner before running a live draft critique.');

      return;
    }

    setCritiquing(true);

    setError(null);

    setPartialCritique(null);

    setCritique(null);

    try {
      const validExhibits = exhibits
        .filter((row) => validateExhibitUrl(row.sourceUrl.trim()).ok && row.excerptText.trim())
        .map((row) => ({
          id: row.id,
          signalType: row.signalType,
          sourceUrl: row.sourceUrl.trim(),
          excerptText: row.excerptText.trim(),
          verificationStatus: 'PENDING' as const,
        }));

      const finalResult = await streamDraftCritique(
        {
          headers: buildByokHeaders(byok),
          draft: {
            title: title.trim(),
            oneLiner: oneLiner.trim(),
            targetPersona: targetPersona.trim() || undefined,
            category,
            bodyText: normalizeDraftBodyText(bodyText),
            exhibits: validExhibits.length > 0 ? validExhibits : undefined,
          },
        },
        {
          onPartial: (partial) => setPartialCritique(partial),
          onTextDelta: (delta) =>
            setCritique((prev) => ({
              assistantText: `${prev?.assistantText ?? ''}${delta}`,
              evaluation: prev?.evaluation ?? null,
            })),
          onEvaluation: (evaluation) =>
            setCritique((prev) => ({
              assistantText: prev?.assistantText ?? '',
              evaluation,
            })),
        },
      );

      setCritique(finalResult);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to run draft critique.'));
    } finally {
      setCritiquing(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    for (const row of exhibits) {
      const checked = validateExhibitUrl(row.sourceUrl.trim());

      if (!checked.ok) {
        setError(`Invalid exhibit URL (${row.id}): ${checked.reason}`);

        return;
      }

      if (row.excerptText.trim().length === 0) {
        setError(`Exhibit ${row.id} is missing an excerpt.`);

        return;
      }
    }

    setSubmitting(true);

    setError(null);

    let createdCase: { id: string; slug: string } | null = null;

    try {
      const rpc = createDocketRpcClient();

      const sanitized = sanitizeTiptapDoc(bodyJson);

      createdCase = await rpc.cases.create({
        title: title.trim(),
        oneLiner: oneLiner.trim(),
        targetPersona: targetPersona.trim(),
        category,
        bodyJson: sanitized.json,
      });

      const failedExhibits: string[] = [];

      for (const row of exhibits) {
        const checked = validateExhibitUrl(row.sourceUrl.trim());

        if (checked.ok && row.excerptText.trim().length > 0) {
          try {
            await rpc.exhibits.add({
              caseId: createdCase.id,
              signalType: row.signalType,
              sourceUrl: checked.normalizedUrl,
              excerptText: row.excerptText.trim(),
            });
          } catch {
            failedExhibits.push(row.id);
          }
        }
      }

      if (failedExhibits.length > 0) {
        setCreatedSlug(createdCase.slug);

        setError(
          `Case published, but ${failedExhibits.join(', ')} could not be attached. Open the case dossier to retry.`,
        );

        return;
      }

      await navigate({ to: '/cases/$slug', params: { slug: createdCase.slug } });
    } catch (err) {
      if (createdCase) {
        setCreatedSlug(createdCase.slug);
      }

      setError(extractErrorMessage(err, 'Failed to submit case.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 border-b border-border pb-5">
        <h1 className="text-3xl font-semibold tracking-tight text-ink">File a Case</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-muted">
          Frame the problem clearly, attach optional external exhibits, and pressure-test the draft
          with the Intake Triage panel before publishing.
        </p>
      </div>

      {!session?.user ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-warn">
          <span>Sign in to publish your case or run server-side draft critiques.</span>
          <Button asChild size="sm" variant="outline">
            <Link to="/sign-in" search={{ redirect: '/submit' }}>
              Sign in
            </Link>
          </Button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-sm text-accent-ink"
        >
          <span>{error}</span>
          {createdSlug ? (
            <Button asChild size="sm" variant="outline">
              <Link to="/cases/$slug" params={{ slug: createdSlug }}>
                Open Case
              </Link>
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-5">
        <form onSubmit={handleSubmit} className="flex flex-col gap-5 lg:col-span-3">
          <div className="flex flex-col gap-2">
            <label htmlFor="case-title" className="text-sm font-medium text-ink">
              Title
            </label>
            <Input
              id="case-title"
              required
              minLength={3}
              maxLength={160}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Concise, falsifiable problem title"
            />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="case-oneliner" className="text-sm font-medium text-ink">
              One-liner
            </label>
            <Input
              id="case-oneliner"
              required
              minLength={10}
              maxLength={280}
              value={oneLiner}
              onChange={(event) => setOneLiner(event.target.value)}
              placeholder="Who hits this pain, when it happens, and what it costs them."
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor="case-persona" className="text-sm font-medium text-ink">
                Target persona
              </label>
              <Input
                id="case-persona"
                required
                minLength={2}
                maxLength={160}
                value={targetPersona}
                onChange={(event) => setTargetPersona(event.target.value)}
                placeholder="e.g. Solo Cloudflare Workers builders"
              />
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-ink">Category</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="w-full justify-between">
                    <span>{category}</span>
                    <ChevronDown className="size-4 text-ink-muted" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  {DOCKET_CATEGORIES.map((item) => (
                    <DropdownMenuItem key={item} onSelect={() => setCategory(item)}>
                      {item}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-ink">Case brief</span>
            <TiptapEditor
              label="Case brief"
              minHeightClass="min-h-48"
              placeholder="Outline current workarounds, failure modes, and what would falsify this idea."
              onChange={({ json, plainText }) => {
                setBodyJson(json);

                setBodyText(plainText);
              }}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">Optional external exhibits</h2>
                <p className="text-xs text-ink-muted">
                  Attach public URLs and short verbatim excerpts. Verified exhibits remove the
                  unverified heat penalty.
                </p>
              </div>
              <Button type="button" variant="secondary" size="sm" onClick={addExhibitRow}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Add link</span>
              </Button>
            </div>

            {exhibits.map((row, index) => (
              <div
                key={row.id}
                className="flex flex-col gap-2 rounded-md border border-border bg-canvas p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="gap-1.5">
                        <span>{signalTypeLabel(row.signalType)}</span>
                        <ChevronDown className="size-3.5 text-ink-muted" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      {SIGNAL_TYPES.map((signal) => (
                        <DropdownMenuItem
                          key={signal}
                          onSelect={() => updateExhibitRow(index, { signalType: signal })}
                        >
                          {signalTypeLabel(signal)}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Input
                    type="url"
                    required
                    value={row.sourceUrl}
                    onChange={(event) => updateExhibitRow(index, { sourceUrl: event.target.value })}
                    placeholder="https://example.com/evidence"
                    aria-label={`Exhibit ${index + 1} source URL`}
                    className="min-w-48 flex-1"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove exhibit ${index + 1}`}
                    onClick={() => removeExhibitRow(index)}
                  >
                    <Trash2 className="size-4 text-ink-muted" aria-hidden="true" />
                  </Button>
                </div>
                <Textarea
                  required
                  value={row.excerptText}
                  onChange={(event) => updateExhibitRow(index, { excerptText: event.target.value })}
                  placeholder="Short verbatim excerpt"
                  aria-label={`Exhibit ${index + 1} excerpt`}
                  className="min-h-20"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-muted">
              Original submissions are licensed under CC BY-SA 4.0. Review the{' '}
              <Link
                to="/guidelines"
                className="text-ink underline decoration-border underline-offset-4 transition-[color] hover:text-accent"
              >
                Community Guidelines
              </Link>
              .
            </p>
            <div className="flex items-center gap-3">
              <Button asChild variant="ghost">
                <Link to="/">Cancel</Link>
              </Button>
              <Button type="submit" disabled={submitting || createdSlug !== null}>
                {submitting ? 'Publishing...' : 'Publish Case'}
              </Button>
            </div>
          </div>
        </form>

        <aside className="flex flex-col gap-4 lg:col-span-2">
          <SimilarCasesCard items={similarCases.items} loading={similarCases.loading} />
          <DraftCritiquePanel
            byokKey={byok.apiKey}
            byokProvider={byok.provider}
            byokModel={byok.model}
            persistInSession={persistInSession}
            onUpdateByok={updateByok}
            critiquing={critiquing}
            onCritique={handleCritiqueDraft}
            partialCritique={partialCritique}
            critique={critique}
          />
        </aside>
      </div>
    </section>
  );
}

export const Route = createFileRoute('/submit')({
  component: SubmitCasePage,
});
