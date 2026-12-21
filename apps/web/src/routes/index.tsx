import { createFileRoute } from '@tanstack/react-router';
import { Badge } from '@/components/ui/badge.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';

function HomePage() {
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 border-b border-border pb-6">
        <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          Open evidence docket for ideas.
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-ink-muted">
          Attach verified external exhibits, raise evidence-backed challenges, and maintain a
          searchable public Kill Log before writing code.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <Badge variant="pass">VIABLE</Badge>
            <CardTitle>Verified Exhibits</CardTitle>
            <CardDescription>
              External pain signals fingerprinted with SHA-256 hashes and strict SSRF guards.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-ink-muted tabular-nums">
              quality_tier: EVIDENCED -&gt; PRECEDENT_BACKED
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Badge variant="warn">CHALLENGED</Badge>
            <CardTitle>Evidence Challenges</CardTitle>
            <CardDescription>
              Distinguishes exhibit-backed objections from lower-weight hypotheses.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-ink-muted tabular-nums">
              basis: EVIDENCE | HYPOTHESIS
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Badge variant="accent">DISMISSED</Badge>
            <CardTitle>Public Kill Log</CardTitle>
            <CardDescription>
              Falsified ideas stay indexed via FTS5 so builders and agents avoid dead ends.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-ink-muted tabular-nums">
              heat_penalty_unverified: -1.92
            </p>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

export const Route = createFileRoute('/')({
  component: HomePage,
});
