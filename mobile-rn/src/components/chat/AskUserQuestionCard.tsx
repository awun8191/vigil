/**
 * Interactive A2UI Question Card for `ask_user` prompts on mobile-rn.
 *
 * Parity with `web/src/components/chat/AskUserQuestionCard.tsx`:
 * - Supports stacked `questions[]` and legacy single `{question, options}` payloads
 * - Single-select (radio) and multi-select (checkbox) interactive choice cards
 * - Highlights `recommended_default` badge without locking the user in
 * - Always provides a custom text input ("Type another option or add details...")
 * - Sends `{ decision: 'approved', answers, decision_note }` on Confirm and
 *   `{ decision: 'rejected', decision_note }` on Skip
 * - Collapses into a clean Answered / Skipped summary after submission
 */
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Check, Sparkles, X } from 'lucide-react-native';

import { chatToken } from './chatTokens';
import type { ThemeName, ThemeTokens } from '@/theme/tokens';

export interface QuestionOptionItem {
  label: string;
  description: string | null;
}

export interface StackedQuestionItem {
  id: string;
  header: string | null;
  question: string;
  options: QuestionOptionItem[];
  multiSelect: boolean;
  recommendedDefault: string | null;
}

export interface AskDecisionExtras {
  answers?: Record<string, unknown>;
  decisionNote?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeOptions(raw: unknown): QuestionOptionItem[] {
  if (!Array.isArray(raw)) return [];
  const out: QuestionOptionItem[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ label: item.trim(), description: null });
      continue;
    }
    const rec = asRecord(item);
    if (!rec) continue;
    const labelRaw = rec['label'] ?? rec['title'] ?? rec['name'] ?? rec['value'];
    const label = typeof labelRaw === 'string' ? labelRaw.trim() : '';
    if (!label) continue;
    const descRaw = rec['description'] ?? rec['detail'];
    const description =
      typeof descRaw === 'string' && descRaw.trim() ? descRaw.trim() : null;
    out.push({ label, description });
  }
  return out;
}

export function extractAskQuestions(argsJson: string): {
  questions: StackedQuestionItem[];
  context: string | null;
} | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(argsJson) as unknown;
  } catch {
    return null;
  }
  const args = asRecord(parsed);
  if (!args) return null;

  const context =
    typeof args['context'] === 'string' && args['context'].trim()
      ? args['context'].trim()
      : null;

  if (Array.isArray(args['questions']) && args['questions'].length > 0) {
    const list: StackedQuestionItem[] = [];
    args['questions'].forEach((raw, idx) => {
      const rec = asRecord(raw);
      if (!rec) return;
      const question =
        typeof rec['question'] === 'string' ? rec['question'].trim() : '';
      const options = normalizeOptions(rec['options']);
      if (!question && options.length === 0) return;
      const recDefault =
        typeof rec['recommended_default'] === 'string' &&
        rec['recommended_default'].trim()
          ? rec['recommended_default'].trim()
          : typeof rec['recommended'] === 'string' && rec['recommended'].trim()
            ? rec['recommended'].trim()
            : null;
      const header =
        typeof rec['header'] === 'string' && rec['header'].trim()
          ? rec['header'].trim()
          : typeof rec['title'] === 'string' && rec['title'].trim()
            ? rec['title'].trim()
            : null;
      const id =
        typeof rec['id'] === 'string' && rec['id'].trim()
          ? rec['id'].trim()
          : `q_${idx + 1}`;
      list.push({
        id,
        header,
        question,
        options,
        multiSelect: Boolean(rec['multi_select']),
        recommendedDefault: recDefault,
      });
    });
    if (list.length > 0) return { questions: list, context };
  }

  const singleQ =
    typeof args['question'] === 'string' ? args['question'].trim() : '';
  const singleOpts = normalizeOptions(args['options']);
  if (!singleQ && singleOpts.length === 0) return null;

  const recDefault =
    typeof args['recommended_default'] === 'string' &&
    args['recommended_default'].trim()
      ? args['recommended_default'].trim()
      : null;

  return {
    context,
    questions: [
      {
        id: 'q_1',
        header:
          typeof args['header'] === 'string' && args['header'].trim()
            ? args['header'].trim()
            : null,
        question: singleQ,
        options: singleOpts,
        multiSelect: Boolean(args['multi_select']),
        recommendedDefault: recDefault,
      },
    ],
  };
}

