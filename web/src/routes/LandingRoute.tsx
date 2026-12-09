import { Link } from 'react-router-dom';
import { useEffect, type ReactNode } from 'react';
import { ArrowRight, ArrowUp, Check, Plus } from 'lucide-react';
import { LandingNav } from '@/components/landing/LandingNav';
import { VigilMark } from '@/components/landing/Marks';
import { BrandMark } from '@/components/ui/BrandMark';
import type { BrandName } from '@/components/landing/brandMarks';

/* Vigil Adapted landing: Onyx and teal palette with stacked squircle panels on a dark
   canvas. Editorial type, product-led sections, real integration marks,
   square and rounded-square surfaces only (no pills). Media slots are
   reserved frames, not placeholder imagery. */

const INTEGRATIONS: ReadonlyArray<{ name: BrandName; label: string; role: string }> = [
  { name: 'gmail', label: 'Gmail', role: 'Watches threads and drafts replies for your OK' },
  { name: 'calendar', label: 'Google Calendar', role: 'Spots conflicts and holds time before you ask' },
  { name: 'drive', label: 'Google Drive', role: 'Pulls documents and cites sources in answers' },
  { name: 'google', label: 'Google Workspace', role: 'Docs, Sheets and Meet on one identity' },
  { name: 'whatsapp', label: 'WhatsApp', role: 'Watches incoming chats and flags what needs you' },
  { name: 'discord', label: 'Discord', role: 'Summarizes channels quietly in the background' },
  { name: 'github', label: 'GitHub', role: 'Inspects PRs and issues, builds inside the sandbox' },
  { name: 'linear', label: 'Linear', role: 'Tracks issues and hands work to sub-agents' },
  { name: 'notion', label: 'Notion', role: 'Reads pages and writes briefs back to your space' },
  { name: 'figma', label: 'Figma', role: 'Reviews designs and drafts comment threads' },
  { name: 'telegram', label: 'Telegram', role: 'Watches messages and drafts replies for approval' },
  { name: 'anthropic', label: 'Anthropic', role: 'Model provider, memory and tool routing' },
];

const WORKFLOW = [
  {
    step: '01',
    title: 'Vigil watches',
    body: 'Mail, calendar, chats and files are monitored continuously. Signals are scored for relevance, so only what matters reaches you.',
  },
  {
    step: '02',
    title: 'Vigil prepares',
    body: 'Drafts, research and deliverables are built in isolated runs. Your main thread stays calm while the work happens elsewhere.',
  },
  {
    step: '03',
    title: 'You approve',
    body: 'Anything that leaves your machine stops at the gate with the exact tool, target and payload. Approve in one tap, or hold it.',
  },
  {
    step: '04',
    title: 'Work is finished',
    body: 'Approved actions run, results land as finished deliverables, and every step is logged where you can audit it.',
  },
] as const;

const CAPABILITIES = [
  {
    tag: 'Delegated work',
    title: 'Hand off the task, get finished work back.',
    body: 'Delegate research, drafting and file work to Vigil. It runs in the background and returns a finished deliverable, not a progress report.',
  },
  {
    tag: 'Proactive watch',
    title: 'Nothing important slips past you.',
    body: 'Vigil watches Gmail and WhatsApp for incoming messages that need action, then surfaces them summarized with a draft ready.',
  },
  {
    tag: 'Tasks',
    title: 'A task manager that does the tasks.',
    body: 'Your task list is Vigil\u2019s work queue. Assign a task to yourself, or delegate it, and track every run from one place.',
  },
  {
    tag: 'Research',
    title: 'Deep research, cited and ready.',
    body: 'Questions become sourced briefs. Vigil reads your files and the web, then writes the answer with the receipts attached.',
  },
] as const;

