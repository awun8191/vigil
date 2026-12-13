import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Pin,
  Eye,
  Code,
  Smartphone,
  Tablet,
  Monitor,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { Artifact, RunStepEvent } from '@/types';
import { buildThemedMicroAppSrcDoc } from '@/components/widgets/microAppTheme';
import { DocumentModal } from '@/components/ui/DocumentModal';
import { ScrollableRegion } from '@/components/ui/ScrollableRegion';
import { MarkdownContent } from './MarkdownContent';

export const PINNED_WIDGETS_STORAGE_KEY = 'vigil_pinned_widgets';

export interface PinnedWidget {
  id: string;
  artifactId: string | null;
  name: string;
  content: string;
  format: string;
  pinnedAt: string;
}

export function getPinnedWidgets(): PinnedWidget[] {
  try {
    const raw = localStorage.getItem(PINNED_WIDGETS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function savePinnedWidgets(widgets: PinnedWidget[]): void {
  try {
    localStorage.setItem(PINNED_WIDGETS_STORAGE_KEY, JSON.stringify(widgets));
    window.dispatchEvent(new Event('vigil:pinned-widgets-changed'));
  } catch {
    // ignore
  }
}

export function usePinnedWidgets() {
  const [widgets, setWidgets] = useState<PinnedWidget[]>(getPinnedWidgets);

  useEffect(() => {
    const handleUpdate = () => setWidgets(getPinnedWidgets());
    window.addEventListener('vigil:pinned-widgets-changed', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('vigil:pinned-widgets-changed', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  const pinWidget = (widget: PinnedWidget) => {
    const current = getPinnedWidgets().filter((w) => w.id !== widget.id);
    const updated = [widget, ...current];
    savePinnedWidgets(updated);
    setWidgets(updated);
  };

  const unpinWidget = (id: string) => {
    const updated = getPinnedWidgets().filter((w) => w.id !== id);
    savePinnedWidgets(updated);
    setWidgets(updated);
  };

  const isPinned = (id: string) => widgets.some((w) => w.id === id);

  return { widgets, pinWidget, unpinWidget, isPinned };
}

export interface DeliverableItem {
  id: string;
  artifactId: string | null;
  name: string;
  path: string;
  sizeBytes: number;
  sha256: string | null;
  preview: string | null;
  format: 'markdown' | 'pdf' | 'docx' | 'xlsx' | 'csv' | 'image' | 'html' | 'text';
  /** Optional local object URL used for instant preview before/without an artifact row. */
  localUrl?: string | null;
}

export function detectDeliverableFormat(name: string, rawFormat?: string | null): DeliverableItem['format'] {
  const ext = name.includes('.') ? (name.split('.').pop()?.toLowerCase() ?? '') : '';
  const fmt = (rawFormat ?? '').toLowerCase();
  if (ext === 'md' || ext === 'markdown' || fmt === 'markdown') return 'markdown';
  if (ext === 'pdf' || fmt === 'pdf') return 'pdf';
  if (ext === 'docx' || fmt === 'docx') return 'docx';
  if (ext === 'xlsx' || ext === 'xlsm' || fmt === 'xlsx') return 'xlsx';
  if (ext === 'csv' || fmt === 'csv') return 'csv';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico'].includes(ext) || fmt === 'image' || fmt === 'screenshot') {
    return 'image';
  }
  if (ext === 'html' || ext === 'htm' || fmt === 'html' || fmt === 'micro_app') return 'html';
  return 'text';
}

interface ParsedSheet {
  name: string;
  rows: string[][];
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseSpreadsheetPreview(text: string, format: 'xlsx' | 'csv'): ParsedSheet[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (format === 'xlsx' && trimmed.includes('[sheet:')) {
    const blocks = trimmed.split(/(?=\[sheet:\s*[^\]]+\])/g);
    const sheets: ParsedSheet[] = [];
    for (const block of blocks) {
      const lines = block.trim().split(/\r?\n/);
      if (lines.length === 0) continue;
      const headerMatch = /^\[sheet:\s*([^\]]+)\]$/.exec(lines[0]?.trim() ?? '');
      const sheetName = headerMatch?.[1]?.trim() || 'Sheet1';
      const bodyLines = headerMatch ? lines.slice(1) : lines;
      const rows = bodyLines
        .filter((l) => l.trim().length > 0 && !l.startsWith('... [truncated'))
        .map((l) => (l.includes('\t') ? l.split('\t') : parseCsvLine(l, ',')));
      if (rows.length > 0) {
        sheets.push({ name: sheetName, rows });
      }
    }
    if (sheets.length > 0) return sheets;
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const delimiter = lines[0]?.includes('\t') ? '\t' : ',';
  const rows = lines.map((l) =>
    delimiter === '\t' ? l.split('\t') : parseCsvLine(l, ','),
  );
  return rows.length > 0 ? [{ name: 'Sheet1', rows }] : [];
}

/**
 * Combines registered artifacts from `GET /artifacts/run/{run_id}` with tool step metadata
 * (`generate_document`, `deliver_file`) so `sha256` and inline previews are always available.
 */
export function buildDeliverables(
  artifacts: Artifact[],
  steps: RunStepEvent[],
): DeliverableItem[] {
  const stepMetaByPath = new Map<
    string,
    {
      name?: string;
      sha256?: string;
      sizeBytes?: number;
      format?: string;
      preview?: string;
      artifactId?: string;
    }
  >();

  // Browser screenshots belong to the live browser panel, not the file list.
  const browserToolNames = new Set([
    'browser_navigate',
    'browser_snapshot',
    'browser_click',
    'browser_type',
    'browser_scroll',
    'browser_press_key',
    'browser_cua_task',
  ]);
  const browserScreenshotPaths = new Set<string>();
  for (const step of steps) {
    if (!step || step.event_type !== 'tool_result') continue;
    if (!browserToolNames.has(String(step.payload.tool_name ?? ''))) continue;
    const res =
      typeof step.payload.result === 'object' && step.payload.result !== null
        ? (step.payload.result as Record<string, unknown>)
        : null;
    if (!res) continue;
    const content =
      typeof res.content === 'object' && res.content !== null
        ? (res.content as Record<string, unknown>)
        : {};
    const path =
      typeof content.path === 'string'
        ? content.path
        : typeof res.artifact_ref === 'string'
          ? res.artifact_ref
          : '';
    if (path) browserScreenshotPaths.add(path);
  }

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (!step) continue;
    if (step.event_type === 'tool_result') {
      const toolName = String(step.payload.tool_name ?? '');
      if (toolName !== 'generate_document' && toolName !== 'deliver_file') continue;
      const res =
        typeof step.payload.result === 'object' && step.payload.result !== null
          ? (step.payload.result as Record<string, unknown>)
          : null;
      if (!res || res.ok !== true) continue;
      const content =
        typeof res.content === 'object' && res.content !== null
          ? (res.content as Record<string, unknown>)
          : {};
      const path =
        typeof content.path === 'string'
          ? content.path
          : typeof res.artifact_ref === 'string'
            ? res.artifact_ref
            : '';
      if (!path) continue;
      const stepArtifactId =
        typeof res.artifact_id === 'string'
          ? res.artifact_id
          : typeof content.artifact_id === 'string'
            ? content.artifact_id
            : undefined;
      stepMetaByPath.set(path, {
        name: typeof content.name === 'string' ? content.name : undefined,
        sha256: typeof content.sha256 === 'string' ? content.sha256 : undefined,
        sizeBytes: typeof content.size_bytes === 'number' ? content.size_bytes : undefined,
        format: typeof content.format === 'string' ? content.format : undefined,
        artifactId: stepArtifactId,
      });
    } else if (step.event_type === 'tool_call') {
      const toolName = String(step.payload.tool_name ?? '');
      if (toolName !== 'generate_document') continue;
      const args =
        typeof step.payload.arguments === 'object' && step.payload.arguments !== null
          ? (step.payload.arguments as Record<string, unknown>)
          : {};
      const filename = typeof args.filename === 'string' ? args.filename : '';
      const bodyText = typeof args.content === 'string' ? args.content : '';
      if (filename && bodyText) {
        stepMetaByPath.set(`name:${filename}`, {
          name: filename,
          preview: bodyText,
          format: typeof args.format === 'string' ? args.format : undefined,
        });
      }
    }
  }

  const items: DeliverableItem[] = [];
  const seenPaths = new Set<string>();

  for (const art of artifacts) {
    seenPaths.add(art.path);
    if (browserScreenshotPaths.has(art.path)) continue;
    const baseName = art.path.split('/').pop() ?? art.path;
    const stepMeta = stepMetaByPath.get(art.path) ?? stepMetaByPath.get(`name:${baseName}`);
    if (art.kind === 'attachment' && !stepMeta) continue;
    const name = stepMeta?.name ?? baseName;
    const format = detectDeliverableFormat(name, stepMeta?.format);
    items.push({
      id: art.id,
      artifactId: art.id,
      name,
      path: art.path,
      sizeBytes: art.size_bytes || stepMeta?.sizeBytes || 0,
      sha256: stepMeta?.sha256 ?? null,
      preview: art.preview ?? stepMeta?.preview ?? null,
      format,
    });
  }

  for (const [pathKey, meta] of stepMetaByPath.entries()) {
    if (pathKey.startsWith('name:') || seenPaths.has(pathKey)) continue;
    const baseName = meta.name ?? pathKey.split('/').pop() ?? pathKey;
    const nameMeta = stepMetaByPath.get(`name:${baseName}`);
    const format = detectDeliverableFormat(baseName, meta.format ?? nameMeta?.format);
    // When the backend has already registered the row, the step carries its id.
    // Use it as the stable key so the ?artifact= URL survives the live to saved transition.
    const linkedId = meta.artifactId ?? nameMeta?.artifactId ?? null;
    items.push({
      id: linkedId ?? `step-${pathKey}`,
      artifactId: linkedId,
      name: baseName,
      path: pathKey,
      sizeBytes: meta.sizeBytes ?? 0,
      sha256: meta.sha256 ?? null,
      preview: meta.preview ?? nameMeta?.preview ?? null,
      format,
    });
  }

  return items;
}

function FormatIcon({
  format,
  className = 'text-[var(--text-muted)]',
}: {
  format: DeliverableItem['format'];
  className?: string;
}) {
  switch (format) {
    case 'xlsx':
    case 'csv':
      return <FileSpreadsheet size={16} strokeWidth={1.7} className={`shrink-0 ${className}`} />;
    case 'image':
      return <ImageIcon size={16} strokeWidth={1.7} className={`shrink-0 ${className}`} />;
    case 'html':
      return <FileCode2 size={16} strokeWidth={1.7} className={`shrink-0 ${className}`} />;
    case 'pdf':
    case 'docx':
    default:
      return <FileText size={16} strokeWidth={1.7} className={`shrink-0 ${className}`} />;
  }
}

function ViewerIconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)] active:scale-95"
    >
      {children}
    </button>
  );
}

function ViewerSegment({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11px] font-medium transition-colors ${
        active
          ? 'bg-[var(--hark-card-fg)] text-[var(--hark-card-bg)]'
          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
      }`}
    >
      {children}
    </button>
  );
}

export function ArtifactCard({
  item,
  compact = false,
  variant = 'deliverable',
}: {
  item: DeliverableItem;
  compact?: boolean;
  variant?: 'deliverable' | 'attachment';
}) {
  const viewerKey = item.artifactId ?? item.id;
  const [searchParams, setSearchParams] = useSearchParams();
  const rawParam = searchParams.get('artifact');
  const modalOpen =
    rawParam !== null && (rawParam === viewerKey || rawParam === item.id || rawParam === item.path);
  const openViewer = () => {
    const next = new URLSearchParams(searchParams);
    next.set('artifact', viewerKey);
    setSearchParams(next, { preventScrollReset: true });
  };
  const closeViewer = () => {
    const next = new URLSearchParams(searchParams);
    if (next.get('artifact') === viewerKey) {
      next.delete('artifact');
      setSearchParams(next, { preventScrollReset: true });
    }
  };
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [fullText, setFullText] = useState<string | null>(item.preview);
  const [loadingBlob, setLoadingBlob] = useState(false);
  const [activeSheet, setActiveSheet] = useState(0);
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [viewportWidth, setViewportWidth] = useState<'375px' | '768px' | '100%'>('100%');

  const { pinWidget, unpinWidget, isPinned } = usePinnedWidgets();
  const pinned = isPinned(item.id);

  const handleTogglePin = () => {
    if (pinned) {
      unpinWidget(item.id);
    } else {
      pinWidget({
        id: item.id,
        artifactId: item.artifactId,
        name: item.name,
        content: fullText ?? item.preview ?? '',
        format: item.format,
        pinnedAt: new Date().toISOString(),
      });
    }
  };

  const pinButton = (
    <ViewerIconButton
      label={pinned ? `Unpin ${item.name}` : `Pin ${item.name} to home`}
      onClick={handleTogglePin}
    >
      <Pin size={15} strokeWidth={1.7} className={pinned ? 'fill-current text-[var(--text)]' : ''} />
    </ViewerIconButton>
  );

  const needsBlobForInline = item.format === 'image' || item.format === 'pdf';
  const isTextFormat =
    item.format === 'markdown' ||
    item.format === 'csv' ||
    item.format === 'text' ||
    item.format === 'html' ||
    item.format === 'docx' ||
    item.format === 'xlsx';

  const effectiveBlobUrl = blobUrl ?? item.localUrl ?? null;

  useEffect(() => {
    if (!item.artifactId) {
      if (isTextFormat && item.localUrl && !fullText) {
        let active = true;
        void fetch(item.localUrl)
          .then((r) => r.text())
          .then((text) => {
            if (active && text) setFullText(text);
          })
          .catch(() => undefined);
        return () => {
          active = false;
        };
      }
      return;
    }
    const artifactId = item.artifactId;
    let active = true;
    let createdUrl: string | null = null;
    setLoadingBlob(true);

    void (async () => {
      try {
        if (needsBlobForInline) {
          const blob = await api.downloadArtifactBlob(artifactId);
          if (!active) return;
          createdUrl = URL.createObjectURL(blob);
          setBlobUrl(createdUrl);
        }
        if (isTextFormat) {
          const text = await api.getArtifactText(artifactId);
          if (active && text) setFullText(text);
        }
      } catch {
        // Keep the registered preview when the file is unreachable
      } finally {
        if (active) setLoadingBlob(false);
      }
    })();

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [item.artifactId, item.localUrl, item.format, needsBlobForInline, isTextFormat]);

  const handleDownload = async () => {
    try {
      let url = effectiveBlobUrl;
      let revokeAfter = false;
      if (!url) {
        if (item.artifactId) {
          const blob = await api.downloadArtifactBlob(item.artifactId);
          url = URL.createObjectURL(blob);
          revokeAfter = true;
        } else if (fullText) {
          const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' });
          url = URL.createObjectURL(blob);
          revokeAfter = true;
        }
      }
      if (!url) return;
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (revokeAfter) setTimeout(() => URL.revokeObjectURL(url as string), 1500);
    } catch {
      // Ignore download failure
    }
  };

  const sheets = useMemo(() => {
    if (item.format !== 'xlsx' && item.format !== 'csv') return [];
    return parseSpreadsheetPreview(fullText ?? item.preview ?? '', item.format);
  }, [item.format, fullText, item.preview]);

  const currentSheet = sheets[activeSheet] ?? sheets[0];
  const documentText = fullText ?? item.preview ?? '';

  const documentParagraphs = useMemo(() => {
    if (item.format !== 'docx') return [];
    return documentText
      .split(/\n{2,}/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean);
  }, [item.format, documentText]);

  return (
    <>
      {variant === 'attachment' ? (
        item.format === 'image' ? (
          <button
            type="button"
            onClick={openViewer}
            aria-label={`Open ${item.name}`}
            className="group relative block max-w-[260px] cursor-pointer overflow-hidden rounded-[20px] shadow-sm transition-transform hover:scale-[1.01] active:scale-[0.98]"
          >
            {effectiveBlobUrl ? (
              <img
                src={effectiveBlobUrl}
                alt={item.name}
                className="max-h-[220px] w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
              />
            ) : (
              <div className="hark-card flex h-28 w-44 items-center justify-center rounded-[20px] text-[12px] text-[var(--text-muted)]">
                {loadingBlob ? 'Loading image...' : item.name}
              </div>
            )}
          </button>
        ) : (
          <button
            type="button"
            onClick={openViewer}
            aria-label={`Open ${item.name}`}
            className="inline-flex h-[52px] max-w-[280px] cursor-pointer items-center gap-3 rounded-[22px] bg-[var(--btn-primary-bg)] px-4 text-left text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-[1.01] active:scale-[0.98]"
          >
            <FormatIcon format={item.format} className="text-current opacity-85" />
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">
              {item.name}
            </span>
          </button>
        )
      ) : !compact && item.format !== 'html' ? (
        item.format === 'image' ? (
          <button
            type="button"
            onClick={openViewer}
            aria-label={`Open ${item.name}`}
            className="group my-2 block max-w-[280px] cursor-pointer overflow-hidden rounded-[20px] shadow-sm transition-transform hover:scale-[1.01] active:scale-[0.98]"
          >
            {effectiveBlobUrl ? (
              <img
                src={effectiveBlobUrl}
                alt={item.name}
                className="max-h-[260px] w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
              />
            ) : (
              <div className="hark-card flex h-28 w-44 items-center justify-center rounded-[20px] text-[12px] text-[var(--text-muted)]">
                {loadingBlob ? 'Loading image...' : item.name}
              </div>
            )}
          </button>
        ) : (
          <div className="my-2">
            <button
              type="button"
              onClick={openViewer}
              aria-label={`Open ${item.name}`}
              className="inline-flex h-[52px] max-w-full cursor-pointer items-center gap-3 rounded-[22px] bg-[var(--btn-primary-bg)] px-4 text-left text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-[1.01] active:scale-[0.98]"
            >
              <FormatIcon format={item.format} className="text-current opacity-85" />
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">
                {item.name}
              </span>
            </button>
          </div>
        )
      ) : (
      <div className="my-2.5 w-full min-w-0 max-w-full overflow-hidden rounded-squircle-md border border-[var(--border)] bg-[var(--hark-card-bg)]">
        <div className="flex items-center gap-1 pl-3.5 pr-2 py-2">
          <button
            type="button"
            onClick={openViewer}
            aria-label={`Open ${item.name}`}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-1 text-left"
          >
            <FormatIcon format={item.format} />
            <span className="truncate text-[13px] font-medium text-[var(--text)]">{item.name}</span>
          </button>
          {pinButton}
          <ViewerIconButton label={`Download ${item.name}`} onClick={handleDownload}>
            <Download size={15} strokeWidth={1.7} />
          </ViewerIconButton>
        </div>
        {compact ? null : (
          <div className="px-3.5 pb-3.5">
            {item.format === 'image' ? (
              <div className="flex flex-col items-center justify-center overflow-hidden rounded-[8px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_2%,transparent)] p-2">
                {effectiveBlobUrl ? (
                  <button
                    type="button"
                    onClick={openViewer}
                    className="group/img relative block max-h-[340px] cursor-zoom-in overflow-hidden rounded-[6px]"
                  >
                    <img
                      src={effectiveBlobUrl}
                      alt={item.name}
                      className="max-h-[320px] w-auto max-w-full object-contain transition-transform duration-200 group-hover/img:scale-[1.01]"
                    />
                  </button>
                ) : (
                  <div className="flex h-32 w-full items-center justify-center text-[12px] text-[var(--text-muted)]">
                    {loadingBlob ? 'Loading image preview...' : 'Image ready for download'}
                  </div>
                )}
              </div>
            ) : item.format === 'pdf' ? (
              <div className="overflow-hidden rounded-[8px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--text)_2%,transparent)]">
                {effectiveBlobUrl ? (
                  <iframe
                    src={effectiveBlobUrl}
                    title={item.name}
                    className="h-[340px] w-full border-0"
                  />
                ) : item.preview ? (
                  <ScrollableRegion
                    as="pre"
                    label={`${item.name} preview`}
                    className="scroll-soft max-h-48 overflow-y-auto whitespace-pre-wrap p-3 font-mono text-[12px] leading-[1.6] text-[var(--text-muted)]"
                  >
                    {item.preview}
                  </ScrollableRegion>
                ) : (
                  <div className="flex h-28 items-center justify-center text-[12px] text-[var(--text-muted)]">
                    {loadingBlob ? 'Loading PDF preview...' : 'PDF document ready'}
                  </div>
                )}
              </div>
            ) : item.format === 'xlsx' || item.format === 'csv' ? (
              <div className="space-y-2">
                {sheets.length > 1 ? (
                  <div className="flex flex-wrap gap-1 border-b border-[var(--border)] pb-2">
                    {sheets.map((sheet, idx) => (
                      <button
                        key={sheet.name}
                        type="button"
                        onClick={() => setActiveSheet(idx)}
                        className={`cursor-pointer rounded-[6px] px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                          idx === activeSheet
                            ? 'bg-[var(--text)] text-[var(--bg)]'
                            : 'text-[var(--text-muted)] hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)]'
                        }`}
                      >
                        {sheet.name}
                      </button>
                    ))}
                  </div>
                ) : null}

                {currentSheet && currentSheet.rows.length > 0 ? (
                  <ScrollableRegion
                    label={`${item.name} spreadsheet preview`}
                    className="scroll-soft max-h-[280px] overflow-auto rounded-[8px] border border-[var(--border)]"
                  >
                    <table className="w-full border-collapse text-left font-mono text-[12px]">
                      <thead className="sticky top-0 bg-[color-mix(in_srgb,var(--surface-solid)_95%,transparent)] text-[var(--text)] shadow-xs">
                        <tr>
                          {(currentSheet.rows[0] ?? []).map((cell, cIdx) => (
                            <th
                              key={cIdx}
                              className="border-b border-r border-[var(--border)] last:border-r-0 px-3 py-1.5 font-semibold whitespace-nowrap"
                            >
                              {cell || `Col ${cIdx + 1}`}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {currentSheet.rows.slice(1, 21).map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className="hover:bg-[color-mix(in_srgb,var(--text)_4%,transparent)]"
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="border-r border-[var(--border)] last:border-r-0 px-3 py-1.5 whitespace-nowrap text-[var(--text-muted)]"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ScrollableRegion>
                ) : (
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Spreadsheet ready for download.
                  </p>
                )}
              </div>
            ) : item.format === 'html' ? (
              <div className="overflow-hidden rounded-[10px] bg-[var(--surface-solid)]">
                <iframe
                  sandbox="allow-scripts"
                  srcDoc={buildThemedMicroAppSrcDoc(documentText)}
                  title={item.name}
                  className="block h-[280px] w-full border-0 bg-[var(--surface-solid)]"
                />
              </div>
            ) : (
              /* Markdown, DOCX, or Plain Text */
              <div className="space-y-2.5">
                <div className="relative max-h-72 w-full overflow-hidden text-left">
                  {item.format === 'markdown' ? (
                    <MarkdownContent
                      content={fullText ?? item.preview ?? '*Document ready.*'}
                      className="text-[13px]"
                    />
                  ) : (
                    <pre className="whitespace-pre-wrap font-mono text-[12px] leading-[1.6] text-[var(--text-muted)]">
                      {fullText ?? item.preview ?? 'Document ready.'}
                    </pre>
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--hark-card-bg)] to-transparent"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={openViewer}
                    aria-label={`Open full document: ${item.name}`}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--panel-inset-strong)] px-3 py-1 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--card-hover)]"
                  >
                    Open full document
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      )}

      <DocumentModal
        open={modalOpen}
        onClose={closeViewer}
        ariaLabel={item.name}
        title={item.name}
        action={
          <button
            type="button"
            onClick={handleDownload}
            aria-label={`Download ${item.name}`}
            className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[13.5px] font-semibold text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-[1.02] active:scale-95"
          >
            <Download size={15} strokeWidth={1.85} />
            <span>Download</span>
          </button>
        }
      >
        {item.format === 'image' ? (
              <div className="flex min-h-0 flex-1 items-center justify-center">
                {effectiveBlobUrl ? (
                  <img
                    src={effectiveBlobUrl}
                    alt={item.name}
                    className="max-h-full max-w-full rounded-[22px] object-contain"
                  />
                ) : (
                  <span className="text-[13px] text-white/70">
                    {loadingBlob ? 'Loading image...' : 'Image preview unavailable.'}
                  </span>
                )}
              </div>
            ) : (
            <div className="hark-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-[24px] bg-[var(--surface-solid)]">

            {/* Toolbar only for interactive HTML micro-apps */}
            {item.format === 'html' ? (
              <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] px-4">
                <div className="flex items-center gap-0.5 rounded-[9px] bg-[color-mix(in_srgb,var(--text)_7%,transparent)] p-0.5">
                  <ViewerSegment
                    active={viewMode === 'preview'}
                    onClick={() => setViewMode('preview')}
                  >
                    <Eye size={12} strokeWidth={1.8} />
                    Preview
                  </ViewerSegment>
                  <ViewerSegment active={viewMode === 'code'} onClick={() => setViewMode('code')}>
                    <Code size={12} strokeWidth={1.8} />
                    Code
                  </ViewerSegment>
                </div>

                {viewMode === 'preview' ? (
                  <div className="flex items-center gap-0.5 rounded-[9px] bg-[color-mix(in_srgb,var(--text)_7%,transparent)] p-0.5">
                    <ViewerSegment
                      active={viewportWidth === '375px'}
                      onClick={() => setViewportWidth('375px')}
                    >
                      <Smartphone size={12} strokeWidth={1.8} />
                      375
                    </ViewerSegment>
                    <ViewerSegment
                      active={viewportWidth === '768px'}
                      onClick={() => setViewportWidth('768px')}
                    >
                      <Tablet size={12} strokeWidth={1.8} />
                      768
                    </ViewerSegment>
                    <ViewerSegment
                      active={viewportWidth === '100%'}
                      onClick={() => setViewportWidth('100%')}
                    >
                      <Monitor size={12} strokeWidth={1.8} />
                      Full
                    </ViewerSegment>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Viewer body */}
            <div className="min-h-0 flex-1 overflow-hidden">
              {item.format === 'html' ? (
                viewMode === 'preview' ? (
                  <div className="scroll-soft h-full overflow-auto bg-[var(--surface-solid)]">
                    <iframe
                      sandbox="allow-scripts"
                      srcDoc={buildThemedMicroAppSrcDoc(documentText)}
                      title={item.name}
                      style={{ width: viewportWidth }}
                      className="mx-auto block h-full border-0 bg-[var(--surface-solid)]"
                    />
                  </div>
                ) : (
                  <ScrollableRegion
                    as="pre"
                    label={`${item.name} HTML source`}
                    className="scroll-soft h-full overflow-auto whitespace-pre px-5 py-4 font-mono text-[12.5px] leading-[1.72] text-[var(--text)]"
                  >
                    {documentText || 'No HTML content available.'}
                  </ScrollableRegion>
                )
              ) : item.format === 'pdf' ? (
                effectiveBlobUrl ? (
                  <iframe
                    src={`${effectiveBlobUrl}#toolbar=0&navpanes=0`}
                    title={item.name}
                    className="h-full w-full border-0 bg-[var(--surface-solid)]"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-[13px] text-[var(--text-muted)]">
                    {loadingBlob ? 'Loading document...' : 'PDF preview unavailable.'}
                  </div>
                )
              ) : item.format === 'xlsx' || item.format === 'csv' ? (
                <div className="flex h-full flex-col">
                  {sheets.length > 1 ? (
                    <div className="scroll-soft flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--border)] px-4 py-2">
                      {sheets.map((sheet, idx) => (
                        <button
                          key={sheet.name}
                          type="button"
                          onClick={() => setActiveSheet(idx)}
                          className={`shrink-0 cursor-pointer rounded-[7px] px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                            idx === activeSheet
                              ? 'bg-[var(--hark-card-fg)] text-[var(--hark-card-bg)]'
                              : 'text-[var(--text-muted)] hover:bg-[color-mix(in_srgb,var(--text)_7%,transparent)] hover:text-[var(--text)]'
                          }`}
                        >
                          {sheet.name}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <ScrollableRegion
                    label={`${item.name} spreadsheet`}
                    className="scroll-soft min-h-0 flex-1 overflow-auto"
                  >
                    {currentSheet && currentSheet.rows.length > 0 ? (
                      <table className="w-full border-collapse text-left text-[12.5px]">
                        <thead className="sticky top-0 z-10 bg-[var(--hark-card-bg)]">
                          <tr>
                            {(currentSheet.rows[0] ?? []).map((cell, cIdx) => (
                              <th
                                key={cIdx}
                                className="border-b border-[var(--border)] px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.04em] whitespace-nowrap text-[var(--text-muted)]"
                              >
                                {cell || `Col ${cIdx + 1}`}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {currentSheet.rows.slice(1, 401).map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className="border-b border-[var(--border)] last:border-0 hover:bg-[color-mix(in_srgb,var(--text)_4%,transparent)]"
                            >
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="px-4 py-2 font-mono tabular-nums whitespace-nowrap text-[var(--text)]"
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="px-4 py-6 text-[13px] text-[var(--text-muted)]">
                        {loadingBlob ? 'Loading table...' : 'No rows to display.'}
                      </p>
                    )}
                  </ScrollableRegion>
                </div>
              ) : (
                <ScrollableRegion
                  label={`${item.name} document`}
                  className="scroll-soft h-full overflow-y-auto"
                >
                  <article className="mx-auto w-full max-w-[72ch] px-6 py-9 sm:px-10">
                    {item.format === 'markdown' ? (
                      <MarkdownContent content={documentText} />
                    ) : item.format === 'docx' ? (
                      documentParagraphs.length > 0 ? (
                        <div className="space-y-4 text-[14.5px] leading-[1.75] text-[var(--text)]">
                          {documentParagraphs.map((paragraph, idx) => (
                            <p key={idx} className="whitespace-pre-wrap">
                              {paragraph}
                            </p>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[13px] text-[var(--text-muted)]">
                          {loadingBlob ? 'Loading document...' : 'Document preview unavailable.'}
                        </p>
                      )
                    ) : (
                      <pre className="whitespace-pre-wrap font-mono text-[13px] leading-[1.75] text-[var(--text)]">
                        {documentText || 'No text preview available.'}
                      </pre>
                    )}
                  </article>
                </ScrollableRegion>
              )}
            </div>
            </div>
            )}
      </DocumentModal>
    </>
  );
}

export default ArtifactCard;
