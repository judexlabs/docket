import { createFileRoute } from '@tanstack/react-router';
import { DocPage } from '@/components/docs/doc-page.tsx';
import { getDocPageContent } from '@/content/pages/index.ts';
import { buildDocHead } from '@/lib/doc-head.ts';

const content = getDocPageContent('/guidelines', 'en');

export const Route = createFileRoute('/guidelines')({
  head: () => buildDocHead('/guidelines', 'en'),
  component: GuidelinesRoute,
});

function GuidelinesRoute() {
  return <DocPage content={content} />;
}
