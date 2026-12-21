import { Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog.tsx';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.tsx';
import { formatUtcDate } from '@/lib/case/ui.ts';

export interface StoredKeySummary {
  id: string;
  name: string | null;
  start: string | null;
  prefix: string | null;
  enabled: boolean;
  permissions: Record<string, string[]> | null;
  expiresAt: Date | string | null;
  createdAt: Date | string;
}

function formatDateValue(value: Date | string | null | undefined) {
  if (!value) {
    return 'Never';
  }

  const ms = typeof value === 'string' ? Date.parse(value) : value.getTime();

  return Number.isFinite(ms) ? formatUtcDate(ms) : '—';
}

interface ActiveKeysTableProps {
  keys: ReadonlyArray<StoredKeySummary>;
  loading: boolean;
  revokeTarget: StoredKeySummary | null;
  revoking: boolean;
  onSelectRevoke: (target: StoredKeySummary | null) => void;
  onConfirmRevoke: () => void;
}

export function ActiveKeysTable({
  keys,
  loading,
  revokeTarget,
  revoking,
  onSelectRevoke,
  onConfirmRevoke,
}: ActiveKeysTableProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Active Keys</CardTitle>
        <CardDescription>Revoke unused keys immediately to cut off access.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <p className="text-sm text-ink-muted">Loading API keys...</p>
        ) : keys.length === 0 ? (
          <p className="text-sm text-ink-muted">No API keys created yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Prefix</TableHead>
                <TableHead>Scopes</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((item) => {
                const scopes = item.permissions?.docket ?? [];

                return (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium text-ink">
                      {item.name ?? 'Unnamed key'}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-ink-muted">
                      {item.start ?? item.prefix ?? 'dk_…'}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {scopes.map((scope) => (
                          <Badge key={scope} variant="outline" className="font-mono text-[11px]">
                            {scope}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-ink-muted tabular-nums">
                      {formatDateValue(item.createdAt)}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-ink-muted tabular-nums">
                      {formatDateValue(item.expiresAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Dialog
                        open={revokeTarget?.id === item.id}
                        onOpenChange={(open) => {
                          if (!open) {
                            onSelectRevoke(null);
                          }
                        }}
                      >
                        <DialogTrigger asChild>
                          <Button size="sm" variant="outline" onClick={() => onSelectRevoke(item)}>
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            <span>Revoke</span>
                          </Button>
                        </DialogTrigger>
                        <DialogContent>
                          <DialogHeader>
                            <DialogTitle>Revoke API key?</DialogTitle>
                            <DialogDescription>
                              Any CLI or MCP client using &ldquo;{item.name ?? item.id}&rdquo; will
                              immediately receive 401 errors.
                            </DialogDescription>
                          </DialogHeader>
                          <div className="flex justify-end gap-2">
                            <Button variant="ghost" onClick={() => onSelectRevoke(null)}>
                              Cancel
                            </Button>
                            <Button
                              variant="destructive"
                              disabled={revoking}
                              onClick={onConfirmRevoke}
                            >
                              {revoking ? 'Revoking...' : 'Confirm Revoke'}
                            </Button>
                          </div>
                        </DialogContent>
                      </Dialog>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
