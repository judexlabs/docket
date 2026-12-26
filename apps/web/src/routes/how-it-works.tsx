import { createFileRoute } from '@tanstack/react-router';
import { DocPage } from '@/components/docs/doc-page.tsx';
import { getDocPageContent } from '@/content/pages/index.ts';
import { buildDocHead } from '@/lib/doc-head.ts';

const content = getDocPageContent('/how-it-works', 'en');

export const Route = createFileRoute('/how-it-works')({
  head: () => buildDocHead('/how-it-works', 'en'),
  component: HowItWorksRoute,
});

function HowItWorksRoute() {
  return <DocPage content={content} />;
}
