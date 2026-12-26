import { createFileRoute } from '@tanstack/react-router';
import { DocPage } from '@/components/docs/doc-page.tsx';
import { getDocPageContent } from '@/content/pages/index.ts';
import { buildDocHead } from '@/lib/doc-head.ts';

const content = getDocPageContent('/agents', 'en');

export const Route = createFileRoute('/agents')({
  head: () => buildDocHead('/agents', 'en'),
  component: AgentsRoute,
});

function AgentsRoute() {
  return <DocPage content={content} />;
}
