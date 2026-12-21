import { sanitizeTiptapDoc } from '@judexlabs/docket-protocol';
import LinkExtension from '@tiptap/extension-link';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  FileCode2,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Unlink,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils.ts';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import {
  emptyTiptapDoc,
  isSafeHttpUrl,
  plainTextToTiptapDoc,
  renderSanitizedBody,
} from './tiptap-ast.tsx';

export { emptyTiptapDoc, plainTextToTiptapDoc };

interface TiptapJsonViewerProps {
  bodyJson: string | Record<string, unknown> | null | undefined;
  fallbackText?: string;
  className?: string;
}

export function TiptapJsonViewer({
  bodyJson,
  fallbackText = '',
  className,
}: TiptapJsonViewerProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    const paragraphs = fallbackText
      .split(/\n{2,}/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    return (
      <div className={cn('space-y-3 text-sm leading-relaxed text-ink', className)}>
        {paragraphs.length > 0 ? (
          paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)
        ) : (
          <p className="text-ink-muted">No details provided.</p>
        )}
      </div>
    );
  }

  return renderSanitizedBody(bodyJson, fallbackText, className);
}

interface TiptapEditorValue {
  json: Record<string, unknown>;
  plainText: string;
}

interface TiptapEditorProps {
  label: string;
  initialDoc?: Record<string, unknown>;
  onChange: (value: TiptapEditorValue) => void;
  minHeightClass?: string;
  placeholder?: string;
  resetToken?: number;
}

