import {
  ArrowUp,
  Check,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  Plus,
  Square,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { memo, useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent } from 'react';
import { DocumentModal } from '@/components/ui/DocumentModal';
import { HandoffBeam, type BeamPhase } from '@/components/ui/handoff-beam';
import { API_BASE, getEffectiveBearerToken } from '@/lib/api';

const spring = { type: 'spring' as const, stiffness: 400, damping: 30 };

interface PendingFile {
  id: string;
  file: File;
  isImage: boolean;
  previewUrl: string | null;
}

function FileChipIcon({ name, mimeType }: { name: string; mimeType: string }) {
  const ext = name.includes('.') ? (name.split('.').pop()?.toLowerCase() ?? '') : '';
  if (mimeType.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) {
    return <ImageIcon size={17} strokeWidth={1.65} className="shrink-0 text-[var(--text-muted)]" />;
  }
  if (['xlsx', 'xlsm', 'csv', 'tsv'].includes(ext)) {
    return <FileSpreadsheet size={17} strokeWidth={1.65} className="shrink-0 text-[var(--text-muted)]" />;
  }
  if (['html', 'htm', 'json', 'yaml', 'yml', 'py', 'ts', 'tsx', 'js', 'sh', 'sql'].includes(ext)) {
    return <FileCode2 size={17} strokeWidth={1.65} className="shrink-0 text-[var(--text-muted)]" />;
  }
  if (['pdf', 'docx', 'pptx', 'md', 'txt'].includes(ext)) {
    return <FileText size={17} strokeWidth={1.65} className="shrink-0 text-[var(--text-muted)]" />;
  }
  return <Paperclip size={16} strokeWidth={1.6} className="shrink-0 text-[var(--text-muted)]" />;
}

const BAR_COUNT = 22;

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Live level bars driven by the Web Audio AnalyserNode while recording. */
function VoiceWaveform({ analyser }: { analyser: AnalyserNode | null }) {
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.18));

  useEffect(() => {
    if (!analyser) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const bins = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;
    let lastDraw = 0;

    const tick = (now: number) => {
      raf = window.requestAnimationFrame(tick);
      if (now - lastDraw < 34) return;
      lastDraw = now;

      analyser.getByteFrequencyData(bins);
      const next: number[] = [];
      const center = (BAR_COUNT - 1) / 2;
      for (let i = 0; i < BAR_COUNT; i++) {
        // Focus on speech frequencies (bins 2..36) and gently taper edges.
        const binIndex = 2 + Math.floor((i / BAR_COUNT) * 32);
        const raw = (bins[binIndex] ?? 0) / 255;
        const envelope = 1 - Math.abs(i - center) / (center + 2) * 0.45;
        next.push(Math.min(1, Math.max(0.14, raw * 1.35 * envelope)));
      }
      setLevels(next);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [analyser]);

  return (
    <div
      aria-hidden="true"
      className="flex h-6 flex-1 items-center justify-center gap-[3px] overflow-hidden px-1"
    >
      {levels.map((lvl, idx) => (
        <span
          key={idx}
          className="w-[2.5px] rounded-full bg-[var(--accent)] transition-[height,opacity] duration-75"
          style={{
            height: `${Math.round(4 + lvl * 16)}px`,
            opacity: 0.4 + lvl * 0.6,
          }}
        />
      ))}
    </div>
  );
}

/**
 * Centre, edge, thinking, listening edge, speaking edge. The beam renders in mono so the composer
 * stays black and white in either theme.
 */

interface Props {
  onSend: (text: string, files?: File[]) => void;
  onSteer?: (text: string) => void;
  steerNotice?: string | null;
  onStop?: () => void;
  streaming?: boolean;
  busy?: boolean;
  /** True once the assistant has emitted at least one token, which separates thinking from speaking. */
  hasReplyTokens?: boolean;
  disabled?: boolean;
  seed?: string;
  onSeedConsumed?: () => void;
  className?: string;
}

export const InputPill = memo(function InputPill({
  onSend,
  onSteer,
  steerNotice = null,
  onStop = () => {},
  streaming,
  busy,
  hasReplyTokens = false,
  disabled = false,
  seed,
  onSeedConsumed,
  className = '',
}: Props) {
  const isStreaming = streaming ?? busy ?? false;
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<PendingFile | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);

  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<PendingFile[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  useEffect(() => {
    return () => {
      for (const item of filesRef.current) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const addFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;
    setFiles((prev) => {
      const next = [...prev];
      for (const file of incoming) {
        const isDuplicate = next.some(
          (item) =>
            item.file.name === file.name &&
            item.file.size === file.size &&
            item.file.lastModified === file.lastModified,
        );
        if (isDuplicate) continue;
        const ext = file.name.includes('.') ? (file.name.split('.').pop()?.toLowerCase() ?? '') : '';
        const isImage =
          file.type.startsWith('image/') ||
          ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext);
        const previewUrl =
          typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null;
        next.push({
          id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          isImage,
          previewUrl,
        });
      }
      return next;
    });
  };

  const removeFile = (id: string) => {
    setFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const clearAllFiles = () => {
    setFiles((prev) => {
      for (const item of prev) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      return [];
    });
  };

  useEffect(() => {
    if (!seed) return;
    setDraft(seed);
    onSeedConsumed?.();
    areaRef.current?.focus();
  }, [seed, onSeedConsumed]);

  // Auto-expand the textarea up to a comfortable ceiling.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  // Microphone hardware must never outlive the component.
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // cleanup
        }
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      void ctxRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!recording) {
      setElapsedSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  const releaseCapture = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    void ctxRef.current?.close();
    ctxRef.current = null;
    setAnalyser(null);
  };

  const transcribeAudio = async (audioBlob: Blob) => {
    setTranscribing(true);
    try {
      setNotice(null);
      const formData = new FormData();
      formData.append('file', audioBlob, 'recording.webm');

      const headers: Record<string, string> = {};
      const token = getEffectiveBearerToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch(`${API_BASE}/voice/transcribe`, {
        method: 'POST',
        headers,
        body: formData,
      });

      const data = (await res.json().catch(() => null)) as {
        text?: string;
        mock?: boolean;
        message?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.message ?? `Transcription failed (${res.status})`);
      }

      const transcribedText = data?.text?.trim();
      if (transcribedText) {
        setDraft((prev) => (prev ? `${prev.trim()} ${transcribedText}` : transcribedText));
        setNotice(
          data?.mock
            ? 'Simulated transcript — connect a voice provider in Settings for real speech.'
            : null,
        );
        areaRef.current?.focus();
      } else {
        setNotice('No speech recognized.');
      }
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Voice transcription failed. You can type your message instead.',
      );
    } finally {
      setTranscribing(false);
    }
  };

  const startCapture = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setNotice('This browser exposes no microphone to the page.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const ctx = new AudioContext();
      ctxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const node = ctx.createAnalyser();
      node.fftSize = 1024;
      node.smoothingTimeConstant = 0.65;
      source.connect(node);

      setAnalyser(node);

      chunksRef.current = [];
      if (typeof MediaRecorder !== 'undefined') {
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            chunksRef.current.push(event.data);
          }
        };
        recorder.start(100);
        mediaRecorderRef.current = recorder;
      }

      setRecording(true);
      setNotice(null);
    } catch {
      setNotice('Microphone permission was declined, so nothing is being captured.');
    }
  };

  const stopCapture = () => {
    setRecording(false);
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        const chunks = chunksRef.current;
        if (chunks.length > 0) {
          const audioBlob = new Blob(chunks, { type: 'audio/webm' });
          void transcribeAudio(audioBlob);
        }
      };
      try {
        recorder.stop();
      } catch {
        // Fallback
      }
    }
    mediaRecorderRef.current = null;
    releaseCapture();
  };

  const cancelCapture = () => {
    setRecording(false);
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      recorder.onstop = null;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Fallback
        }
      }
    }
    chunksRef.current = [];
    mediaRecorderRef.current = null;
    releaseCapture();
  };

  const toggleRecording = () => {
    if (transcribing) return;
    if (recording) {
      stopCapture();
      return;
    }
    setNotice(null);
    void startCapture();
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const pastedFiles: File[] = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      addFiles(pastedFiles);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragActive(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    setDragActive(false);
    addFiles(Array.from(e.dataTransfer.files));
  };

  const canSteerNow = isStreaming && Boolean(onSteer) && draft.trim().length > 0 && !disabled;
  const canSend = (draft.trim().length > 0 || files.length > 0) && !isStreaming && !disabled;

  const submit = () => {
    if (canSteerNow && onSteer) {
      onSteer(draft.trim());
      setDraft('');
      setNotice('Steering queued');
      window.setTimeout(() => setNotice(null), 2500);
      return;
    }
    if (!canSend) return;
    const rawFiles = files.map((item) => item.file);
    onSend(draft, rawFiles.length > 0 ? rawFiles : undefined);
    setDraft('');
    clearAllFiles();
    setNotice(null);
  };

  const phase: BeamPhase = recording
    ? 'listening'
    : isStreaming
      ? hasReplyTokens
        ? 'speaking'
        : 'thinking'
      : 'idle';

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative w-full max-w-2xl mx-auto z-40 ${className}`}
    >
      <div className="w-full">
        <AnimatePresence>
          {files.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={spring}
              className="mb-2.5 flex flex-wrap items-end gap-2.5 px-1"
            >
              {files.map((item) =>
                item.isImage && item.previewUrl ? (
                  <div
                    key={item.id}
                    className="hark-card group relative h-[96px] w-[96px] overflow-hidden rounded-[20px]"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      aria-label={`Preview ${item.file.name}`}
                      className="block h-full w-full cursor-pointer"
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${item.file.name}`}
                      onClick={() => removeFile(item.id)}
                      className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm transition-colors hover:bg-black/80 active:scale-95"
                    >
                      <X size={12} strokeWidth={2} />
                    </button>
                  </div>
                ) : (
                  <div
                    key={item.id}
                    className="hark-card relative inline-flex max-w-[260px] items-center rounded-[20px] text-[13.5px] text-[var(--text)]"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      aria-label={`Preview ${item.file.name}`}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3.5 pl-4 pr-10 text-left"
                    >
                      <FileChipIcon name={item.file.name} mimeType={item.file.type} />
                      <span className="truncate font-medium text-[var(--text)]">{item.file.name}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${item.file.name}`}
                      onClick={() => removeFile(item.id)}
                      className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text)_14%,transparent)] text-[var(--text)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_24%,transparent)] active:scale-95"
                    >
                      <X size={12} strokeWidth={2} />
                    </button>
                  </div>
                ),
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {dragActive ? (
          <p role="status" className="mb-2 px-3 text-[12px] font-medium text-[var(--text)]">
            Drop files here to attach them to your message
          </p>
        ) : (steerNotice || notice) ? (
          <p role="status" className="mb-2 px-3 text-[12px] text-[var(--text-muted)]">
            {steerNotice || notice}
          </p>
        ) : null}

        <HandoffBeam
          phase={phase}
          analyser={recording ? analyser : null}
          palette="mono"
          radius={28}
          className={`composer-black ${dragActive ? 'ring-2 ring-[var(--text)]/40' : ''}`}
          phaseLabels={{
            idle: 'Ready',
            listening: 'Listening',
            thinking: 'Vigil is thinking',
            speaking: 'Vigil is replying',
          }}
        >
          <div className="flex items-end gap-1.5 py-2 pl-4 pr-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const selected = Array.from(e.target.files ?? []);
                addFiles(selected);
                e.target.value = '';
              }}
            />

            {recording ? (
              <div className="flex min-h-10 w-full items-center gap-2.5">
                <div className="flex shrink-0 items-center gap-2 rounded-full bg-[var(--panel-inset-strong)] px-3 py-1.5">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--accent)] opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--accent)]" />
                  </span>
                  <span className="font-mono text-[12px] font-medium tabular text-[var(--text)]">
                    {formatElapsed(elapsedSeconds)}
                  </span>
                </div>

                <VoiceWaveform analyser={analyser} />

                <button
                  type="button"
                  aria-label="Discard recording"
                  onClick={cancelCapture}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--panel-inset)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] active:scale-95"
                >
                  <X size={16} strokeWidth={1.85} />
                </button>

                <button
                  type="button"
                  aria-label="Transcribe voice"
                  onClick={stopCapture}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-semibold text-[var(--btn-primary-ink)] transition-transform active:scale-95"
                >
                  <Check size={14} strokeWidth={2.4} />
                  <span>Done</span>
                </button>
              </div>
            ) : (
              <>
                <div className="flex min-h-10 flex-1 items-center">
                  {transcribing ? (
                    <div className="flex items-center gap-2.5 px-1 text-[13px] font-medium text-[var(--text-secondary)]">
                      <Loader2 size={15} className="animate-spin text-[var(--accent)]" />
                      <span>Transcribing voice…</span>
                    </div>
                  ) : (
                    <>
                      <label htmlFor="vigil-composer" className="sr-only">
                        Message Vigil
                      </label>
                      <textarea
                        id="vigil-composer"
                        ref={areaRef}
                        rows={1}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onPaste={handlePaste}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            submit();
                          }
                        }}
                        placeholder={
                          files.length > 0
                            ? 'Add a message about your attached file(s)...'
                            : isStreaming && onSteer
                              ? 'Steer Vigil mid-run...'
                              : 'Message Vigil'
                        }
                        disabled={disabled}
                        className="max-h-[160px] w-full resize-none bg-transparent py-1.5 text-[14.5px] leading-relaxed text-[var(--text)] outline-none placeholder:text-[color-mix(in_srgb,var(--text)_48%,transparent)] disabled:opacity-60"
                      />
                    </>
                  )}
                </div>

                <button
                  type="button"
                  aria-label="Attach a file"
                  onClick={() => fileRef.current?.click()}
                  disabled={disabled || transcribing}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)] active:scale-95 disabled:opacity-40"
                >
                  <Plus size={18} strokeWidth={1.6} />
                </button>

                <button
                  type="button"
                  aria-label="Record voice"
                  aria-pressed={recording}
                  onClick={toggleRecording}
                  disabled={disabled || transcribing}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)] active:scale-95 disabled:opacity-40"
                >
                  <Mic size={17} strokeWidth={1.6} />
                </button>

                {canSteerNow ? (
                  <button
                    type="button"
                    aria-label="Send steering instruction"
                    onClick={submit}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform duration-200 ease-spring active:scale-95"
                    style={{
                      background: 'var(--btn-primary-bg)',
                      color: 'var(--btn-primary-ink)',
                    }}
                  >
                    <ArrowUp size={17} strokeWidth={1.85} />
                  </button>
                ) : null}

                <button
                  type="button"
                  aria-label={isStreaming ? 'Stop generating' : 'Send'}
                  disabled={(!isStreaming && !canSend) || transcribing}
                  onClick={isStreaming ? () => onStop?.() : submit}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform duration-200 ease-spring active:scale-95 disabled:opacity-45"
                  style={
                    isStreaming
                      ? {
                          background: 'var(--btn-primary-bg)',
                          color: 'var(--btn-primary-ink)',
                        }
                      : canSend
                        ? {
                            background: 'var(--btn-primary-bg)',
                            color: 'var(--btn-primary-ink)',
                          }
                        : {
                            background: 'color-mix(in srgb, var(--text) 8%, transparent)',
                            color: 'var(--text-muted)',
                          }
                  }
                >
                  {isStreaming ? (
                    <Square size={14} strokeWidth={2} />
                  ) : (
                    <ArrowUp size={17} strokeWidth={1.85} />
                  )}
                </button>
              </>
            )}
          </div>
        </HandoffBeam>
      </div>
      <DocumentModal
        open={Boolean(previewItem && previewItem.previewUrl)}
        onClose={() => setPreviewItem(null)}
        ariaLabel={previewItem?.file.name ?? 'Attachment preview'}
        title={previewItem?.file.name}
        maxWidthClass="max-w-4xl"
      >
        {previewItem && previewItem.previewUrl ? (
          previewItem.isImage ? (
            <div className="flex min-h-0 flex-1 items-center justify-center">
              <img
                src={previewItem.previewUrl}
                alt={previewItem.file.name}
                className="max-h-full max-w-full rounded-[22px] object-contain"
              />
            </div>
          ) : (
            <div className="hark-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-[24px] bg-[var(--surface-solid)]">
              <iframe
                src={`${previewItem.previewUrl}#toolbar=0&navpanes=0`}
                title={previewItem.file.name}
                className="h-full w-full border-0 bg-white"
              />
            </div>
          )
        ) : null}
      </DocumentModal>
    </div>
  );
});

export default InputPill;
