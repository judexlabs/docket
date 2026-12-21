import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { ChevronDown, Plus, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { CaseCard } from '@/components/cases/case-card.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import { DOCKET_CATEGORIES } from '@/lib/case/constants.ts';
import type { CaseSummaryItem } from '@/lib/case/types.ts';
import { createDocketRpcClient } from '@/lib/orpc-client.ts';
import { loadCasesList } from '@/server/web-loaders.ts';

type CaseSortKey = 'hot' | 'top' | 'challenged' | 'kill_log' | 'precedents' | 'newest';

const HomeSearchSchema = z.object({
  sort: z.enum(['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest']).optional(),
  category: z.string().min(1).max(64).optional(),
  q: z.string().max(200).optional(),
});

const SORT_TABS: ReadonlyArray<{ value: CaseSortKey; label: string }> = [
  { value: 'hot', label: 'Hot' },
  { value: 'top', label: 'Top Viable' },
  { value: 'challenged', label: 'Challenged' },
  { value: 'kill_log', label: 'Kill Log' },
  { value: 'precedents', label: 'Precedents' },
  { value: 'newest', label: 'Newest' },
];

function HomePage() {
  const search = Route.useSearch();

  const loaderData = Route.useLoaderData();

  const navigate = useNavigate({ from: '/' });

  const activeSort: CaseSortKey = search.sort ?? 'hot';

  const activeCategory = search.category;

  const activeQuery = search.q ?? '';

  const [items, setItems] = useState<CaseSummaryItem[]>(loaderData.items as CaseSummaryItem[]);

  const [nextCursor, setNextCursor] = useState<string | null>(loaderData.nextCursor);

  const [queryDraft, setQueryDraft] = useState(activeQuery);

  const [loadingMore, setLoadingMore] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setItems(loaderData.items as CaseSummaryItem[]);

    setNextCursor(loaderData.nextCursor);

    setError(null);
  }, [loaderData]);

  useEffect(() => {
    setQueryDraft(activeQuery);
  }, [activeQuery]);

  async function updateSearch(next: { sort?: CaseSortKey; category?: string; q?: string }) {
    await navigate({
      search: {
        sort: next.sort && next.sort !== 'hot' ? next.sort : undefined,
        category: next.category || undefined,
        q: next.q?.trim() || undefined,
      },
    });
  }

  async function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    await updateSearch({
      sort: activeSort,
      category: activeCategory,
      q: queryDraft,
    });
  }

  async function handleLoadMore() {
    if (!nextCursor) {
      return;
    }

    setLoadingMore(true);

    setError(null);

    try {
      const rpc = createDocketRpcClient();

      const page = await rpc.cases.list({
        sort: activeSort,
        category: activeCategory,
        query: activeQuery || undefined,
        cursor: nextCursor,
      });

      setItems((prev) => [...prev, ...(page.items as CaseSummaryItem[])]);

      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load more cases.'));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Open evidence docket for ideas.
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-ink-muted">
            Attach verified external exhibits, raise evidence-backed challenges, and maintain a
            searchable public Kill Log before writing code.
          </p>
        </div>
        <Button asChild size="lg" className="w-fit">
          <Link to="/submit">
            <Plus className="size-4" aria-hidden="true" />
            <span>Submit Case</span>
          </Link>
        </Button>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <form onSubmit={handleSearchSubmit} className="flex flex-1 items-center gap-2 md:max-w-md">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={queryDraft}
              onChange={(event) => setQueryDraft(event.target.value)}
              placeholder="Search titles, claims, and Kill Log..."
              aria-label="Search Docket cases"
              className="pl-9"
            />
          </div>
          <Button type="submit" variant="secondary" size="default">
            Search
          </Button>
          {activeQuery ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Clear search"
              onClick={() => updateSearch({ sort: activeSort, category: activeCategory, q: '' })}
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          ) : null}
        </form>

        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="default" className="justify-between gap-2">
                <span>{activeCategory ? `Category: ${activeCategory}` : 'All categories'}</span>
                <ChevronDown className="size-4 text-ink-muted" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() =>
                  updateSearch({ sort: activeSort, category: undefined, q: activeQuery })
                }
              >
                All categories
              </DropdownMenuItem>
              {DOCKET_CATEGORIES.map((category) => (
                <DropdownMenuItem
                  key={category}
                  onSelect={() => updateSearch({ sort: activeSort, category, q: activeQuery })}
                >
                  {category}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Tabs
        value={activeSort}
        onValueChange={(value) =>
          updateSearch({
            sort: value as CaseSortKey,
            category: activeCategory,
            q: activeQuery,
          })
        }
      >
        <TabsList aria-label="Case views">
          {SORT_TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {error ? (
          <p
            role="alert"
            className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
          >
            {error}
          </p>
        ) : null}

        <TabsContent value={activeSort} className="mt-2">
          {items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-surface p-8 text-center">
              <p className="text-sm font-medium text-ink">No matching cases found.</p>
              <p className="mt-1 text-xs text-ink-muted">
                Try clearing filters, switching views, or filing a new case.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {items.map((item) => (
                <CaseCard key={item.id} item={item} />
              ))}
              {nextCursor ? (
                <div className="flex justify-center pt-2">
                  <Button variant="outline" disabled={loadingMore} onClick={handleLoadMore}>
                    {loadingMore ? 'Loading...' : 'Load more cases'}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}

export const Route = createFileRoute('/')({
  validateSearch: HomeSearchSchema,
  loaderDeps: ({ search }) => ({
    sort: search.sort ?? 'hot',
    category: search.category,
    query: search.q,
  }),
  loader: ({ deps }) =>
    loadCasesList({
      data: {
        sort: deps.sort,
        category: deps.category,
        query: deps.query,
      },
    }),
  component: HomePage,
});
