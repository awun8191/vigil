import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import type { StreamMessage } from '@/types';
import MessageItem from './MessageItem';
import { MarkdownContent } from './MarkdownContent';

/** Fixed display commit interval (~14.3 Hz, within 66-80 ms) independent of display refresh rate. */
export const STREAM_COMMIT_INTERVAL_MS = 70;

/**
 * Smoothly paces incoming streamed text via requestAnimationFrame while throttling
 * React state commits to ~12-15 Hz so MarkdownContent does not reparse on every display frame.
 */
export function useSmoothedStreamText(targetText: string, streaming: boolean): string {
  const [displayedLength, setDisplayedLength] = useState(() =>
    streaming ? 0 : targetText.length,
  );
  const targetRef = useRef(targetText);
  const lengthRef = useRef(displayedLength);
  const rafIdRef = useRef(0);
  const lastTimeRef = useRef(0);
  const lastCommitTimeRef = useRef(-Infinity);
  targetRef.current = targetText;

  useEffect(() => {
    return () => {
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
  }, []);

  useEffect(() => {
    if (!streaming) {
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      lengthRef.current = targetText.length;
      lastCommitTimeRef.current = -Infinity;
      setDisplayedLength(targetText.length);
      return undefined;
    }
    if (targetText.length < lengthRef.current) {
      // New turn / reset
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      lengthRef.current = targetText.length;
      lastCommitTimeRef.current = -Infinity;
      setDisplayedLength(targetText.length);
      return undefined;
    }
    if (lengthRef.current >= targetText.length) return undefined;
    if (rafIdRef.current !== 0) return undefined;

    lastTimeRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(64, Math.max(8, now - lastTimeRef.current));
      lastTimeRef.current = now;
      const targetLen = targetRef.current.length;
      const remaining = targetLen - lengthRef.current;
      if (remaining <= 0) {
        rafIdRef.current = 0;
        return;
      }
      // Reveal proportionally to backlog (~120-180ms catch-up), minimum 1 char per frame
      const charsPerMs = Math.max(0.06, remaining / 130);
      const step = Math.max(1, Math.ceil(charsPerMs * dt));
      const next = Math.min(targetLen, lengthRef.current + step);
      lengthRef.current = next;

      if (next === targetLen || now - lastCommitTimeRef.current >= STREAM_COMMIT_INTERVAL_MS) {
        lastCommitTimeRef.current = now;
        setDisplayedLength(next);
      }

      if (next < targetLen) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = 0;
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
    return undefined;
  }, [targetText, streaming]);

  return streaming ? targetText.slice(0, displayedLength) : targetText;
}

export interface StreamingMessageBubbleProps {
  text: string;
  streaming: boolean;
}

export const StreamingMessageBubble = memo(function StreamingMessageBubble({
  text,
  streaming,
}: StreamingMessageBubbleProps) {
  const smoothStreamedText = useSmoothedStreamText(text, streaming);

  if (!smoothStreamedText) return null;

  return (
    <div className="bubble-assistant w-fit max-w-full min-w-0 rounded-[20px] rounded-bl-[7px] px-4 py-3">
      <MarkdownContent content={smoothStreamedText} />
      <span
        aria-hidden="true"
        className="mt-1 inline-block h-[1.05em] w-[2px] animate-pulse bg-[var(--text)] align-middle"
      />
    </div>
  );
});

const enterSpring = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 26,
  mass: 0.9,
};

interface Props {
  messages: StreamMessage[];
  streamedText: string;
  streaming: boolean;
  activeRunId?: string | null;
  trailing?: ReactNode;
  emptyHint: ReactNode;
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

export function MessageStream({
  messages,
  streamedText,
  streaming,
  activeRunId = null,
  trailing,
  emptyHint,
}: Props) {
  const seenRef = useRef<Set<string>>(new Set());

  const staggers = useMemo(() => {
    const coldStart = seenRef.current.size === 0;
    return messages.map((message, index) => {
      const fresh = !seenRef.current.has(message.id);
      seenRef.current.add(message.id);
      return fresh && coldStart && index < 8 ? index : 0;
    });
  }, [messages]);

  const dividers = useMemo(() => {
    const out: (string | undefined)[] = [];
    let previous: string | null = null;
    for (const message of messages) {
      const day = dayLabel(message.created_at);
      out.push(day !== previous ? day : undefined);
      previous = day;
    }
    return out;
  }, [messages]);

  const isEmpty = messages.length === 0 && !streaming;

  return (
    <div className="w-full min-w-0">
      {isEmpty ? emptyHint : null}

      <ul
        className="w-full min-w-0 space-y-6"
        aria-live="polite"
        aria-relevant="additions text"
        aria-busy={streaming}
      >
        {messages.map((message, index) => (
          <li key={message.id} className="group w-full min-w-0">
            <MessageItem
              message={message}
              divider={dividers[index]}
              staggerIndex={staggers[index]}
              isActiveRun={Boolean(activeRunId && message.run_id && message.run_id === activeRunId)}
            />
          </li>
        ))}

        {streaming && (trailing || streamedText) ? (
          <li className="w-full min-w-0">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={enterSpring}
              className="flex w-full min-w-0 justify-start"
            >
              <div className="w-full min-w-0 max-w-[88%] space-y-2 sm:max-w-[78%]">
                {trailing ? <div className="w-full min-w-0">{trailing}</div> : null}

                {streamedText ? (
                  <StreamingMessageBubble text={streamedText} streaming={streaming} />
                ) : null}
              </div>
            </motion.div>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

export default MessageStream;
