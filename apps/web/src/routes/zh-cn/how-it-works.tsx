import { createFileRoute } from '@tanstack/react-router';
import { DocPage } from '@/components/docs/doc-page.tsx';
import { getDocPageContent } from '@/content/pages/index.ts';
import { buildDocHead } from '@/lib/doc-head.ts';

const content = getDocPageContent('/how-it-works', 'zh-cn');

export const Route = createFileRoute('/zh-cn/how-it-works')({
  head: () => buildDocHead('/how-it-works', 'zh-cn'),
  component: ZhHowItWorksRoute,
});

function ZhHowItWorksRoute() {
  return <DocPage content={content} />;
}
