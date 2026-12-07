import { useEffect, useState } from 'react';
import { Pause, Play, Square } from 'lucide-react';
import type { RunStepEvent } from '@/types';
import { InlineApprovalCard } from './InlineApprovalCard';

interface Props {
  active: boolean;
  paused?: boolean;
  steps?: RunStepEvent[];
  summary?: string;
  onPause?: () => void;
  onResume?: () => void;
  onStop?: () => void;
}

/**
 * One-line run status pill. The loop owns the stage labels and stores them
 * in `runs.current_stage`; this component renders the latest label it
 * already has and never opens a step timeline. Approval cards stay visible
 * below the pill because they block the run.
 */
export function ThinkingCapsule({
  active,
  paused = false,
  steps = [],
  summary,
  onPause,
  onResume,
  onStop,
}: Props) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!active) {
      setElapsedSeconds(0);
      return undefined;
    }
    const startedAt = Date.now();
    setElapsedSeconds(0);
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active && steps.length === 0) return null;

  const approvals = steps.filter((step) => step.event_type === 'approval_required');

  let latestTool: RunStepEvent | undefined;
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step && (step.event_type === 'tool_call' || step.event_type === 'tool_result')) {
      latestTool = step;
      break;
    }
  }

  let displaySummary = summary;
  if (!displaySummary) {
    if (paused) {
      displaySummary = 'Paused by user';
    } else if (approvals.length > 0) {
      displaySummary = 'Waiting on you';
    } else if (latestTool?.event_type === 'tool_call') {
      const toolName = String(latestTool.payload.tool_name ?? 'tool');
      if (toolName === 'bash') {
        const args = latestTool.payload.arguments as Record<string, unknown> | undefined;
        const command = typeof args?.command === 'string' ? args.command.slice(0, 42) : 'command';
        displaySummary = `Running $ ${command}${command.length >= 42 ? '…' : ''}`;
      } else if (toolName === 'deliver_file' || toolName === 'generate_document') {
        displaySummary = 'Preparing document...';
      } else {
        displaySummary = `Running ${toolName.replace(/_/g, ' ')}...`;
      }
    } else if (latestTool?.event_type === 'tool_result') {
      displaySummary = 'Synthesizing response...';
    } else if (active) {
      displaySummary = 'Thinking...';
    } else {
      displaySummary = 'Thought process';
    }
  }

  const showPauseControl = active && !paused && Boolean(onPause);
  const showResumeControl = active && paused && Boolean(onResume);
  const showStopControl = active && Boolean(onStop);

  return (
    <div className="my-1.5 w-full max-w-2xl min-w-0" role="status" aria-live="polite">
      <div className="flex flex-wrap items-center gap-1.5">
        <div
          aria-label={active ? (paused ? 'Paused by user' : 'Vigil is thinking') : displaySummary}
          className="group inline-flex max-w-full items-center gap-2 rounded-full border border-[var(--chrome-pill-border)] bg-[var(--chrome-pill-bg)] px-3.5 py-1.5 text-left text-[12.5px] font-medium text-[var(--text-secondary)] backdrop-blur-md"
        >
          <span className="thinking-dots shrink-0 text-[var(--text)]" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>

          <span className="truncate text-[var(--text)]">{displaySummary}</span>

          {active && elapsedSeconds > 0 ? (
            <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
              · {elapsedSeconds}s
            </span>
          ) : null}
        </div>

        {showPauseControl ? (
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause run"
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--chrome-pill-border)] bg-[var(--chrome-pill-bg)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] backdrop-blur-md transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            <Pause size={11} strokeWidth={2} />
            Pause
          </button>
        ) : null}

        {showResumeControl ? (
          <button
            type="button"
            onClick={onResume}
            aria-label="Resume run"
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--chrome-pill-border)] bg-[var(--chrome-pill-bg)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text)] backdrop-blur-md transition-colors hover:border-[var(--border-strong)]"
          >
            <Play size={11} strokeWidth={2} />
            Resume
          </button>
        ) : null}

        {showStopControl ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop run"
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--chrome-pill-border)] bg-[var(--chrome-pill-bg)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] backdrop-blur-md transition-colors hover:border-[var(--signal-error-border)] hover:text-[var(--signal-error-text)]"
          >
            <Square size={10} strokeWidth={2} />
            Stop
          </button>
        ) : null}
      </div>

      {approvals.map((step) => {
        const payload = (step.payload ?? {}) as Record<string, unknown>;
        const approvalId = payload.approval_id ? String(payload.approval_id) : undefined;
        return (
          <div key={`${step.step_number}-${approvalId ?? 'approval'}`} className="mt-2 min-w-0">
            <InlineApprovalCard approvalId={approvalId} initialData={payload} />
          </div>
        );
      })}
    </div>
  );
}

export default ThinkingCapsule;
