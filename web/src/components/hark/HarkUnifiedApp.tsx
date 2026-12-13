import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowDown, FolderKanban, X } from 'lucide-react';

import { HarkTopChrome, type HarkNavTab } from './HarkTopChrome';
import { DesktopHomeView } from './DesktopHomeView';
import { HarkLeftRail } from './HarkLeftRail';
import { HarkSearchModal } from './HarkSearchModal';
import { HarkProactivityPill } from './HarkProactivityPill';
import { TasksWorkspaceView } from './TasksWorkspaceView';

import { MessageStream } from '@/components/chat/MessageStream';
import { InputPill } from '@/components/chat/InputPill';
import { SubagentTray } from '@/components/chat/SubagentTray';
import { ThinkingCapsule } from '@/components/chat/ThinkingCapsule';
import { LiveBrowserCard, buildBrowserPreviews } from '@/components/chat/LiveBrowserCard';
import { useCards } from '@/queries/cards';
import {
  PRIMARY_SESSION_KEY,
  useAgentChat,
  useLoadEarlierMessages,
  useMessages,
  usePrimarySession,
} from '@/queries/chat';
import { useProjects } from '@/queries/projects';
import { useTasks } from '@/queries/tasks';
import { api } from '@/lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { compareCards, timeOfDayGreeting } from '@/lib/format';
import type { Card } from '@/types';

interface LocationState {
  seed?: string;
  cardId?: string;
  tab?: HarkNavTab;
}

const STICK_THRESHOLD = 120;

function EmptyBriefing({
  onCard,
  onCardVerb,
  onPrompt,
}: {
  onCard: (card: Card) => void;
  onCardVerb: (card: Card) => void;
  onPrompt: (prompt: string) => void;
}) {
  const cards = useCards();
  const waiting = [...(cards.data?.items ?? [])]
    .filter((card) => !['done', 'dismissed', 'expired'].includes(card.status))
    .sort(compareCards)
    .slice(0, 3);

  const suggestions = [
    'What needs me today?',
    'Draft a reply to the last email',
    'Summarise the open work',
  ];

  return (
    <div className="pb-6 pt-6">
      <p className="text-[11.5px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)]">
        {new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        })}
      </p>
      <h1
        className="mt-3 text-[clamp(1.9rem,4vw,2.65rem)] font-normal leading-[1.08] tracking-[-0.025em] text-[var(--text)]"
        style={{ fontFamily: 'var(--font-serif)' }}
      >
        {timeOfDayGreeting()}.
        <span className="block text-[var(--text-muted)]">How can I help?</span>
      </h1>

      {waiting.length > 0 ? (
        <div className="mt-7 space-y-2">
          {waiting.map((card) => {
            const action = card.actions[0];
            const verb =
              card.verb ||
              action?.verb ||
              (action?.action_type === 'reply'
                ? 'Draft'
                : action?.action_type === 'dismiss'
                  ? 'Clear'
                  : 'Review');
            return (
              <HarkProactivityPill
                key={card.id}
                verb={verb}
                summary={card.title}
                onVerbClick={() => onCardVerb(card)}
                onPillClick={() => onCard(card)}
              />
            );
          })}
        </div>
      ) : (
        <div className="mt-7 flex flex-wrap gap-2">
          {suggestions.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onPrompt(prompt)}
              className="rounded-full border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      <p className="mt-5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
        Ask below, or tap a verb to open a prepared conversation.
      </p>
    </div>
  );
}