const FAQS = [
  {
    q: 'Does Vigil ever send emails or act externally without asking?',
    a: 'No. Every external side effect pauses on an Approval Card showing the exact tool, target and payload. Read-only research runs automatically; outbound mutations always wait for your nod.',
  },
  {
    q: 'How does Vigil handle background tasks without cluttering my chat?',
    a: 'Webhook events and scheduled routines run inside isolated sub-agents with their own context window. Findings surface cleanly as Home Action Cards without touching your primary chat thread.',
  },
  {
    q: 'Where do my memory, conversations and files live?',
    a: 'Your memory documents, threads and vector embeddings live in your own PostgreSQL database, and delivered files are copied to an immutable deliverables volume served over 5-minute signed links.',
  },
  {
    q: 'What tools and connectors can I attach?',
    a: 'Connect Gmail, Google Calendar, GitHub, Drive, Slack, WhatsApp, Linear, Notion, Figma, browser automation and any remote HTTPS MCP server with encrypted credentials stored in your private key vault.',
  },
  {
    q: 'Can I self-host Vigil or deploy it to the cloud?',
    a: 'Both. Vigil is open source and ships as a FastAPI control plane plus web and mobile clients, ready for your own server, Cloud Run or hybrid sandbox deployments.',
  },
] as const;

const STATS = [
  { value: '12', label: 'Connectors, from Gmail to Linear. Add any remote MCP server on top.' },
  { value: '100%', label: 'Of outbound actions stop at the approval gate before they run.' },
  { value: '24/7', label: 'Background watching in isolated runs, away from your main chat.' },
  { value: '5 min', label: 'Lifetime of the signed link on every delivered file.' },
] as const;

const SECTION = 'mx-auto w-full max-w-[1200px] px-5 pb-28 pt-28 sm:px-8 sm:pb-36 sm:pt-36';

function Headline({
  muted,
  children,
  className = '',
}: {
  muted?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <h2
      className={`text-[clamp(2.2rem,4.8vw,4rem)] font-light leading-[1.08] tracking-[-0.035em] text-[var(--v-porcelain)] ${className}`}
    >
      {muted ? <span className="text-[var(--v-text-muted)]">{muted} </span> : null}
      {children}
    </h2>
  );
}

const DARK_BRANDS = new Set<BrandName>(['github', 'notion', 'anthropic']);

function ConnectorTile({ name, label }: { name: BrandName; label: string }) {
  const dark = DARK_BRANDS.has(name);
  const light = name === 'google' || name === 'drive' || name === 'calendar';
  return (
    <span
      title={label}
      className="vigil-sq mr-5 flex h-[104px] w-[104px] shrink-0 items-center justify-center rounded-[30px] sm:h-[124px] sm:w-[124px] sm:rounded-[36px]"
      style={{
        background: dark || light ? '#f0edee' : undefined,
        backgroundColor: dark || light ? '#f0edee' : BRAND_BG[name],
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.35), 0 12px 30px rgba(0,0,0,0.35)',
      }}
    >
      <BrandMark name={name} size={52} color={dark || light ? undefined : '#ffffff'} />
    </span>
  );
}

const BRAND_BG: Record<string, string> = {
  gmail: '#EA4335',
  whatsapp: '#25D366',
  discord: '#5865F2',
  linear: '#5E6AD2',
  figma: '#1e1e1e',
  telegram: '#26A5E4',
};

