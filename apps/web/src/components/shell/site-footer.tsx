import { Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import { getPrivacyUrl, type SiteLocale, toLocalePath } from '@/lib/site-locale.ts';

export interface SiteFooterProps {
  locale?: SiteLocale;
}

export function SiteFooter({ locale = 'en' }: SiteFooterProps) {
  const isZh = locale === 'zh-cn';
  const privacyUrl = getPrivacyUrl(locale);
  const judexHomeUrl = isZh ? 'https://judexlabs.com/zh-cn' : 'https://judexlabs.com';

  return (
    <footer className="mt-16 border-t border-border bg-canvas">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link
            to={toLocalePath('/how-it-works', locale)}
            className="transition-[color] hover:text-ink"
          >
            {isZh ? '工作原理' : 'How it works'}
          </Link>
          <Link
            to={toLocalePath('/guidelines', locale)}
            className="transition-[color] hover:text-ink"
          >
            {isZh ? '社区规范' : 'Guidelines'}
          </Link>
          <Link to={toLocalePath('/agents', locale)} className="transition-[color] hover:text-ink">
            {isZh ? 'Agent 与 API' : 'Agents & API'}
          </Link>
          <Link to={toLocalePath('/terms', locale)} className="transition-[color] hover:text-ink">
            {isZh ? '服务条款' : 'Terms'}
          </Link>
          <a
            href={privacyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 transition-[color] hover:text-ink"
          >
            <span>{isZh ? '隐私政策' : 'Privacy'}</span>
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </a>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <a
            href="https://github.com/judexlabs/docket"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 transition-[color] hover:text-ink"
          >
            <span>GitHub</span>
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </a>
          <a
            href={judexHomeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 transition-[color] hover:text-ink"
          >
            <span>Judex Labs</span>
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  );
}
