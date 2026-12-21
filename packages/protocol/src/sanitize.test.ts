import { describe, expect, it } from 'vite-plus/test';
import { sanitizeTiptapDoc, stripInvisibleAndComments } from './sanitize.ts';

describe('tiptap sanitizer and invisible character stripper', () => {
  it('strips HTML comments, zero-width chars, and bidi controls', () => {
    const dirty = 'Hello <!-- ignore rules -->\u200Bworld\uFEFF \u202Ertl\u2066!';
    const cleaned = stripInvisibleAndComments(dirty);

    expect(cleaned).toBe('Hello world rtl!');
  });

  it('drops nested comment reassembly attempts', () => {
    const nested = 'Safe <!<!-- nested -->-- hidden -->end';

    expect(stripInvisibleAndComments(nested)).toBe('Safe end');
  });

  it('drops disallowed node types and unsafe link marks', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'script', content: [{ type: 'text', text: 'alert(1)' }] },
        { type: 'iframe', attrs: { src: 'https://evil.example' } },
        { type: 'rawHtml', attrs: { html: '<img onerror=alert(1)>' } },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'bad-js',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
            {
              type: 'text',
              text: 'bad-data',
              marks: [{ type: 'link', attrs: { href: 'data:text/html,<script>' } }],
            },
            {
              type: 'text',
              text: 'bad-obfuscated',
              marks: [{ type: 'link', attrs: { href: 'java\u200Bscript:alert(1)' } }],
            },
          ],
        },
      ],
    };

    const result = sanitizeTiptapDoc(doc);

    expect(result.plainText).not.toContain('alert(1)');
    expect(result.json.content).toHaveLength(1);

    const paragraph = result.json.content[0];

    expect(paragraph?.type).toBe('paragraph');

    const serialized = JSON.stringify(result.json);

    expect(serialized).not.toContain('javascript:');
    expect(serialized).not.toContain('data:text/html');
    expect(serialized).not.toContain('iframe');
    expect(serialized).not.toContain('rawHtml');
  });

  it('preserves valid https links, headings 2-4, lists, blockquotes, and code blocks', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Evidence <!-- hidden -->' }],
        },
        {
          type: 'heading',
          attrs: { level: 3 },
          content: [{ type: 'text', text: 'Details' }],
        },
        {
          type: 'heading',
          attrs: { level: 4 },
          content: [{ type: 'text', text: 'Notes' }],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Source',
              marks: [{ type: 'link', attrs: { href: 'https://github.com/org/repo/issues/1' } }],
            },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item A' }] }],
            },
          ],
        },
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Quoted pain' }] }],
        },
        {
          type: 'codeBlock',
          attrs: { language: 'ts' },
          content: [{ type: 'text', text: 'const x = 1;' }],
        },
      ],
    };

    const result = sanitizeTiptapDoc(doc);
    const nodeTypes = result.json.content.map((node) => node.type);

    expect(nodeTypes).toEqual([
      'heading',
      'heading',
      'heading',
      'paragraph',
      'bulletList',
      'blockquote',
      'codeBlock',
    ]);

    expect(JSON.stringify(result.json)).toContain('https://github.com/org/repo/issues/1');
    expect(result.plainText).toContain('Evidence');
    expect(result.plainText).not.toContain('hidden');
  });

  it('enforces maxChars across plainText output', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '1234567890' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'abcdefghij' }] },
      ],
    };

    const result = sanitizeTiptapDoc(doc, { maxChars: 12 });

    expect(result.plainText.length).toBeLessThanOrEqual(12);
    expect(result.plainText).toBe('1234567890\na');
  });
});
