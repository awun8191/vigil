/**
 * Typed fixture conversation for the Chat screen — TODO(api): replace with
 * live query data once the network layer lands. Copy mirrors the website
 * screenshots: a LaTeX-flavoured assistant line, two attachment chips, a
 * user question, and a Python code block.
 */

export type ChatRole = 'user' | 'assistant';

export interface ChatAttachment {
  name: string;
  kind: 'pdf' | 'csv';
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  /** Day divider label emitted before this message when the day changes. */
  day?: string;
  text: string;
  time: string;
  /** ISO timestamp the row was created; drives day dividers for live rows. */
  createdAt?: string;
  /** Completed-run steps rendered inside the assistant bubble. */
  steps?: CapsuleStep[];
  attachments?: ChatAttachment[];
  /** Renders the Python CodeBlock fixture below the markdown body. */
  codeBlock?: { language: string; code: string };
  failed?: string;
  sending?: boolean;
}

export interface CapsuleStep {
  id: string;
  kind: 'thought' | 'bash' | 'web';
  state: 'running' | 'pending' | 'ok' | 'error';
  /** Header line copy, verbatim from chat.md §6. */
  title: string;
  detail?: string;
  output?: string;
}

// TODO(api): derive from session timestamps instead of a literal.
export const FIXTURE_DAY = 'Tuesday, December 2';

// TODO(api): stream from the run pipeline; static snapshot for UI parity.
export const FIXTURE_MESSAGES: ChatMessage[] = [
  {
    id: 'm1',
    role: 'user',
    day: FIXTURE_DAY,
    text: 'Please inspect the attached file(s) and help me with them.',
    time: '9:41 AM',
    attachments: [
      { name: 'report-q3.pdf', kind: 'pdf' },
      { name: 'spend.csv', kind: 'csv' },
    ],
  },
  {
    id: 'm2',
    role: 'assistant',
    text: 'Both files are in. The spend integral comes out to $\\int_0^1 x^2 dx = 1/3$, so the forecast line holds — I will break the top lines out below.',
    time: '9:42 AM',
  },
  {
    id: 'm3',
    role: 'user',
    text: 'Can you summarize the spend and show the top lines as code?',
    time: '9:43 AM',
  },
  {
    id: 'm4',
    role: 'assistant',
    text: 'Top three lines by spend are travel, infra, and tooling. Reusable snippet:',
    time: '9:44 AM',
    codeBlock: {
      language: 'PYTHON',
      code: 'import csv\nwith open("spend.csv") as f:\n    rows = sorted(csv.DictReader(f), key=lambda r: float(r["amount"]), reverse=True)',
    },
  },
];

// TODO(api): subscribe to run steps; static snapshot for UI parity.
export const FIXTURE_STEPS: CapsuleStep[] = [
  {
    id: 's1',
    kind: 'thought',
    state: 'ok',
    title: 'Read both attachments and planned the summary.',
  },
  {
    id: 's2',
    kind: 'bash',
    state: 'ok',
    title: 'Running $ python scripts/summarize_spend.py',
    detail: '$ python scripts/summarize_spend.py',
    output: 'travel  48,210\ninfra   31,904\ntooling 12,377',
  },
  {
    id: 's3',
    kind: 'web',
    state: 'running',
    title: 'Searched “q3 travel benchmark”',
    detail: '“q3 travel benchmark”',
  },
];

// TODO(api): wire to the approvals queue; static pending prompt for parity.
export const FIXTURE_APPROVAL = {
  tool: 'sandbox_exec',
  args: '{\n  "command": "python scripts/summarize_spend.py",\n  "workdir": "/workspace"\n}',
} as const;

export const FIXTURE_STREAMING_TEXT = 'Synthesizing the summary from both files';
