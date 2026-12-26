import { Link } from '@tanstack/react-router';
import { ArrowUpRight, Info } from 'lucide-react';
import type { PageContent } from '@/content/pages/types.ts';
import { getPrivacyUrl, toLocalePath } from '@/lib/site-locale.ts';

export interface DocPageProps {
  content: PageContent;
}

export function DocPage({ content }: DocPageProps) {
  const isZh = content.locale === 'zh-cn';
  const alternateLocale = isZh ? 'en' : 'zh-cn';
  const alternatePath = toLocalePath(content.path, alternateLocale);
  const privacyUrl = getPrivacyUrl(content.locale);

  return (
    <article className="mx-auto w-full max-w-3xl">
      <header className="border-b border-border pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/" className="transition-[color] hover:text-ink">
              {isZh ? '← 返回案例列表' : '← Back to Cases'}
            </Link>
            {content.updated ? (
              <span className="font-mono tabular-nums">
                {isZh ? `更新于 ${content.updated}` : `Updated ${content.updated}`}
              </span>
            ) : null}
          </div>
          <Link
            to={alternatePath}
            hrefLang={isZh ? 'en' : 'zh-CN'}
            className="rounded-md border border-border px-2.5 py-1 font-medium text-ink transition-[color] hover:text-accent"
          >
            {isZh ? 'English' : '简体中文'}
          </Link>
        </div>

        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          {content.title}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-ink-muted">{content.lead}</p>
      </header>

      {content.path === '/terms' && isZh ? (
        <aside
          role="note"
          className="mt-6 flex items-start gap-2.5 rounded-lg border border-border bg-surface px-4 py-3 text-sm leading-relaxed text-ink-muted"
        >
          <Info className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden="true" />
          <p>
            <strong className="font-medium text-ink">以英文控制文本为准：</strong>
            本页面为便于阅读提供的简体中文译本。具有控制效力的服务条款以发布于{' '}
            <Link
              to="/terms"
              hrefLang="en"
              lang="en"
              className="font-mono text-xs text-ink underline underline-offset-4 transition-[color] hover:text-accent"
            >
              /terms
            </Link>{' '}
            的英文版本为准。
          </p>
        </aside>
      ) : null}

      <nav
        aria-label={isZh ? '本页目录' : 'On this page'}
        className="mt-6 rounded-lg border border-border bg-surface/60 px-4 py-3"
      >
        <p className="text-xs font-medium text-ink-muted">{isZh ? '本页目录' : 'On this page'}</p>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
          {content.sections.map((section) => (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                className="text-ink-muted underline decoration-border underline-offset-4 transition-[color] hover:text-ink"
              >
                {section.heading}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-10 space-y-10">
        {content.sections.map((section) => (
          <section key={section.id} id={section.id} className="scroll-mt-20">
            <h2 className="text-xl font-semibold tracking-tight text-ink">{section.heading}</h2>
            {section.paragraphs?.map((paragraph) => (
              <p key={paragraph} className="mt-3 text-sm leading-7 text-ink-muted sm:text-base">
                {paragraph}
              </p>
            ))}
            {section.items ? (
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-7 text-ink-muted sm:text-base">
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
            {section.code ? (
              <pre className="mt-4 overflow-x-auto rounded-lg border border-border bg-surface p-4 font-mono text-xs leading-6 text-ink">
                <code data-lang={section.code.lang}>{section.code.text}</code>
              </pre>
            ) : null}
          </section>
        ))}
      </div>

      <footer className="mt-12 border-t border-border pt-6 text-sm text-ink-muted">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link
            to={toLocalePath('/how-it-works', content.locale)}
            className="transition-[color] hover:text-ink"
          >
            {isZh ? '工作原理' : 'How it works'}
          </Link>
          <Link
            to={toLocalePath('/guidelines', content.locale)}
            className="transition-[color] hover:text-ink"
          >
            {isZh ? '社区规范' : 'Guidelines'}
          </Link>
          <Link
            to={toLocalePath('/agents', content.locale)}
            className="transition-[color] hover:text-ink"
          >
            {isZh ? 'Agent 与 API' : 'Agents & API'}
          </Link>
          <Link
            to={toLocalePath('/terms', content.locale)}
            className="transition-[color] hover:text-ink"
          >
            {isZh ? '服务条款' : 'Terms'}
          </Link>
          <a
            href={privacyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 transition-[color] hover:text-ink"
          >
            <span>{isZh ? '隐私政策' : 'Privacy Policy'}</span>
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>
        </div>
      </footer>
    </article>
  );
}
