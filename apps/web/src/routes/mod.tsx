import { Link, createFileRoute } from '@tanstack/react-router';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  type HiddenContent,
  HiddenContentTab,
  type PendingPrecedent,
  PendingPrecedentsTab,
  type UnverifiedExhibit,
  UnverifiedExhibitsTab,
} from '@/components/moderation/mod-tabs.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import { createDocketRpcClient } from '@/lib/orpc-client.ts';
import { loadViewerSession } from '@/server/web-loaders.ts';

function ModerationConsolePage() {
  const viewer = Route.useLoaderData();

  const isModOrAdmin = viewer?.role === 'mod' || viewer?.role === 'admin';

  const [pendingPrecedents, setPendingPrecedents] = useState<PendingPrecedent[]>([]);

  const [unverifiedExhibits, setUnverifiedExhibits] = useState<UnverifiedExhibit[]>([]);

  const [hiddenContent, setHiddenContent] = useState<HiddenContent>({
    cases: [],
    comments: [],
    rejectedPrecedents: [],
  });

  const [loading, setLoading] = useState(Boolean(isModOrAdmin));

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  const loadQueues = useCallback(async () => {
    setLoading(true);

    setError(null);

    try {
      const rpc = createDocketRpcClient();

      const [pending, exhibits, hidden] = await Promise.all([
        rpc.moderation.listPendingPrecedents({}),
        rpc.moderation.listUnverifiedExhibits({}),
        rpc.moderation.listHiddenContent({}),
      ]);

      setPendingPrecedents(pending);

      setUnverifiedExhibits(exhibits);

      setHiddenContent(hidden);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load moderation queues.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isModOrAdmin) {
      return;
    }

    void loadQueues();
  }, [isModOrAdmin, loadQueues]);

  if (!viewer) {
    return (
      <section className="flex flex-col items-start gap-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Moderation Console</h1>
        <p className="text-sm text-ink-muted">
          Sign in with a moderator or admin account to review pending precedents, exhibits, and
          hidden content.
        </p>
        <Button asChild>
          <Link to="/sign-in" search={{ redirect: '/mod' }}>
            Sign in
          </Link>
        </Button>
      </section>
    );
  }

  if (!isModOrAdmin) {
    return (
      <section className="flex flex-col items-start gap-4 py-12">
        <div className="inline-flex items-center gap-2 text-accent-ink">
          <ShieldAlert className="size-5" aria-hidden="true" />
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Access Denied</h1>
        </div>
        <p className="text-sm text-ink-muted">
          Moderator or admin privileges are required to access the moderation console.
        </p>
        <Button asChild variant="outline">
          <Link to="/">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to Cases</span>
          </Link>
        </Button>
      </section>
    );
  }

  async function runAction(key: string, action: () => Promise<unknown>, fallback: string) {
    setBusyKey(key);

    setError(null);

    try {
      await action();

      await loadQueues();
    } catch (err) {
      setError(extractErrorMessage(err, fallback));
    } finally {
      setBusyKey(null);
    }
  }

  const hiddenCount =
    hiddenContent.cases.length +
    hiddenContent.comments.length +
    hiddenContent.rejectedPrecedents.length;

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 border-b border-border pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Moderation Console</h1>
          <Button variant="outline" size="sm" disabled={loading} onClick={() => void loadQueues()}>
            Refresh Queues
          </Button>
        </div>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-muted">
          Review pending precedent submissions, inspect mismatched exhibit quotes against fetched
          previews, and restore hidden records.
        </p>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-sm text-accent-ink"
        >
          {error}
        </p>
      ) : null}

      <Tabs defaultValue="precedents">
        <TabsList>
          <TabsTrigger value="precedents">
            Pending Precedents ({pendingPrecedents.length})
          </TabsTrigger>
          <TabsTrigger value="exhibits">
            Unverified Exhibits ({unverifiedExhibits.length})
          </TabsTrigger>
          <TabsTrigger value="hidden">Hidden Content ({hiddenCount})</TabsTrigger>
        </TabsList>

        <TabsContent value="precedents">
          <PendingPrecedentsTab
            items={pendingPrecedents}
            loading={loading}
            busyKey={busyKey}
            rpc={createDocketRpcClient}
            runAction={runAction}
          />
        </TabsContent>

        <TabsContent value="exhibits">
          <UnverifiedExhibitsTab
            items={unverifiedExhibits}
            loading={loading}
            busyKey={busyKey}
            rpc={createDocketRpcClient}
            runAction={runAction}
          />
        </TabsContent>

        <TabsContent value="hidden">
          <HiddenContentTab
            hiddenContent={hiddenContent}
            busyKey={busyKey}
            rpc={createDocketRpcClient}
            runAction={runAction}
          />
        </TabsContent>
      </Tabs>
    </section>
  );
}

export const Route = createFileRoute('/mod')({
  loader: () => loadViewerSession(),
  head: () => ({
    meta: [
      { title: 'Moderation Console — Docket' },
      { name: 'description', content: 'Review pending precedents, exhibits, and hidden content.' },
    ],
  }),
  component: ModerationConsolePage,
});