export function AskUserQuestionCard({
  args,
  colors,
  theme,
  approvalId,
  decidedState = 'pending',
  submittedAnswers,
  onDecide,
}: {
  args: string;
  colors: ThemeTokens;
  theme: ThemeName;
  approvalId?: string;
  decidedState?: 'pending' | 'approved' | 'rejected';
  submittedAnswers?: Record<string, unknown>;
  onDecide?: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    extras?: AskDecisionExtras,
  ) => Promise<void> | void;
}) {
  const parsed = useMemo(() => extractAskQuestions(args), [args]);
  const questions = useMemo(() => parsed?.questions ?? [], [parsed]);
  const contextText = parsed?.context ?? null;

  // Pre-select `recommended_default` if provided so the user can confirm in 1 tap or tap any other choice.
  const [selections, setSelections] = useState<Record<string, string[]>>(() => {
    const init: Record<string, string[]> = {};
    for (const q of questions) {
      if (q.recommendedDefault) {
        const match = q.options.find(
          (o) => o.label.toLowerCase() === q.recommendedDefault!.toLowerCase(),
        );
        init[q.id] = match ? [match.label] : [];
      } else {
        init[q.id] = [];
      }
    }
    return init;
  });
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [localDecision, setLocalDecision] = useState<'approved' | 'rejected' | null>(null);
  const [localAnswers, setLocalAnswers] = useState<Record<string, unknown> | null>(null);

  const effectiveStatus = localDecision ?? decidedState;
  const effectiveAnswers = localAnswers ?? submittedAnswers ?? null;

  if (questions.length === 0) return null;

  const toggleOption = (q: StackedQuestionItem, label: string) => {
    if (effectiveStatus !== 'pending' || submitting) return;
    setSelections((prev) => {
      const current = prev[q.id] ?? [];
      if (q.multiSelect) {
        const exists = current.includes(label);
        return {
          ...prev,
          [q.id]: exists ? current.filter((item) => item !== label) : [...current, label],
        };
      }
      const isSame = current.length === 1 && current[0] === label;
      return {
        ...prev,
        [q.id]: isSame ? [] : [label],
      };
    });
  };

  const setCustomText = (qId: string, text: string) => {
    if (effectiveStatus !== 'pending' || submitting) return;
    setCustomInputs((prev) => ({ ...prev, [qId]: text }));
  };

  const hasAnyAnswer = questions.some((q) => {
    const picked = selections[q.id] ?? [];
    const custom = (customInputs[q.id] ?? '').trim();
    return picked.length > 0 || custom.length > 0;
  });

  const handleConfirm = async () => {
    if (!approvalId || !onDecide || !hasAnyAnswer || effectiveStatus !== 'pending' || submitting) {
      return;
    }
    const answersPayload: Record<string, unknown> = {};
    for (const q of questions) {
      const picked = selections[q.id] ?? [];
      const custom = (customInputs[q.id] ?? '').trim();
      const combined = custom ? [...picked, custom] : picked;
      const key = q.header || q.id;
      answersPayload[key] = q.multiSelect ? combined : (combined[0] ?? '');
    }

    setSubmitting(true);
    setLocalAnswers(answersPayload);
    setLocalDecision('approved');
    try {
      await onDecide(approvalId, 'approved', {
        answers: answersPayload,
        decisionNote: JSON.stringify({ answers: answersPayload }),
      });
    } catch {
      setLocalDecision(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    if (!approvalId || !onDecide || effectiveStatus !== 'pending' || submitting) {
      return;
    }
    setSubmitting(true);
    setLocalDecision('rejected');
    try {
      await onDecide(approvalId, 'rejected', {
        decisionNote: 'User skipped answering the questions.',
      });
    } catch {
      setLocalDecision(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View
      testID="ask-user-question-card"
      style={[
        styles.card,
        {
          backgroundColor: colors['hark-card-bg'],
          borderColor: colors['hark-card-border'],
        },
      ]}
    >
      {/* Header badge */}
      <View style={styles.topRow}>
        <View style={styles.badgeLeft}>
          <Sparkles size={13} strokeWidth={1.9} color={colors['text-muted']} />
          <Text style={[styles.badgeLabel, { color: colors['text-muted'] }]}>
            {questions.length > 1 ? 'Questions from Vigil' : 'Question from Vigil'}
          </Text>
        </View>

        {effectiveStatus === 'approved' ? (
          <View style={[styles.statusChip, { backgroundColor: colors['panel-inset-strong'] }]}>
            <Check size={12} strokeWidth={2.2} color={colors['signal-emerald']} />
            <Text style={[styles.statusChipText, { color: colors.text }]}>Answered</Text>
          </View>
        ) : effectiveStatus === 'rejected' ? (
          <View style={[styles.statusChip, { backgroundColor: colors['panel-inset-strong'] }]}>
            <X size={12} strokeWidth={2.2} color={colors['signal-vermilion']} />
            <Text style={[styles.statusChipText, { color: colors['signal-vermilion'] }]}>
              Skipped
            </Text>
          </View>
        ) : null}
      </View>

      {contextText ? (
        <Text style={[styles.contextText, { color: colors['text-secondary'] }]}>
          {contextText}
        </Text>
      ) : null}

      {/* Decided compact summary */}
      {effectiveStatus !== 'pending' ? (
        <View style={styles.answeredStack}>
          {questions.map((q) => {
            const val =
              effectiveAnswers?.[q.header || q.id] ?? effectiveAnswers?.[q.id];
            const displayVal =
              effectiveStatus === 'rejected'
                ? 'Skipped'
                : Array.isArray(val)
                  ? val.join(', ')
                  : typeof val === 'string' && val.trim()
                    ? val
                    : 'Answered';
            return (
              <View key={q.id} style={styles.answeredItem}>
                {q.question ? (
                  <Text style={[styles.answeredQuestion, { color: colors['text-secondary'] }]}>
                    {q.question}
                  </Text>
                ) : null}
                <View
                  style={[
                    styles.answeredValueBox,
                    {
                      backgroundColor: colors['panel-inset-strong'],
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.answeredValueText, { color: colors.text }]}>
                    {displayVal}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        /* Interactive pending A2UI form */
        <View style={styles.questionsStack}>
          {questions.map((q, qIdx) => {
            const picked = selections[q.id] ?? [];
            const customVal = customInputs[q.id] ?? '';
            return (
              <View
                key={q.id}
                style={[
                  styles.questionBlock,
                  qIdx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14 } : null,
                ]}
              >
                {q.header ? (
                  <Text style={[styles.kicker, { color: colors['text-muted'] }]}>
                    {q.header}
                  </Text>
                ) : null}
                {q.question ? (
                  <Text style={[styles.prompt, { color: colors.text }]}>{q.question}</Text>
                ) : null}
                {q.multiSelect ? (
                  <Text style={[styles.multiHint, { color: colors['text-muted'] }]}>
                    Select all that apply
                  </Text>
                ) : null}

                {q.options.length > 0 ? (
                  <View style={styles.optionsList}>
                    {q.options.map((opt) => {
                      const selected = picked.includes(opt.label);
                      const isRec =
                        q.recommendedDefault !== null &&
                        q.recommendedDefault.toLowerCase() === opt.label.toLowerCase();
                      return (
                        <Pressable
                          key={opt.label}
                          accessibilityRole={q.multiSelect ? 'checkbox' : 'radio'}
                          accessibilityState={{ checked: selected, selected }}
                          onPress={() => toggleOption(q, opt.label)}
                          style={({ pressed }) => [
                            styles.optionCard,
                            {
                              backgroundColor: selected
                                ? colors['panel-inset-strong']
                                : colors['panel-inset'],
                              borderColor: selected
                                ? colors['chrome-active-bg']
                                : colors.border,
                            },
                            pressed ? { opacity: 0.82 } : null,
                          ]}
                        >
                          <View
                            style={[
                              q.multiSelect ? styles.checkboxOuter : styles.radioOuter,
                              {
                                borderColor: selected
                                  ? colors['chrome-active-bg']
                                  : colors['border-strong'],
                                backgroundColor:
                                  selected && q.multiSelect
                                    ? colors['chrome-active-bg']
                                    : 'transparent',
                              },
                            ]}
                          >
                            {selected ? (
                              q.multiSelect ? (
                                <Check
                                  size={11}
                                  strokeWidth={2.6}
                                  color={colors['chrome-active-ink']}
                                />
                              ) : (
                                <View
                                  style={[
                                    styles.radioInner,
                                    { backgroundColor: colors['chrome-active-bg'] },
                                  ]}
                                />
                              )
                            ) : null}
                          </View>

                          <View style={styles.optionBody}>
                            <View style={styles.optionTitleRow}>
                              <Text style={[styles.optionLabel, { color: colors.text }]}>
                                {opt.label}
                              </Text>
                              {isRec ? (
                                <View
                                  style={[
                                    styles.recBadge,
                                    { backgroundColor: colors['panel-inset-strong'] },
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.recBadgeText,
                                      { color: colors['text-secondary'] },
                                    ]}
                                  >
                                    Recommended
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                            {opt.description ? (
                              <Text
                                style={[
                                  styles.optionDesc,
                                  { color: colors['text-secondary'] },
                                ]}
                              >
                                {opt.description}
                              </Text>
                            ) : null}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}

                <TextInput
                  value={customVal}
                  onChangeText={(text) => setCustomText(q.id, text)}
                  placeholder={
                    q.options.length > 0
                      ? 'Type another option or add details...'
                      : 'Type your answer...'
                  }
                  placeholderTextColor={colors['text-muted']}
                  multiline
                  style={[
                    styles.customInput,
                    {
                      color: colors.text,
                      backgroundColor: colors['panel-inset'],
                      borderColor: customVal.trim()
                        ? colors['border-strong']
                        : colors.border,
                    },
                  ]}
                />
              </View>
            );
          })}

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Skip question"
              disabled={submitting}
              onPress={() => void handleSkip()}
              style={({ pressed }) => [
                styles.skipBtn,
                {
                  backgroundColor: chatToken(theme, 'verb-pill-secondary-bg'),
                  borderColor: chatToken(theme, 'verb-pill-secondary-border'),
                  opacity: submitting ? 0.5 : pressed ? 0.78 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.skipText,
                  { color: chatToken(theme, 'verb-pill-secondary-text') },
                ]}
              >
                Skip
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={questions.length > 1 ? 'Confirm answers' : 'Confirm'}
              disabled={!hasAnyAnswer || submitting}
              onPress={() => void handleConfirm()}
              style={({ pressed }) => [
                styles.confirmBtn,
                {
                  backgroundColor: colors['chrome-active-bg'],
                  opacity: !hasAnyAnswer || submitting ? 0.42 : pressed ? 0.85 : 1,
                },
              ]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={colors['chrome-active-ink']} />
              ) : (
                <>
                  <Check size={14} strokeWidth={2.2} color={colors['chrome-active-ink']} />
                  <Text
                    style={[styles.confirmText, { color: colors['chrome-active-ink'] }]}
                  >
                    {questions.length > 1 ? 'Confirm answers' : 'Confirm'}
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 24,
    padding: 18,
    marginVertical: 6,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  badgeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badgeLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusChipText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  contextText: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 10,
  },
  questionsStack: {
    gap: 14,
  },
  questionBlock: {
    gap: 8,
  },
  kicker: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  prompt: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  },
  multiHint: {
    fontSize: 11.5,
  },
  optionsList: {
    gap: 8,
    marginTop: 4,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderWidth: 1.25,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  radioOuter: {
    width: 19,
    height: 19,
    borderRadius: 9.5,
    borderWidth: 1.8,
    marginTop: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  checkboxOuter: {
    width: 19,
    height: 19,
    borderRadius: 6,
    borderWidth: 1.8,
    marginTop: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  optionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionLabel: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
    flexShrink: 1,
  },
  recBadge: {
    borderRadius: 9999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  recBadgeText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  optionDesc: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  customInput: {
    marginTop: 4,
    minHeight: 42,
    maxHeight: 110,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 13.5,
    lineHeight: 19,
  },
  divider: {
    height: 1,
    width: '100%',
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  skipBtn: {
    height: 40,
    borderRadius: 9999,
    borderWidth: 1,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  confirmBtn: {
    flex: 1,
    height: 40,
    borderRadius: 9999,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  answeredStack: {
    gap: 10,
  },
  answeredItem: {
    gap: 6,
  },
  answeredQuestion: {
    fontSize: 13,
    fontWeight: '500',
  },
  answeredValueBox: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  answeredValueText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
});
