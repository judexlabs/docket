import { ChevronDown } from 'lucide-react';
import type { ByokProvider } from '@/server/ai/rubrics.ts';
import { Button } from '../ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.tsx';
import { Input } from '../ui/input.tsx';

const DEFAULT_PROVIDER_LABEL: { value: ByokProvider; label: string; placeholder: string } = {
  value: 'openai',
  label: 'OpenAI',
  placeholder: 'Optional model (e.g. gpt-5.4-mini)',
};

const PROVIDER_LABELS: ReadonlyArray<{ value: ByokProvider; label: string; placeholder: string }> =
  [
    DEFAULT_PROVIDER_LABEL,
    {
      value: 'anthropic',
      label: 'Anthropic',
      placeholder: 'Optional model (e.g. claude-haiku-5-5)',
    },
    {
      value: 'google',
      label: 'Google',
      placeholder: 'Optional model (e.g. gemini-3.5-flash-lite)',
    },
    {
      value: 'openrouter',
      label: 'OpenRouter',
      placeholder: 'Optional model (e.g. openai/gpt-4o-mini)',
    },
  ];

export function buildByokHeaders(input: {
  apiKey: string;
  provider: ByokProvider;
  model?: string;
}) {
  const headers: Record<string, string> = {};

  const trimmedKey = input.apiKey.trim();

  if (!trimmedKey) {
    return headers;
  }

  headers['x-ai-api-key'] = trimmedKey;

  headers['x-ai-provider'] = input.provider;

  const trimmedModel = input.model?.trim() ?? '';

  if (trimmedModel) {
    headers['x-ai-model'] = trimmedModel;
  }

  return headers;
}

interface ByokControlsProps {
  apiKey: string;
  provider: ByokProvider;
  model: string;
  persistInSession: boolean;
  keyPlaceholder?: string;
  rememberLabel?: string;
  onChange: (next: {
    apiKey: string;
    provider: ByokProvider;
    model: string;
    persistInSession: boolean;
  }) => void;
}

export function ByokControls({
  apiKey,
  provider,
  model,
  persistInSession,
  keyPlaceholder = 'Optional BYOK API key (x-ai-api-key)',
  rememberLabel = 'Remember for this tab',
  onChange,
}: ByokControlsProps) {
  const active = PROVIDER_LABELS.find((item) => item.value === provider) ?? DEFAULT_PROVIDER_LABEL;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full justify-between sm:w-36"
              aria-label="BYOK AI provider"
            >
              <span>{active.label}</span>
              <ChevronDown className="size-3.5 text-ink-muted" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {PROVIDER_LABELS.map((item) => (
              <DropdownMenuItem
                key={item.value}
                onSelect={() => onChange({ apiKey, provider: item.value, model, persistInSession })}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Input
          type="text"
          autoComplete="off"
          value={model}
          onChange={(event) =>
            onChange({ apiKey, provider, model: event.target.value, persistInSession })
          }
          placeholder={active.placeholder}
          aria-label="Optional BYOK model override"
          className="flex-1"
        />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) =>
            onChange({ apiKey: event.target.value, provider, model, persistInSession })
          }
          placeholder={keyPlaceholder}
          aria-label="Optional BYOK AI API key"
        />
        <label className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink-muted">
          <input
            type="checkbox"
            checked={persistInSession}
            onChange={(event) =>
              onChange({ apiKey, provider, model, persistInSession: event.target.checked })
            }
            className="accent-accent-solid"
          />
          <span>{rememberLabel}</span>
        </label>
      </div>
    </div>
  );
}