function ConnectorRow({ reverse = false, offset = 0 }: { reverse?: boolean; offset?: number }) {
  const list = [...INTEGRATIONS.slice(offset), ...INTEGRATIONS.slice(0, offset)];
  const group = [...list, ...list];
  return (
    <div className="vigil-marquee-wrap" aria-hidden="true">
      <div className={`vigil-marquee ${reverse ? 'vigil-marquee-rev' : ''}`}>
        {[0, 1].map((g) => (
          <div key={g} className="flex">
            {group.map((item, i) => (
              <ConnectorTile key={`${g}-${i}`} name={item.name} label={item.label} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/* Small floating UI mocks used as card art. Illustrative, not live. */
function MockPrompt({ text }: { text: string }) {
  return (
    <div className="w-[82%] rounded-[18px] bg-[var(--v-porcelain)] p-4 text-[13px] leading-snug text-[var(--v-on-porcelain)] shadow-[0_20px_40px_rgba(0,0,0,0.4)]">
      {text}
      <div className="mt-4 flex items-center justify-between">
        <VigilMark size={22} />
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0c3f86] text-white">
          <ArrowUp size={14} strokeWidth={2.4} />
        </span>
      </div>
    </div>
  );
}

function MockRow({ brand, title, meta }: { brand: BrandName; title: string; meta: string }) {
  return (
    <div className="flex w-full items-center gap-3 rounded-[16px] bg-[var(--v-porcelain)] p-3 text-[var(--v-on-porcelain)] shadow-[0_14px_30px_rgba(0,0,0,0.35)]">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[#0a090c]/[0.06]">
        <BrandMark name={brand} size={20} />
      </span>
      <span className="min-w-0 text-[12.5px] leading-tight">
        <span className="block truncate font-semibold">{title}</span>
        <span className="block truncate text-[#5b6b6f]">{meta}</span>
      </span>
    </div>
  );
}

function MockChecks({ items }: { items: string[] }) {
  return (
    <div className="w-[82%] space-y-2.5 rounded-[18px] bg-[var(--v-porcelain)] p-4 text-[12.5px] text-[var(--v-on-porcelain)] shadow-[0_20px_40px_rgba(0,0,0,0.4)]">
      {items.map((t, i) => (
        <div key={t} className="flex items-center gap-2.5">
          <span
            className={`flex h-4.5 w-4.5 items-center justify-center rounded-full ${i < 2 ? 'bg-[#2c666e] text-white' : 'border border-[#2c666e]/50'}`}
            style={{ height: 18, width: 18 }}
          >
            {i < 2 ? <Check size={11} strokeWidth={3} /> : null}
          </span>
          <span className={i < 2 ? 'text-[#5b6b6f] line-through' : 'font-semibold'}>{t}</span>
        </div>
      ))}
    </div>
  );
}

function MockBrief() {
  return (
    <div className="w-[82%] rounded-[18px] bg-[var(--v-porcelain)] p-4 text-[var(--v-on-porcelain)] shadow-[0_20px_40px_rgba(0,0,0,0.4)]">
      <p className="text-[13px] font-semibold">Vendor options, Q4</p>
      <div className="mt-3 space-y-2">
        <div className="h-2 w-full rounded-full bg-[#0a090c]/10" />
        <div className="h-2 w-[88%] rounded-full bg-[#0a090c]/10" />
        <div className="h-2 w-[64%] rounded-full bg-[#0a090c]/10" />
      </div>
      <p className="mt-3 text-[11.5px] font-medium text-[#2c666e]">Sources attached</p>
    </div>
  );
}

const CAP_ART: Record<(typeof CAPABILITIES)[number]['tag'], { bg: string; node: ReactNode }> = {
  'Delegated work': {
    bg: 'linear-gradient(150deg,#2c666e,#07393c 70%)',
    node: <MockPrompt text="Research Q4 vendor options and draft the summary" />,
  },
  'Proactive watch': {
    bg: 'linear-gradient(150deg,#0c3f86,#071d4a 75%)',
    node: (
      <div className="flex w-[82%] flex-col gap-2.5">
        <MockRow brand="gmail" title="Sarah: Q4 budget" meta="Draft ready for you" />
        <MockRow brand="whatsapp" title="Dad: dinner Friday?" meta="Needs a reply" />
      </div>
    ),
  },
  Tasks: {
    bg: 'linear-gradient(150deg,#08423f,#04201e 75%)',
    node: <MockChecks items={['Book venue', 'Send agenda', 'Draft board update']} />,
  },
  Research: {
    bg: 'linear-gradient(150deg,#3b4a52,#14191b 75%)',
    node: <MockBrief />,
  },
};

function Hero() {
  return (
    <section className="vigil-hero-bg relative overflow-hidden px-5 pt-[132px] sm:px-8 sm:pt-[160px]">
      <div className="relative z-10 mx-auto w-full max-w-[1200px]">
        <h1 className="max-w-[12ch] text-balance text-[clamp(3.4rem,9vw,8rem)] font-light leading-[0.95] tracking-[-0.05em] text-[var(--v-porcelain)]">
          Show up everywhere. Miss nothing.
        </h1>

        <div className="mt-10 flex flex-wrap items-end justify-between gap-8">
          <p className="max-w-[44ch] text-[18px] leading-[1.55] text-[var(--v-text-secondary)]">
            Vigil monitors your life and acts on what it sees. Drafts, research and finished work,
            with you approving anything that leaves your machine.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/login" className="vigil-action-primary h-[52px] px-7 text-[15px]">
              Sign in
              <ArrowRight size={16} strokeWidth={2.2} />
            </Link>
            <Link to="/login?mode=pair" className="vigil-action-secondary h-[52px] px-7 text-[15px]">
              Pair a device
            </Link>
          </div>
        </div>

        {/* Window is cropped by the next panel, the way the reference crops its hero. */}
        <div id="product" className="mt-20 max-h-[520px] scroll-mt-24 overflow-hidden rounded-t-[28px] sm:max-h-[600px]">
          <div className="vigil-window-glow overflow-hidden rounded-t-[28px] border border-[var(--v-border-strong)] bg-[#070809] shadow-[var(--v-shadow-deep)]">
            <img
              src="/images/vigil-home-preview.png"
              alt="Vigil home dashboard showing panels, Today queue, Memory & Compaction, Provider Context, and Active Configs"
              className="block w-full select-none"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function Connectors() {
  return (
    <section className="vigil-panel vigil-panel-onyx">
      <div className="mx-auto w-full max-w-[1200px] px-5 pt-28 sm:px-8 sm:pt-36">
        <Headline muted="Watch everywhere you work. Gmail and WhatsApp. Calendar and Drive. Linear and GitHub." className="max-w-[24ch]">
          Always with your approval.
        </Headline>
      </div>
      <div id="connectors" className="scroll-mt-24 space-y-5 pb-32 pt-16 sm:pb-40">
        <ConnectorRow />
        <ConnectorRow reverse offset={5} />
      </div>
    </section>
  );
}

function Capabilities() {
  return (
    <section className="vigil-panel vigil-panel-slate">
      <div className={SECTION}>
        <Headline className="max-w-[18ch]">For anyone whose day is bigger than their hours</Headline>
        <div className="mt-16 grid grid-cols-1 gap-x-5 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITIES.map((cap) => {
            const art = CAP_ART[cap.tag];
            return (
              <article key={cap.title}>
                <div
                  className="vigil-media flex aspect-[4/4.4] items-center justify-center"
                  style={{ background: art.bg }}
                  aria-hidden="true"
                >
                  {art.node}
                </div>
                <h3 className="mt-5 text-[16px] font-semibold text-[var(--v-porcelain)]">{cap.tag}</h3>
                <p className="mt-1.5 text-[14px] leading-[1.6] text-[var(--v-text-muted)]">
                  <strong className="font-semibold text-[var(--v-text-secondary)]">{cap.title}</strong>{' '}
                  {cap.body}
                </p>
              </article>
            );
          })}
        </div>
        <div className="mt-16 flex flex-wrap justify-center gap-3">
          <Link to="/login" className="vigil-action-primary h-[48px] px-7 text-[14px]">
            Sign in
          </Link>
          <Link to="/login?mode=pair" className="vigil-action-secondary h-[48px] px-7 text-[14px]">
            Pair a device
          </Link>
        </div>
      </div>
    </section>
  );
}

function ApprovalGate() {
  return (
    <section className="vigil-panel vigil-panel-cobalt">
      <div className={SECTION}>
        <Headline>Meet the gate. Nothing leaves without your word.</Headline>

        <div className="mt-16 grid gap-5 lg:grid-cols-[1.7fr_1fr]">
          <div className="vigil-card">
            <div className="relative flex min-h-[340px] items-center justify-center bg-[radial-gradient(ellipse_60%_70%_at_50%_60%,rgba(144,221,240,0.30),transparent_70%)] px-6 py-12">
              <div className="w-full max-w-[460px] rounded-[22px] bg-[var(--v-porcelain)] p-5 text-[var(--v-on-porcelain)] shadow-[0_30px_60px_rgba(0,0,0,0.5)]">
                <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#2c666e]">
                  Waiting on you
                </p>
                <p className="mt-2 text-[16px] font-semibold leading-snug">
                  Send reply to Sarah about the Q4 budget
                </p>
                <p className="mt-1.5 font-mono text-[12px] text-[#5b6b6f]">
                  gmail.send → sarah@example.com
                </p>
                <div className="mt-5 flex gap-2.5">
                  <span className="rounded-full bg-[#0a090c] px-5 py-2 text-[13px] font-semibold text-white">
                    Approve
                  </span>
                  <span className="rounded-full border border-[#0a090c]/20 px-5 py-2 text-[13px] font-semibold">
                    Hold
                  </span>
                </div>
              </div>
            </div>
            <div className="bg-[#050f2a]/70 p-7">
              <h3 className="text-[17px] font-semibold text-[var(--v-porcelain)]">Your approval, every time</h3>
              <p className="mt-1.5 max-w-[56ch] text-[14.5px] leading-[1.6] text-[var(--v-text-secondary)]">
                Every external action pauses on an Approval Card showing the exact tool, target and
                payload. Approve in one tap, or hold it.
              </p>
            </div>
          </div>

          <div className="vigil-card flex flex-col">
            <div className="flex flex-1 flex-col justify-center gap-3 bg-[radial-gradient(ellipse_70%_60%_at_50%_30%,rgba(144,221,240,0.22),transparent_70%)] p-7">
              {[
                ['Read mail, files, the web', 'Runs on its own'],
                ['Draft a reply or brief', 'Runs on its own'],
                ['Send, post or change anything', 'Waits for you'],
              ].map(([a, b], i) => (
                <div key={a} className="rounded-[18px] bg-white/[0.07] p-4 backdrop-blur">
                  <p className="text-[14px] font-medium text-[var(--v-porcelain)]">{a}</p>
                  <p className={`mt-0.5 text-[12.5px] ${i === 2 ? 'text-[var(--v-frosted)]' : 'text-[var(--v-text-muted)]'}`}>{b}</p>
                </div>
              ))}
            </div>
            <div className="bg-[#050f2a]/70 p-7">
              <h3 className="text-[17px] font-semibold text-[var(--v-porcelain)]">Risk tiers on every connector</h3>
              <p className="mt-1.5 text-[14.5px] leading-[1.6] text-[var(--v-text-secondary)]">
                Read-only work runs freely. Outbound work always asks.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Workflow() {
  return (
    <section id="how" className="vigil-panel vigil-panel-graphite scroll-mt-24">
      <div className={SECTION}>
        <Headline className="text-center">From signal to finished work</Headline>

        <div className="mt-16 grid items-center gap-12 sm:mt-20 lg:grid-cols-[0.9fr_1fr] lg:gap-14">
          <div className="mx-auto flex w-full max-w-[460px] flex-col gap-4 sm:relative sm:block sm:h-[420px]" aria-hidden="true">
            <div
              className="vigil-media flex w-full items-center justify-center px-5 py-7 sm:absolute sm:left-0 sm:top-0 sm:h-[256px] sm:w-[64%] sm:items-start sm:pt-7"
              style={{ background: CAP_ART['Proactive watch'].bg }}
            >
              <div className="w-full max-w-[300px] sm:max-w-none"><MockRow brand="gmail" title="Sarah: Q4 budget" meta="Draft ready" /></div>
            </div>
            <div
              className="vigil-media flex w-full items-center justify-center px-5 py-7 shadow-[0_30px_60px_rgba(0,0,0,0.5)] sm:absolute sm:bottom-0 sm:right-0 sm:h-[256px] sm:w-[64%] sm:items-end sm:pb-7"
              style={{ background: CAP_ART['Delegated work'].bg }}
            >
              <div className="w-full max-w-[300px] sm:max-w-none"><MockChecks items={['Watched', 'Prepared', 'Approved']} /></div>
            </div>
          </div>

          <ol>
            {WORKFLOW.map((step) => (
              <li key={step.step} className="grid grid-cols-[auto_1fr] gap-x-6 border-b border-white/15 py-6 first:pt-0">
                <span className="pt-2 font-mono text-[13px] text-[var(--v-frosted)]">{step.step}</span>
                <div>
                  <h3 className="text-[clamp(1.5rem,2.6vw,2.1rem)] font-light tracking-[-0.025em] text-[var(--v-porcelain)]">
                    {step.title}
                  </h3>
                  <p className="mt-2 max-w-[46ch] text-[14.5px] leading-[1.6] text-[var(--v-text-muted)]">
                    {step.body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Proof() {
  return (
    <section className="vigil-panel vigil-panel-forest">
      <div className={SECTION}>
        <Headline className="mx-auto max-w-[16ch] text-center">There&apos;s no better place to hand off work</Headline>
        <dl className="mt-20 grid grid-cols-1 gap-5 md:grid-cols-2">
          {STATS.map((s) => (
            <div key={s.value} className="vigil-card flex min-h-[260px] flex-col justify-between bg-black/85 p-8 sm:p-10">
              <dt className="text-[clamp(3.4rem,7vw,6rem)] font-light leading-none tracking-[-0.05em] text-[var(--v-porcelain)]">
                {s.value}
              </dt>
              <dd className="mt-10 max-w-[34ch] text-[14px] leading-[1.55] text-[var(--v-text-muted)]">{s.label}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function Faq() {
  return (
    <section id="faq" className="vigil-panel vigil-panel-onyx scroll-mt-24">
      <div className={SECTION}>
        <div className="grid gap-14 lg:grid-cols-[0.8fr_1.4fr]">
          <Headline>Questions, answered</Headline>
          <div className="border-t border-white/15">
            {FAQS.map((faq) => (
              <details key={faq.q} className="group border-b border-white/15 py-6">
                <summary className="flex cursor-pointer list-none items-start justify-between gap-6 text-[19px] font-light leading-snug tracking-[-0.01em] text-[var(--v-porcelain)] [&::-webkit-details-marker]:hidden">
                  {faq.q}
                  <Plus size={22} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[var(--v-frosted)] transition-transform duration-300 group-open:rotate-45" />
                </summary>
                <p className="mt-4 max-w-[60ch] text-[15px] leading-[1.7] text-[var(--v-text-muted)]">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="vigil-panel vigil-panel-platinum">
      <div className="mx-auto w-full max-w-[1200px] px-5 pb-16 pt-28 sm:px-8 sm:pt-36">
        <h2 className="max-w-[14ch] text-[clamp(2.8rem,7vw,6rem)] font-light leading-[0.98] tracking-[-0.045em]">
          Something should be watching your back.
        </h2>
        <p className="mt-8 max-w-[46ch] text-[18px] leading-[1.55] text-[#3b4a4e]">
          Set up Vigil in a minute. Bring your own server, keep your own memory, and stay in
          charge of every action that leaves your desk.
        </p>
        <div className="mt-10 flex flex-wrap items-center gap-3">
          <Link
            to="/login"
            className="inline-flex h-[54px] items-center gap-2 rounded-full bg-[#0a090c] px-8 text-[15px] font-bold text-[#f0edee] transition-transform hover:-translate-y-px active:scale-[0.97]"
          >
            Sign in
            <ArrowRight size={16} strokeWidth={2.2} />
          </Link>
          <Link
            to="/login?mode=pair"
            className="inline-flex h-[54px] items-center rounded-full border border-[#0a090c]/20 px-7 text-[15px] font-semibold text-[#0a090c] transition-colors hover:bg-[#0a090c]/5"
          >
            Pair a device
          </Link>
        </div>

        <footer className="mt-28 flex flex-col items-start justify-between gap-6 border-t border-[#0a090c]/15 pt-8 sm:flex-row sm:items-center">
          <span className="inline-flex items-center gap-2.5 text-[#0a090c]">
            <VigilMark size={26} />
            <span className="text-[21px] leading-none" style={{ fontFamily: 'var(--font-serif)' }}>
              vigil <em className="text-[#5b6b6f]">agent</em>
            </span>
          </span>
          <p className="text-[12px] text-[#5b6b6f]">Open source, self-hostable. Vigil, 2026.</p>
          <nav aria-label="Footer" className="flex items-center gap-6 text-[13px] font-medium text-[#3b4a4e]">
            <a href="#how" className="hover:text-[#0a090c]">How it works</a>
            <a href="#connectors" className="hover:text-[#0a090c]">Connectors</a>
            <a href="#faq" className="hover:text-[#0a090c]">FAQ</a>
            <Link to="/login" className="hover:text-[#0a090c]">Log in</Link>
          </nav>
        </footer>
      </div>
    </section>
  );
}

/** Public landing page at `/`. Stacked colour-world panels with squircle top corners. */
export function LandingRoute() {
  useEffect(() => {
    document.title = 'Vigil — Proactive AI teammate with approval-gated execution';
  }, []);

  return (
    <div className="vigil-landing">
      <LandingNav />
      <main>
        <Hero />
        <Connectors />
        <Capabilities />
        <ApprovalGate />
        <Workflow />
        <Proof />
        <Faq />
        <FinalCta />
      </main>
    </div>
  );
}

export default LandingRoute;
