import { MessageSquareReply } from 'lucide-react';
import { useState } from 'react';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import type { CommentItem } from '@/lib/case/types.ts';
import { formatUtcDate } from '@/lib/case/ui.ts';
import { TiptapEditor, TiptapJsonViewer, emptyTiptapDoc } from '../editor/tiptap-editor.tsx';
import { Button } from '../ui/button.tsx';

interface CommentThreadProps {
  comments: ReadonlyArray<CommentItem>;
  canComment: boolean;
  onAddComment: (input: { bodyJson: Record<string, unknown>; parentId?: string }) => Promise<void>;
}

export function CommentThread({ comments, canComment, onAddComment }: CommentThreadProps) {
  const [replyToId, setReplyToId] = useState<string | null>(null);

  const [newCommentDoc, setNewCommentDoc] = useState<Record<string, unknown>>(emptyTiptapDoc());

  const [newCommentText, setNewCommentText] = useState('');

  const [newResetToken, setNewResetToken] = useState(0);

  const [replyDoc, setReplyDoc] = useState<Record<string, unknown>>(emptyTiptapDoc());

  const [replyText, setReplyText] = useState('');

  const [replyResetToken, setReplyResetToken] = useState(0);

  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const topLevel = comments.filter((item) => item.parentId === null);

  const repliesByParent = new Map<string, CommentItem[]>();

  for (const comment of comments) {
    if (comment.parentId) {
      const list = repliesByParent.get(comment.parentId) ?? [];

      list.push(comment);

      repliesByParent.set(comment.parentId, list);
    }
  }

  async function submitTopLevel(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (newCommentText.trim().length === 0) {
      setError('Comment cannot be empty.');

      return;
    }

    setSubmitting(true);

    setError(null);

    try {
      await onAddComment({ bodyJson: newCommentDoc });

      setNewCommentDoc(emptyTiptapDoc());

      setNewCommentText('');

      setNewResetToken((prev) => prev + 1);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to post comment.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function submitReply(parentId: string) {
    if (replyText.trim().length === 0) {
      setError('Reply cannot be empty.');

      return;
    }

    setSubmitting(true);

    setError(null);

    try {
      await onAddComment({ bodyJson: replyDoc, parentId });

      setReplyDoc(emptyTiptapDoc());

      setReplyText('');

      setReplyResetToken((prev) => prev + 1);

      setReplyToId(null);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to post reply.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="comments-heading" className="flex flex-col gap-4">
      <h2 id="comments-heading" className="text-xl font-semibold tracking-tight text-ink">
        Discussion
        <span className="ml-2 font-mono text-sm font-normal text-ink-muted tabular-nums">
          ({comments.length})
        </span>
      </h2>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
        >
          {error}
        </p>
      ) : null}

      {topLevel.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-surface p-5 text-sm text-ink-muted">
          No discussion notes yet.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {topLevel.map((comment) => {
            const replies = repliesByParent.get(comment.id) ?? [];

            return (
              <li
                key={comment.id}
                className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-xs text-ink-muted tabular-nums">
                  <span>Note {comment.id.slice(0, 10)}</span>
                  <span>{formatUtcDate(comment.createdAt)}</span>
                </div>
                <TiptapJsonViewer bodyJson={comment.bodyJson} fallbackText={comment.bodyText} />
                {canComment ? (
                  <div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setReplyToId((prev) => (prev === comment.id ? null : comment.id));

                        setReplyDoc(emptyTiptapDoc());

                        setReplyText('');
                      }}
                    >
                      <MessageSquareReply className="size-3.5" aria-hidden="true" />
                      <span>{replyToId === comment.id ? 'Cancel Reply' : 'Reply'}</span>
                    </Button>
                  </div>
                ) : null}

                {replies.length > 0 ? (
                  <ul className="flex flex-col gap-2 border-l-2 border-border pl-4">
                    {replies.map((reply) => (
                      <li
                        key={reply.id}
                        className="flex flex-col gap-2 rounded-md border border-border bg-canvas p-3"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-xs text-ink-muted tabular-nums">
                          <span>Reply {reply.id.slice(0, 10)}</span>
                          <span>{formatUtcDate(reply.createdAt)}</span>
                        </div>
                        <TiptapJsonViewer bodyJson={reply.bodyJson} fallbackText={reply.bodyText} />
                      </li>
                    ))}
                  </ul>
                ) : null}

                {replyToId === comment.id && canComment ? (
                  <div className="flex flex-col gap-2 border-l-2 border-border pl-4">
                    <TiptapEditor
                      label="Reply text"
                      minHeightClass="min-h-24"
                      placeholder="Write a reply..."
                      resetToken={replyResetToken}
                      onChange={({ json, plainText }) => {
                        setReplyDoc(json);

                        setReplyText(plainText);
                      }}
                    />
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        disabled={submitting}
                        onClick={() => submitReply(comment.id)}
                      >
                        {submitting ? 'Posting...' : 'Post Reply'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {canComment ? (
        <form
          onSubmit={submitTopLevel}
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
        >
          <TiptapEditor
            label="New comment"
            minHeightClass="min-h-28"
            placeholder="Share field data, counterexamples, or clarifying questions."
            resetToken={newResetToken}
            onChange={({ json, plainText }) => {
              setNewCommentDoc(json);

              setNewCommentText(plainText);
            }}
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? 'Posting...' : 'Post Comment'}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