function MountedTiptapEditor({
  label,
  initialDoc,
  onChange,
  minHeightClass = 'min-h-40',
  placeholder,
  resetToken = 0,
}: TiptapEditorProps) {
  const [linkOpen, setLinkOpen] = useState(false);

  const [linkDraft, setLinkDraft] = useState('https://');

  const [linkError, setLinkError] = useState<string | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        link: false,
        strike: false,
        underline: false,
        horizontalRule: false,
        heading: { levels: [2, 3, 4] },
      }),
      LinkExtension.configure({
        openOnClick: false,
        autolink: false,
        linkOnPaste: true,
        protocols: ['http', 'https'],
        defaultProtocol: 'https',
        isAllowedUri: (url) => isSafeHttpUrl(url) !== null,
        HTMLAttributes: {
          rel: 'noopener noreferrer nofollow',
          target: '_blank',
          class: 'text-accent-ink underline underline-offset-4',
        },
      }),
    ],
    content: initialDoc ?? emptyTiptapDoc(),
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
        class: cn(
          minHeightClass,
          'w-full px-3 py-2.5 text-sm leading-relaxed text-ink outline-none',
          '[&_h2]:pt-2 [&_h2]:text-lg [&_h2]:font-semibold',
          '[&_h3]:pt-1 [&_h3]:text-base [&_h3]:font-semibold',
          '[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6',
          '[&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-ink-muted',
          '[&_pre]:rounded-md [&_pre]:bg-surface-elevated [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-xs',
        ),
      },
    },
    onUpdate: ({ editor: active }) => {
      const sanitized = sanitizeTiptapDoc(active.getJSON());

      onChange({ json: sanitized.json, plainText: sanitized.plainText });
    },
  });

  useEffect(() => {
    if (!editor || resetToken === 0) {
      return;
    }

    editor.commands.setContent(emptyTiptapDoc(), { emitUpdate: false });
  }, [editor, resetToken]);

  function applyLink() {
    if (!editor) {
      return;
    }

    const safeHref = isSafeHttpUrl(linkDraft);

    if (!safeHref) {
      setLinkError('Enter a valid https:// or http:// URL.');

      return;
    }

    setLinkError(null);

    editor.chain().focus().extendMarkRange('link').setLink({ href: safeHref }).run();

    setLinkOpen(false);
  }

  return (
    <div className="overflow-hidden rounded-md border border-input bg-canvas focus-within:ring-2 focus-within:ring-ring">
      <div
        role="toolbar"
        aria-label={`${label} formatting`}
        className="flex flex-wrap items-center gap-1 border-b border-border bg-surface px-2 py-1.5"
      >
        <Button
          variant={editor?.isActive('bold') ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Bold"
          aria-pressed={editor?.isActive('bold') ?? false}
          onClick={() => editor?.chain().focus().toggleBold().run()}
        >
          <Bold className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant={editor?.isActive('italic') ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Italic"
          aria-pressed={editor?.isActive('italic') ?? false}
          onClick={() => editor?.chain().focus().toggleItalic().run()}
        >
          <Italic className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant={editor?.isActive('code') ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Inline code"
          aria-pressed={editor?.isActive('code') ?? false}
          onClick={() => editor?.chain().focus().toggleCode().run()}
        >
          <Code className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant={editor?.isActive('heading', { level: 2 }) ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Heading 2"
          aria-pressed={editor?.isActive('heading', { level: 2 }) ?? false}
          onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant={editor?.isActive('heading', { level: 3 }) ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Heading 3"
          aria-pressed={editor?.isActive('heading', { level: 3 }) ?? false}
          onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
        >
          <Heading3 className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant={editor?.isActive('bulletList') ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Bullet list"
          aria-pressed={editor?.isActive('bulletList') ?? false}
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
        >
          <List className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant={editor?.isActive('orderedList') ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Ordered list"
          aria-pressed={editor?.isActive('orderedList') ?? false}
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant={editor?.isActive('blockquote') ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Blockquote"
          aria-pressed={editor?.isActive('blockquote') ?? false}
          onClick={() => editor?.chain().focus().toggleBlockquote().run()}
        >
          <Quote className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant={editor?.isActive('codeBlock') ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Code block"
          aria-pressed={editor?.isActive('codeBlock') ?? false}
          onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
        >
          <FileCode2 className="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant={editor?.isActive('link') ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="Add link"
          aria-pressed={linkOpen}
          onClick={() => {
            const current = editor?.getAttributes('link').href;

            setLinkDraft(typeof current === 'string' ? current : 'https://');

            setLinkError(null);

            setLinkOpen((prev) => !prev);
          }}
        >
          <Link2 className="size-3.5" aria-hidden="true" />
        </Button>
        {editor?.isActive('link') ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label="Remove link"
            onClick={() => editor.chain().focus().unsetLink().run()}
          >
            <Unlink className="size-3.5" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {linkOpen ? (
        <div className="flex flex-col gap-2 border-b border-border bg-surface p-2 sm:flex-row sm:items-center">
          <Input
            type="url"
            value={linkDraft}
            onChange={(event) => setLinkDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();

                applyLink();
              } else if (event.key === 'Escape') {
                event.preventDefault();

                setLinkOpen(false);
              }
            }}
            placeholder="https://example.com"
            aria-label="Link URL"
            className="h-8 text-xs"
          />
          <div className="flex items-center gap-1.5">
            <Button size="sm" onClick={applyLink}>
              Apply
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setLinkOpen(false)}>
              Cancel
            </Button>
          </div>
          {linkError ? <p className="text-xs text-accent-ink">{linkError}</p> : null}
        </div>
      ) : null}
      {editor ? (
        <EditorContent editor={editor} />
      ) : (
        <p className="px-3 py-2.5 text-sm text-ink-muted">{placeholder ?? 'Loading editor...'}</p>
      )}
    </div>
  );
}

export function TiptapEditor(props: TiptapEditorProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div
        className={cn(
          props.minHeightClass ?? 'min-h-40',
          'rounded-md border border-input bg-canvas px-3 py-2.5 text-sm text-ink-muted',
        )}
      >
        {props.placeholder ?? 'Editor loads in the browser.'}
      </div>
    );
  }

  return <MountedTiptapEditor {...props} />;
}
