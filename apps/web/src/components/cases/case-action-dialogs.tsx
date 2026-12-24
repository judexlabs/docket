import type { LifecycleState } from '@judexlabs/docket-protocol';
import { ChevronDown, EyeOff, Pencil, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { TiptapEditor, plainTextToTiptapDoc } from '@/components/editor/tiptap-editor.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import { DOCKET_CATEGORIES } from '@/lib/case/constants.ts';

function parseBodyDoc(bodyJson: string, fallbackText: string) {
  try {
    const parsed = JSON.parse(bodyJson) as unknown;

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return plainTextToTiptapDoc(fallbackText);
  }

  return plainTextToTiptapDoc(fallbackText);
}

interface DismissCaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onConfirm: (reason?: string) => Promise<void>;
}

export function DismissCaseDialog({ open, onOpenChange, busy, onConfirm }: DismissCaseDialogProps) {
  const [reason, setReason] = useState('');

  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setReason('');

      setError(null);
    }
  }, [open]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmed = reason.trim();

    setSubmitting(true);

    setError(null);

    try {
      await onConfirm(trimmed.length > 0 ? trimmed : undefined);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to dismiss case.'));
    } finally {
      setSubmitting(false);
    }
  }

  const isBusy = busy || submitting;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <XCircle className="size-3.5" aria-hidden="true" />
          <span>Dismiss</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dismiss case to the Kill Log?</DialogTitle>
          <DialogDescription>
            Dismissed cases stay publicly indexed in the Kill Log so future builders and agents can
            learn from the falsification result.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {error ? (
            <p
              role="alert"
              className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
            >
              {error}
            </p>
          ) : null}
          <label className="flex flex-col gap-1.5 text-xs font-medium text-ink">
            <span>Dismiss reason (optional)</span>
            <Textarea
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Summarize what falsified this idea or why it should be shelved."
              aria-label="Dismiss reason"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={isBusy}>
              {isBusy ? 'Dismissing...' : 'Confirm Dismiss'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface EditCaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lifecycleState: LifecycleState;
  initialTitle: string;
  initialOneLiner: string;
  initialTargetPersona: string;
  initialCategory: string;
  initialBodyJson: string;
  initialBodyText: string;
  onSave: (input: {
    title?: string;
    oneLiner?: string;
    targetPersona?: string;
    category?: string;
    bodyJson?: Record<string, unknown>;
  }) => Promise<void>;
}