export function HarkUnifiedApp() {
  const { sessionId: routeSessionId } = useParams<{ sessionId: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const state = (location.state ?? {}) as LocationState;

  const [activeTab, setActiveTab] = useState<HarkNavTab>(() => {
    if (state.tab) return state.tab;
    if (routeSessionId || location.pathname.startsWith('/agent/chat')) return 'chat';
    return 'home';
  });
  const [leftRailMode, setLeftRailMode] = useState<'widgets' | 'clock' | 'collapsed'>(() => {
    if (typeof window === 'undefined') return 'widgets';
    return window.matchMedia('(min-width: 768px)').matches ? 'widgets' : 'collapsed';
  });
  const [searchOpen, setSearchOpen] = useState(false);

  const [seed, setSeed] = useState<string | undefined>(state.seed);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const primarySession = usePrimarySession();
  const projectsQuery = useProjects();
  const tasksQuery = useTasks();
  const activeBackgroundCount = useMemo(
    () =>
      (tasksQuery.data ?? []).filter(
        (t) =>
          t.assignee === 'vigil' &&
          (t.status === 'in_progress' || t.status === 'awaiting_approval'),
      ).length,
    [tasksQuery.data],
  );

  const activeSessionId =
    routeSessionId ?? primarySession.data?.session_id ?? null;

  const activeProject = useMemo(
    () => (projectsQuery.data ?? []).find((p) => p.id === activeProjectId) ?? null,
    [projectsQuery.data, activeProjectId],
  );

  useEffect(() => {
    if (state.tab) {
      setActiveTab(state.tab);
    } else if (routeSessionId || location.pathname.startsWith('/agent/chat')) {
      setActiveTab('chat');
    }
  }, [state.tab, routeSessionId, location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const messagesQuery = useMessages(activeSessionId);
  const { loadEarlier, loadingEarlier, hasMore } = useLoadEarlierMessages(activeSessionId);
  const chat = useAgentChat(activeSessionId, activeProjectId);

  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const lastTopRef = useRef(0);
  const [showJump, setShowJump] = useState(false);

  const handleSeedConsumed = useCallback(() => {
    setSeed(undefined);
    if (state.cardId) {
      navigate(location.pathname.startsWith('/agent/chat') ? location.pathname : '/agent/chat', {
        replace: true,
        state: null,
      });
    }
  }, [navigate, state.cardId, location.pathname]);

  const handleScroll = () => {
    const node = scrollRef.current;
    if (!node) return;

    const top = node.scrollTop;
    const previous = lastTopRef.current;
    lastTopRef.current = top;
    const gap = node.scrollHeight - top - node.clientHeight;

    if (top < previous - 1) {
      stickRef.current = gap < STICK_THRESHOLD;
    } else if (gap < STICK_THRESHOLD) {
      stickRef.current = true;
    }
    setShowJump(gap > 240);
  };

  const jumpToBottom = () => {
    const node = scrollRef.current;
    if (!node) return;
    stickRef.current = true;
    node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' });
    setShowJump(false);
  };

  // Entering Home or Tasks resets to top; entering Chat lands on the latest message.
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    if (activeTab !== 'chat') {
      node.scrollTop = 0;
      lastTopRef.current = 0;
      return;
    }
    stickRef.current = true;
    const jump = () => {
      node.scrollTop = node.scrollHeight;
      lastTopRef.current = node.scrollTop;
    };
    jump();
    const raf = window.requestAnimationFrame(jump);
    return () => window.cancelAnimationFrame(raf);
  }, [activeTab, activeSessionId]);

  useEffect(() => {
    if (activeTab !== 'chat') return;
    const node = scrollRef.current;
    const content = node?.firstElementChild;
    if (!node || !content) return;

    let rafId = 0;
    const scheduleScrollToBottom = () => {
      if (!stickRef.current || rafId !== 0) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (!stickRef.current) return;
        node.scrollTop = node.scrollHeight;
        lastTopRef.current = node.scrollTop;
      });
    };

    const observer = new ResizeObserver(scheduleScrollToBottom);
    observer.observe(content);
    return () => {
      observer.disconnect();
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [activeTab]);

  const cycleRail = useCallback(() => {
    const isDesktop = window.matchMedia('(min-width: 768px)').matches;
    setLeftRailMode((previous) => {
      if (!isDesktop) return previous === 'collapsed' ? 'widgets' : 'collapsed';
      if (previous === 'widgets') return 'clock';
      if (previous === 'clock') return 'collapsed';
      return 'widgets';
    });
  }, []);

  const handleBrandClick = useCallback(() => setActiveTab('home'), []);
  const handleSearchOpen = useCallback(() => setSearchOpen(true), []);
  const handleSearchClose = useCallback(() => setSearchOpen(false), []);
  const handleProfileClick = useCallback(() => navigate('/agent/settings'), [navigate]);

  const handleSend = useCallback(
    async (text: string, files?: File[]) => {
      let sid = activeSessionId;
      if (!sid) {
        try {
          const primary = await api.getPrimarySession();
          sid = primary.session_id;
          queryClient.setQueryData(PRIMARY_SESSION_KEY, primary);
        } catch (error) {
          console.error('Failed to resolve primary session', error);
          return;
        }
      }
      stickRef.current = true;
      void chat.send(text, sid ?? undefined, files);
    },
    [activeSessionId, queryClient, chat.send],
  );

  const handleSteer = useCallback(
    (text: string) => {
      void chat.steer(text, 'urgent');
    },
    [chat.steer],
  );

  const handleSearch = useCallback(
    (query: string) => {
      const trimmed = query.trim();
      setSearchOpen(false);
      if (trimmed) {
        setActiveTab('chat');
        void handleSend(trimmed);
      }
    },
    [handleSend],
  );

  const openCard = (card: Card) => {
    setActiveTab('chat');
    const replyAction = card.actions.find((a) => a.action_type === 'reply');
    const seedText =
      typeof replyAction?.payload?.seed === 'string' && replyAction.payload.seed
        ? replyAction.payload.seed
        : `Help me with this: ${card.title}. ${card.summary ?? ''}`.trim();
    setSeed(seedText);
    if (!location.pathname.startsWith('/agent/chat')) navigate('/agent/chat');
  };

  const executeCardVerb = (card: Card) => {
    setActiveTab('chat');
    const primary = card.actions[0];
    const initialPrompt =
      typeof primary?.payload?.initial_prompt === 'string' && primary.payload.initial_prompt
        ? primary.payload.initial_prompt
        : `Help me with this: ${card.title}. ${card.summary ?? ''}`.trim();
    if (!location.pathname.startsWith('/agent/chat')) navigate('/agent/chat');
    void handleSend(initialPrompt);
  };

  const messages = messagesQuery.data ?? [];
  const showThinking = chat.streaming;
  const railOpen = activeTab === 'chat' && leftRailMode !== 'collapsed';

  const liveBrowserPreview = useMemo(() => {
    if (!chat.streaming) return null;
    const previews = buildBrowserPreviews(chat.steps);
    return previews.length > 0 ? previews[previews.length - 1] ?? null : null;
  }, [chat.streaming, chat.steps]);

  const streamingTrailing = showThinking ? (
    <div className="w-full min-w-0 space-y-2">
      <ThinkingCapsule active steps={chat.steps} />
      {liveBrowserPreview ? <LiveBrowserCard preview={liveBrowserPreview} live /> : null}
    </div>
  ) : null;

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      <HarkTopChrome
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onHomeClick={cycleRail}
        onBrandClick={handleBrandClick}
        onSearchClick={handleSearchOpen}
        onProfileClick={handleProfileClick}
        leftRailMode={leftRailMode}
        showRailToggle={activeTab === 'chat'}
        activeBackgroundCount={activeBackgroundCount}
      />

      {/* Panels rail is a desktop-only feature; never shown on mobile chat */}
      {activeTab === 'chat' ? (
        <div className="hidden md:block">
          <HarkLeftRail mode={leftRailMode} />
        </div>
      ) : null}

      <div
        aria-hidden="true"
        className="top-fade pointer-events-none fixed inset-x-0 top-0 z-20 h-24 sm:h-28"
      />

      <main
        id="main"
        ref={scrollRef}
        onScroll={handleScroll}
        className="scroll-soft h-dvh overflow-y-auto overscroll-contain"
      >
        {activeTab === 'home' ? (
          <DesktopHomeView
            onCard={(card) => {
              setActiveTab('chat');
              openCard(card);
            }}
            onCardVerb={(card) => {
              setActiveTab('chat');
              executeCardVerb(card);
            }}
            onCreatePanel={() => {
              setActiveTab('chat');
              setSeed('Create a new dashboard panel');
            }}
            onOpenTasks={() => setActiveTab('tasks')}
          />
        ) : activeTab === 'chat' ? (
          <div className={railOpen ? 'md:pl-[324px] md:pr-6' : ''}>
            <div className="mx-auto w-full max-w-[760px] px-4 pb-44 pt-28 sm:px-6 sm:pt-32">
              <div className="space-y-4">
                {messages.length >= 100 && hasMore ? (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => void loadEarlier()}
                      disabled={loadingEarlier}
                      className="rounded-full border border-[var(--border)] bg-[var(--card)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] disabled:opacity-50"
                    >
                      {loadingEarlier ? 'Loading earlier turns...' : 'Load earlier messages'}
                    </button>
                  </div>
                ) : null}
                <MessageStream
                  messages={messages}
                  streamedText={chat.streamedText}
                  streaming={chat.streaming}
                  activeRunId={chat.activeRunId}
                  trailing={streamingTrailing}
                  emptyHint={
                    <EmptyBriefing
                      onCard={openCard}
                      onCardVerb={executeCardVerb}
                      onPrompt={(prompt) => {
                        setSeed(prompt);
                        if (!location.pathname.startsWith('/agent/chat')) navigate('/agent/chat');
                      }}
                    />
                  }
                />
              </div>
            </div>
          </div>
        ) : (
          <TasksWorkspaceView onSwitchToChat={() => setActiveTab('chat')} />
        )}
      </main>

      {activeTab === 'chat' && showJump ? (
        <button
          type="button"
          onClick={jumpToBottom}
          aria-label="Scroll to latest message"
          className={`fixed bottom-28 z-40 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface-solid)] text-[var(--text)] shadow-md transition-transform hover:scale-105 active:scale-95 sm:bottom-32 ${
            railOpen ? 'left-1/2 md:left-[calc(50%+150px)]' : 'left-1/2'
          } -translate-x-1/2`}
        >
          <ArrowDown size={16} strokeWidth={1.8} />
        </button>
      ) : null}

      {activeTab === 'chat' ? (
        <div
          className={`pointer-events-none fixed bottom-4 z-40 flex flex-col items-center px-4 sm:bottom-6 ${
            railOpen ? 'left-0 right-0 md:left-[324px] md:right-6' : 'inset-x-0'
          }`}
        >
          {chat.error ? (
            <div
              role="alert"
              className="pointer-events-auto mb-2 flex w-full max-w-[740px] items-start justify-between gap-3 rounded-[18px] border border-[var(--tag-urgent-border)] bg-[var(--tag-urgent-bg)] px-4 py-2.5 text-[12.5px] leading-snug text-[var(--signal-vermilion)] backdrop-blur-md"
            >
              <div className="flex min-w-0 items-start gap-2">
                <AlertCircle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                <span className="[overflow-wrap:anywhere]">{chat.error}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => chat.retry()}
                  className="font-semibold underline underline-offset-2 hover:opacity-80"
                >
                  Retry
                </button>
                <button
                  type="button"
                  aria-label="Dismiss error"
                  onClick={() => chat.clearError()}
                  className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-[color-mix(in_srgb,var(--text)_10%,transparent)]"
                >
                  <X size={13} strokeWidth={1.8} />
                </button>
              </div>
            </div>
          ) : null}

          <div className="pointer-events-auto w-full max-w-[740px]">
            {activeTab === 'chat' && activeProject ? (
              <div className="mb-2 flex items-center justify-center">
                <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--panel-bg)] px-3 py-1 text-[11.5px] text-[var(--text)] shadow-[var(--shadow)] backdrop-blur-md">
                  <FolderKanban size={12} className="text-[var(--text-muted)]" />
                  <span>
                    Workspace: <strong>{activeProject.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveProjectId(null)}
                    className="rounded-full p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]"
                    aria-label="Clear active project workspace"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            ) : null}

            {activeTab === 'chat' ? <SubagentTray sessionId={activeSessionId} /> : null}

            <div className="flex items-center gap-2.5">
              <InputPill
                onSend={handleSend}
                onSteer={handleSteer}
                steerNotice={chat.steerQueuedNotice}
                onStop={chat.stop}
                streaming={chat.streaming}
                seed={seed}
                onSeedConsumed={handleSeedConsumed}
              />
            </div>
          </div>
        </div>
      ) : null}

      <HarkSearchModal
        open={searchOpen}
        onClose={handleSearchClose}
        onSearch={handleSearch}
      />
    </div>
  );
}

export default HarkUnifiedApp;
