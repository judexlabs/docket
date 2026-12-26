import { createFileRoute } from '@tanstack/react-router';
import { DocPage } from '@/components/docs/doc-page.tsx';
import { getDocPageContent } from '@/content/pages/index.ts';
import { buildDocHead } from '@/lib/doc-head.ts';

const content = getDocPageContent('/agents', 'zh-cn');

export const Route = createFileRoute('/zh-cn/agents')({
  head: () => buildDocHead('/agents', 'zh-cn'),
  component: ZhAgentsRoute,
});

function ZhAgentsRoute() {
  return <DocPage content={content} />;
}