export function EditCaseDialog({
  open,
  onOpenChange,
  lifecycleState,
  initialTitle,
  initialOneLiner,
  initialTargetPersona,
  initialCategory,
  initialBodyJson,
  initialBodyText,
  onSave,
}: EditCaseDialogProps) {
  const [title, setTitle] = useState(initialTitle);

  const [oneLiner, setOneLiner] = useState(initialOneLiner);

  const [targetPersona, setTargetPersona] = useState(initialTargetPersona);

  const [category, setCategory] = useState(initialCategory);

  const [bodyDoc, setBodyDoc] = useState<Record<string, unknown>>(() =>
    parseBodyDoc(initialBodyJson, initialBodyText),
  );

  const [bodyDirty, setBodyDirty] = useState(false);

  const [saving, setSaving] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setTitle(initialTitle);

    setOneLiner(initialOneLiner);

    setTargetPersona(initialTargetPersona);

    setCategory(initialCategory);

    setBodyDoc(parseBodyDoc(initialBodyJson, initialBodyText));

    setBodyDirty(false);

    setError(null);
  }, [
    open,
    initialTitle,
    initialOneLiner,
    initialTargetPersona,
    initialCategory,
    initialBodyJson,
    initialBodyText,
  ]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const payload: {
      title?: string;
      oneLiner?: string;
      targetPersona?: string;
      category?: string;
      bodyJson?: Record<string, unknown>;
    } = {};

    const trimmedTitle = title.trim();

    const trimmedOneLiner = oneLiner.trim();

    const trimmedPersona = targetPersona.trim();

    if (trimmedTitle !== initialTitle) {
      payload.title = trimmedTitle;
    }

    if (trimmedOneLiner !== initialOneLiner) {
      payload.oneLiner = trimmedOneLiner;
    }

    if (trimmedPersona !== initialTargetPersona) {
      payload.targetPersona = trimmedPersona;
    }

    if (category !== initialCategory) {
      payload.category = category;
    }

    if (bodyDirty) {
      payload.bodyJson = bodyDoc;
    }

    if (Object.keys(payload).length === 0) {
      onOpenChange(false);

      return;
    }

    setSaving(true);

    setError(null);

    try {
      await onSave(payload);

      onOpenChange(false);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update case.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil className="size-3.5" aria-hidden="true" />
          <span>Edit</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit case dossier</DialogTitle>
          <DialogDescription>
            {lifecycleState === 'VIABLE'
              ? 'Substantive edits demote this case from VIABLE back to EXAMINING and mark prior AI evaluations as outdated.'
              : 'Update case claims or category. Substantive edits mark prior AI evaluations as outdated.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {error ? (
            <p
              role="alert"
              className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
            >
              {error}
            </p>
          ) : null}

          <label className="flex flex-col gap-1 text-xs font-medium text-ink">
            <span>Title</span>
            <Input
              required
              minLength={3}
              maxLength={160}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-medium text-ink">
            <span>One-liner</span>
            <Textarea
              required
              minLength={10}
              maxLength={280}
              value={oneLiner}
              onChange={(event) => setOneLiner(event.target.value)}
              className="min-h-16"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-ink">
              <span>Target persona</span>
              <Input
                required
                minLength={2}
                maxLength={160}
                value={targetPersona}
                onChange={(event) => setTargetPersona(event.target.value)}
              />
            </label>
            <div className="flex flex-col gap-1 text-xs font-medium text-ink">
              <span>Category</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="default" className="w-full justify-between">
                    <span>{category}</span>
                    <ChevronDown className="size-4 text-ink-muted" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {DOCKET_CATEGORIES.map((item) => (
                    <DropdownMenuItem key={item} onSelect={() => setCategory(item)}>
                      {item}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="flex flex-col gap-1 text-xs font-medium text-ink">
            <span>Case brief</span>
            <TiptapEditor
              label="Edit case brief"
              initialDoc={parseBodyDoc(initialBodyJson, initialBodyText)}
              minHeightClass="min-h-36"
              onChange={({ json }) => {
                setBodyDoc(json);

                setBodyDirty(true);
              }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface HideCaseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onConfirm: (reason: string) => Promise<void>;
}

export function HideCaseDialog({ open, onOpenChange, busy, onConfirm }: HideCaseDialogProps) {
  const [reason, setReason] = useState('');

  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setReason('');

      setError(null);
    }
  }, [open]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmed = reason.trim();

    if (!trimmed) {
      return;
    }

    setSubmitting(true);

    setError(null);

    try {
      await onConfirm(trimmed);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to hide case.'));
    } finally {
      setSubmitting(false);
    }
  }

  const isBusy = busy || submitting;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <EyeOff className="size-3.5" aria-hidden="true" />
          <span>Hide Case</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hide case from public listings?</DialogTitle>
          <DialogDescription>
            Hidden cases are removed from public views and remain visible to moderators in the
            moderation console.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {error ? (
            <p
              role="alert"
              className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
            >
              {error}
            </p>
          ) : null}
          <label className="flex flex-col gap-1.5 text-xs font-medium text-ink">
            <span>Moderation reason (required)</span>
            <Textarea
              required
              minLength={1}
              maxLength={300}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Explain why this case is being hidden."
              aria-label="Hide case reason"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={isBusy || !reason.trim()}>
              {isBusy ? 'Hiding...' : 'Confirm Hide'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
