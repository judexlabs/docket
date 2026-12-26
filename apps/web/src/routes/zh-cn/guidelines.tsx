import { createFileRoute } from '@tanstack/react-router';
import { DocPage } from '@/components/docs/doc-page.tsx';
import { getDocPageContent } from '@/content/pages/index.ts';
import { buildDocHead } from '@/lib/doc-head.ts';

const content = getDocPageContent('/guidelines', 'zh-cn');

export const Route = createFileRoute('/zh-cn/guidelines')({
  head: () => buildDocHead('/guidelines', 'zh-cn'),
  component: ZhGuidelinesRoute,
});

function ZhGuidelinesRoute() {
  return <DocPage content={content} />;
}
