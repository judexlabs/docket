import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router';
import { SiteHeader } from '@/components/shell/site-header.tsx';
import globalCssUrl from '@/styles/global.css?url';

const THEME_INIT_SCRIPT = `(function(){try{var m=localStorage.getItem('docket-theme')||'system';var d=m==='dark'||(m==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d){document.documentElement.classList.add('dark');}}catch(e){}})();`;

function RootDocument() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-canvas text-ink antialiased">
        <SiteHeader />
        <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
          <Outlet />
        </main>
        <Scripts />
      </body>
    </html>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Docket — Open Evidence Docket for Ideas' },
      {
        name: 'description',
        content:
          'Open evidence docket for falsifying product and engineering ideas with verified exhibits, challenges, and a searchable public Kill Log.',
      },
      { property: 'og:title', content: 'Docket — Open Evidence Docket for Ideas' },
      {
        property: 'og:description',
        content:
          'Open evidence docket for falsifying product and engineering ideas with verified exhibits, challenges, and a searchable public Kill Log.',
      },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'stylesheet', href: globalCssUrl }],
  }),
  component: RootDocument,
});
