import { createFileRoute } from '@tanstack/react-router';
import { DocPage } from '@/components/docs/doc-page.tsx';
import { getDocPageContent } from '@/content/pages/index.ts';
import { buildDocHead } from '@/lib/doc-head.ts';

const content = getDocPageContent('/terms', 'en');

export const Route = createFileRoute('/terms')({
  head: () => buildDocHead('/terms', 'en'),
  component: TermsRoute,
});

function TermsRoute() {
  return <DocPage content={content} />;
}
