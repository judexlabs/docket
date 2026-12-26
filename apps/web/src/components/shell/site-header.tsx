import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import {
  ArrowUpRight,
  KeyRound,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  Scale,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  EcosystemCatalogContext,
  EcosystemSwitcher,
} from '@/components/shell/ecosystem-switcher.tsx';
import { JudexMark } from '@/components/shell/judex-mark.tsx';
import { useEcosystemCatalog } from '@/components/shell/use-ecosystem-catalog.ts';
import { Button } from '@/components/ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';
import { authClient } from '@/lib/auth-client.ts';
import { resolveEcosystemHref, resolveOrgHomeHref } from '@/lib/ecosystem/catalog.ts';

type ThemeMode = 'light' | 'dark' | 'system';

const THEME_STORAGE_KEY = 'docket-theme';

function resolveThemeClass(mode: ThemeMode) {
  if (mode === 'dark') {
    return true;
  }

  if (mode === 'light') {
    return false;
  }

  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyTheme(mode: ThemeMode) {
  document.documentElement.classList.toggle('dark', resolveThemeClass(mode));
}

function readStoredTheme() {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);

    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored satisfies ThemeMode;
    }
  } catch {
    return 'system' satisfies ThemeMode;
  }

  return 'system' satisfies ThemeMode;
}

function writeStoredTheme(mode: ThemeMode) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    return;
  }
}

function readSessionUserMeta(user: unknown) {
  if (!user || typeof user !== 'object') {
    return { handle: null as string | null, isModOrAdmin: false };
  }

  const record = user as Record<string, unknown>;

  const handle =
    typeof record.handle === 'string' && record.handle.trim().length > 0
      ? record.handle.trim()
      : null;

  const isModOrAdmin = record.role === 'mod' || record.role === 'admin';

  return { handle, isModOrAdmin };
}

