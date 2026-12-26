import { createFileRoute } from '@tanstack/react-router';
import { DocPage } from '@/components/docs/doc-page.tsx';
import { getDocPageContent } from '@/content/pages/index.ts';
import { buildDocHead } from '@/lib/doc-head.ts';

const content = getDocPageContent('/terms', 'zh-cn');

export const Route = createFileRoute('/zh-cn/terms')({
  head: () => buildDocHead('/terms', 'zh-cn'),
  component: ZhTermsRoute,
});

function ZhTermsRoute() {
  return <DocPage content={content} />;
}
