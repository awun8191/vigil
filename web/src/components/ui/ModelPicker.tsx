import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { ProviderLogo } from '@/components/ui/ProviderLogo';

export interface ModelOption {
  id: string;
  provider: string;
}

export const DEFAULT_MODEL_OPTIONS: ModelOption[] = [
  { id: 'muse-spark-1.3-contributor', provider: 'MUSE' },
  { id: 'gpt-4o-mini', provider: 'OPENAI' },
  { id: 'gpt-4.1', provider: 'OPENAI' },
  { id: 'claude-sonnet-4', provider: 'ANTHROPIC' },
  { id: 'gemini-2.5-pro', provider: 'GOOGLE' },
];

interface Props {
  value: string;
  onChange: (modelId: string) => void;
  options?: ModelOption[];
  placeholder?: string;
  disabled?: boolean;
}

function inferProvider(modelId: string): string {
  const lower = modelId.toLowerCase();
  if (lower.includes('muse')) return 'MUSE';
  if (lower.includes('gpt') || lower.includes('o1') || lower.includes('o3')) return 'OPENAI';
  if (lower.includes('claude')) return 'ANTHROPIC';
  if (lower.includes('gemini')) return 'GOOGLE';
  return 'CUSTOM';
}

export function ModelPicker({
  value,
  onChange,
  options = DEFAULT_MODEL_OPTIONS,
  placeholder = 'Select model',
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const allOptions = useMemo(() => {
    if (!value || options.some((opt) => opt.id === value)) return options;
    return [{ id: value, provider: inferProvider(value) }, ...options];
  }, [options, value]);

  const activeOption = allOptions.find((opt) => opt.id === value);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? allOptions.filter(
          (opt) =>
            opt.id.toLowerCase().includes(q) || opt.provider.toLowerCase().includes(q),
        )
      : allOptions;

    const map = new Map<string, ModelOption[]>();
    for (const opt of filtered) {
      const group = map.get(opt.provider) ?? [];
      group.push(opt);
      map.set(opt.provider, group);
    }
    return Array.from(map.entries());
  }, [allOptions, query]);

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-11 w-full items-center justify-between gap-3 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-left text-[13.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          {activeOption ? (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--panel-inset-strong)] text-[var(--text)]">
              <ProviderLogo slug={activeOption.provider} size={13} />
            </span>
          ) : null}
          <span className="truncate">{activeOption ? activeOption.id : placeholder}</span>
        </span>
        <ChevronDown
          size={15}
          className={`shrink-0 text-[var(--text-muted)] transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open ? (
        <div className="absolute left-0 right-0 z-50 mt-2 overflow-hidden rounded-[26px] border border-[var(--border-strong)] bg-[var(--surface-solid)] p-2.5 shadow-[var(--shadow)]">
          <div className="mb-2 flex h-10 items-center gap-2 rounded-full bg-[var(--panel-inset)] px-3.5">
            <Search size={14} className="shrink-0 text-[var(--text-muted)]" />
            <input
              type="text"
              aria-label="Search models"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models..."
              autoFocus
              className="w-full bg-transparent text-[13px] font-medium text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none"
            />
          </div>

          <div className="max-h-64 space-y-2 overflow-y-auto">
            {grouped.length === 0 ? (
              <div className="px-3 py-4 text-center text-[12px] text-[var(--text-muted)]">
                No matching models
              </div>
            ) : (
              grouped.map(([provider, items]) => (
                <div key={provider} className="space-y-1">
                  <div className="flex items-center gap-1.5 px-2.5 pb-0.5 pt-1 text-[11px] font-medium text-[var(--text-muted)]">
                    <ProviderLogo slug={provider} size={12} />
                    <span className="capitalize">{provider.toLowerCase()}</span>
                  </div>
                  {items.map((item) => {
                    const selected = item.id === value;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onChange(item.id);
                          setOpen(false);
                          setQuery('');
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-[16px] border px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                          selected
                            ? 'border-[color-mix(in_srgb,var(--accent)_50%,transparent)] bg-[var(--accent-soft)] text-[var(--text)]'
                            : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]'
                        }`}
                      >
                        <ProviderLogo slug={item.provider} size={14} className="text-[var(--text-muted)]" />
                        <span className="min-w-0 flex-1 truncate">{item.id}</span>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            selected
                              ? 'border-transparent bg-[var(--accent)] text-[var(--accent-ink)]'
                              : 'border-[var(--border-strong)] text-transparent'
                          }`}
                        >
                          <Check size={11} strokeWidth={2.6} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default ModelPicker;