export function SiteHeader() {
  const [theme, setTheme] = useState<ThemeMode>('system');

  const navigate = useNavigate();

  const router = useRouter();

  const { data: session } = authClient.useSession();

  const ecosystemCatalog = useEcosystemCatalog();

  useEffect(() => {
    const initial = readStoredTheme();

    setTheme(initial);

    applyTheme(initial);

    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const onChange = () => {
      if (readStoredTheme() === 'system') {
        applyTheme('system');
      }
    };

    media.addEventListener('change', onChange);

    return () => {
      media.removeEventListener('change', onChange);
    };
  }, []);

  function selectTheme(next: ThemeMode) {
    setTheme(next);

    writeStoredTheme(next);

    applyTheme(next);
  }

  async function handleSignOut() {
    await authClient.signOut();

    await router.invalidate();

    await navigate({ to: '/' });
  }

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  const user = session?.user;

  const { handle, isModOrAdmin } = readSessionUserMeta(user);

  const orgHomeHref = resolveOrgHomeHref(ecosystemCatalog, 'en');

  const mobileEcosystemItems = ecosystemCatalog.items.filter((item) => item.id !== 'docket');

  return (
    <EcosystemCatalogContext.Provider value={ecosystemCatalog}>
      <header className="sticky top-0 z-40 border-b border-border bg-canvas/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2.5">
              <Link
                to="/"
                className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight text-ink"
              >
                <Scale className="size-4 text-accent" aria-hidden="true" />
                <span>Docket</span>
              </Link>
              <EcosystemSwitcher
                currentProductId="docket"
                locale="en"
                hrefOverrides={{ docket: '/' }}
                className="hidden sm:inline-flex"
              />
            </div>
            <nav aria-label="Primary" className="hidden items-center gap-4 text-sm sm:flex">
              <Link
                to="/"
                className="text-ink-muted transition-[color] hover:text-ink"
                activeProps={{ className: 'font-medium text-ink' }}
                activeOptions={{ exact: true }}
              >
                Cases
              </Link>
              <Link
                to="/submit"
                className="text-ink-muted transition-[color] hover:text-ink"
                activeProps={{ className: 'font-medium text-ink' }}
              >
                Submit
              </Link>
              <Link
                to="/settings/keys"
                className="text-ink-muted transition-[color] hover:text-ink"
                activeProps={{ className: 'font-medium text-ink' }}
              >
                API Keys
              </Link>
              <Link
                to="/how-it-works"
                className="text-ink-muted transition-[color] hover:text-ink"
                activeProps={{ className: 'font-medium text-ink' }}
              >
                How it works
              </Link>
              {isModOrAdmin ? (
                <Link
                  to="/mod"
                  className="text-ink-muted transition-[color] hover:text-ink"
                  activeProps={{ className: 'font-medium text-ink' }}
                >
                  Moderation
                </Link>
              ) : null}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Button asChild size="sm" variant="default" className="hidden sm:inline-flex">
              <Link to="/submit">
                <Plus className="size-3.5" aria-hidden="true" />
                <span>File Case</span>
              </Link>
            </Button>

            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="hidden gap-1.5 sm:inline-flex">
                    <User className="size-3.5 text-ink-muted" aria-hidden="true" />
                    <span className="max-w-28 truncate">{user.name || user.email}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel className="truncate font-normal text-ink-muted">
                    {user.email}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {handle ? (
                    <DropdownMenuItem
                      onSelect={() => navigate({ to: '/u/$handle', params: { handle } })}
                    >
                      <User className="size-4" aria-hidden="true" />
                      <span>Profile (@{handle})</span>
                    </DropdownMenuItem>
                  ) : null}
                  {isModOrAdmin ? (
                    <DropdownMenuItem onSelect={() => navigate({ to: '/mod' })}>
                      <ShieldCheck className="size-4" aria-hidden="true" />
                      <span>Moderation</span>
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem onSelect={() => navigate({ to: '/settings/keys' })}>
                    <KeyRound className="size-4" aria-hidden="true" />
                    <span>API Keys</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => navigate({ to: '/submit' })}>
                    <Plus className="size-4" aria-hidden="true" />
                    <span>Submit Case</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={handleSignOut}>
                    <LogOut className="size-4" aria-hidden="true" />
                    <span>Sign out</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
                <Link to="/sign-in">Sign in</Link>
              </Button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Theme preference">
                  <ThemeIcon className="size-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Appearance</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => selectTheme('light')}>
                  <Sun className="size-4" aria-hidden="true" />
                  <span>Light</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => selectTheme('dark')}>
                  <Moon className="size-4" aria-hidden="true" />
                  <span>Dark</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => selectTheme('system')}>
                  <Monitor className="size-4" aria-hidden="true" />
                  <span>System</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Navigation menu"
                  className="sm:hidden"
                >
                  <Menu className="size-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-[80dvh] w-56 overflow-y-auto">
                <DropdownMenuItem onSelect={() => navigate({ to: '/' })}>Cases</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate({ to: '/submit' })}>
                  Submit Case
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate({ to: '/settings/keys' })}>
                  API Keys
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate({ to: '/how-it-works' })}>
                  How it works
                </DropdownMenuItem>
                {user && handle ? (
                  <DropdownMenuItem
                    onSelect={() => navigate({ to: '/u/$handle', params: { handle } })}
                  >
                    Profile (@{handle})
                  </DropdownMenuItem>
                ) : null}
                {isModOrAdmin ? (
                  <DropdownMenuItem onSelect={() => navigate({ to: '/mod' })}>
                    Moderation
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Judex Labs</DropdownMenuLabel>
                <DropdownMenuItem asChild>
                  <a
                    href={orgHomeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="justify-between"
                  >
                    <span className="inline-flex items-center gap-2">
                      <JudexMark size={14} className="shrink-0" />
                      <span>Judex Labs</span>
                    </span>
                    <span className="inline-flex items-center">
                      <ArrowUpRight className="size-3.5 text-ink-muted" aria-hidden="true" />
                      <span className="sr-only"> (opens in a new tab)</span>
                    </span>
                  </a>
                </DropdownMenuItem>
                {mobileEcosystemItems.map((item) => (
                  <DropdownMenuItem key={item.id} asChild>
                    <a
                      href={resolveEcosystemHref(item, 'en')}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="justify-between"
                    >
                      <span>{item.name}</span>
                      <span className="inline-flex items-center gap-1.5">
                        {item.status === 'dev' ? (
                          <span className="font-mono text-[0.625rem] text-ink-muted">In Dev</span>
                        ) : null}
                        <ArrowUpRight className="size-3.5 text-ink-muted" aria-hidden="true" />
                        <span className="sr-only"> (opens in a new tab)</span>
                      </span>
                    </a>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                {user ? (
                  <DropdownMenuItem onSelect={handleSignOut}>Sign out</DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onSelect={() => navigate({ to: '/sign-in' })}>
                    Sign in
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
    </EcosystemCatalogContext.Provider>
  );
}
