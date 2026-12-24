import { ChevronDown, Download, FileCode2, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';

interface CaseExportMenuProps {
  slug: string;
}

export function CaseExportMenu({ slug }: CaseExportMenuProps) {
  const encodedSlug = encodeURIComponent(slug);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" aria-label="Export dossier">
          <Download className="size-3.5" aria-hidden="true" />
          <span>Export</span>
          <ChevronDown className="size-3.5 text-ink-muted" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <a href={`/cases/${encodedSlug}/export.json`} download={`${slug}.json`}>
            <FileCode2 className="size-4 text-ink-muted" aria-hidden="true" />
            <span>Export JSON (.json)</span>
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={`/cases/${encodedSlug}/export.md`} download={`${slug}.md`}>
            <FileText className="size-4 text-ink-muted" aria-hidden="true" />
            <span>Export Markdown (.md)</span>
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
