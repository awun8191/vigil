/**
 * InlineApprovalCard: approval-surface recipe (approval-bg fill, 1px
 * approval-border, radius 24, blur 24) with Allow (primary verb pill) and
 * Reject (secondary verb pill, h-9 rounded-full) actions.
 *
 * Live-payload containment: ask_user approvals arrive as
 * `{questions: [{id, header, question, options: [{label, description}], ...}]}`
 * (or the legacy single `{question, options}` shape). Those render as
 * structured, line-capped rows so long labels and descriptions can never
 * collide. Every other tool keeps the documented scrollable pre block
 * (max-h-44) of pretty-printed JSON. The raw approval JSON is never
 * reshaped — the card adapts to it.
 */
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Check } from 'lucide-react-native';

import { chatToken } from './chatTokens';
import type { ThemeName, ThemeTokens } from '@/theme/tokens';

/** Documented raw-args geometry: max-h-44 scrollable pre block. */
const RAW_PRE_MAX_HEIGHT = 176;

interface AskOption {
  label: string;
  description: string | null;
}

interface AskQuestion {
  key: string;
  header: string | null;
  question: string | null;
  options: AskOption[];
  recommended: string | null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeOption(value: unknown): AskOption | null {
  const record = asRecord(value);
  if (!record) return null;
  const label = asText(record['label']) ?? asText(record['title']) ?? asText(record['name']);
  if (label === null) return null;
  return { label, description: asText(record['description']) ?? asText(record['detail']) };
}

function normalizeQuestion(value: unknown, index: number, total: number): AskQuestion | null {
  const record = asRecord(value);
  if (!record) return null;
  const rawOptions = Array.isArray(record['options']) ? record['options'] : [];
  const options: AskOption[] = [];
  for (const raw of rawOptions) {
    const option = normalizeOption(raw);
    if (option) options.push(option);
  }
  const question = asText(record['question']);
  if (options.length === 0 && question === null) return null;
  const header = asText(record['header']) ?? asText(record['title']);
  const id = asText(record['id']);
  return {
    key: id ?? `q${index}`,
    header: header ?? (total > 1 ? `Question ${index + 1}` : null),
    question,
    options,
    recommended: asText(record['recommended_default']) ?? asText(record['recommended']),
  };
}

/**
 * Parse an ask_user args payload without reshaping it. Returns the question
 * list for `{questions: [...]}` and the legacy single `{question, options}`
 * shape, otherwise null (generic scrollable pre applies).
 */
function parseAskQuestions(args: string): AskQuestion[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(args) as unknown;
  } catch {
    return null;
  }
  const record = asRecord(raw);
  if (!record) return null;
  const questions = record['questions'];
  if (Array.isArray(questions)) {
    const parsed: AskQuestion[] = [];
    questions.forEach((entry, index) => {
      const normalized = normalizeQuestion(entry, index, questions.length);
      if (normalized) parsed.push(normalized);
    });
    return parsed.length > 0 ? parsed : null;
  }
  if (Array.isArray(record['options']) || typeof record['question'] === 'string') {
    const single = normalizeQuestion(record, 0, 1);
    return single ? [single] : null;
  }
  return null;
}

export function InlineApprovalCard({
  tool,
  args,
  colors,
  theme,
  approvalId,
  onDecide,
}: {
  tool: string;
  args: string;
  colors: ThemeTokens;
  theme: ThemeName;
  /** Live approval id; when set, Allow/Reject posts the decision. */
  approvalId?: string;
  onDecide?: (approvalId: string, decision: 'approved' | 'rejected') => void;
}) {
  const [decision, setDecision] = useState<'pending' | 'approved' | 'rejected'>(
    'pending',
  );

  const decide = (next: 'approved' | 'rejected') => {
    if (approvalId && onDecide) onDecide(approvalId, next);
    setDecision(next);
  };

  const askQuestions = useMemo(() => parseAskQuestions(args), [args]);

  return (
    <View
      testID="inline-approval-card"
      style={[
        styles.surface,
        {
          backgroundColor: chatToken(theme, 'approval-bg'),
          borderColor: chatToken(theme, 'approval-border'),
        },
      ]}
    >
      <BlurView intensity={24} tint={theme === 'dark' ? 'dark' : 'light'} style={styles.blurFill} />
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
          Approval Required
        </Text>
        <View style={[styles.toolChip, { backgroundColor: colors['panel-inset-strong'] }]}>
          <Text
            style={[styles.toolChipText, { color: colors['text-muted'] }]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {tool || 'action_execution'}
          </Text>
        </View>
      </View>
      {askQuestions ? (
        <View style={[styles.argsBlock, { backgroundColor: colors['panel-inset-strong'] }]}>
          <Text style={[styles.argsLabel, { color: colors['text-muted'] }]} numberOfLines={1}>
            {tool}
          </Text>
          {askQuestions.map((entry) => (
            <View key={entry.key} style={styles.askQuestion}>
              {entry.header ? (
                <Text style={[styles.askKicker, { color: colors['text-muted'] }]} numberOfLines={1}>
                  {entry.header}
                </Text>
              ) : null}
              {entry.question ? (
                <Text
                  style={[styles.askPrompt, { color: colors.text }]}
                  numberOfLines={4}
                  ellipsizeMode="tail"
                >
                  {entry.question}
                </Text>
              ) : null}
              {entry.options.map((option) => {
                const recommended =
                  entry.recommended !== null && entry.recommended === option.label;
                return (
                  <View key={option.label} style={styles.optRow}>
                    <View style={[styles.optDot, { backgroundColor: colors['text-muted'] }]} />
                    <View style={styles.optBody}>
                      <View style={styles.optLabelRow}>
                        <Text
                          style={[styles.optLabel, { color: colors.text }]}
                          numberOfLines={2}
                          ellipsizeMode="tail"
                        >
                          {option.label}
                        </Text>
                        {recommended ? (
                          <View
                            style={[
                              styles.optTag,
                              { backgroundColor: colors['panel-inset'] },
                            ]}
                          >
                            <Text
                              style={[styles.optTagText, { color: colors['text-muted'] }]}
                              numberOfLines={1}
                            >
                              Recommended
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      {option.description ? (
                        <Text
                          style={[styles.optDesc, { color: colors['text-secondary'] }]}
                          numberOfLines={3}
                          ellipsizeMode="tail"
                        >
                          {option.description}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      ) : (
        <View style={[styles.argsBlock, { backgroundColor: colors['panel-inset-strong'] }]}>
          <Text style={[styles.argsLabel, { color: colors['text-muted'] }]} numberOfLines={1}>
            {tool}
          </Text>
          {args ? (
            <ScrollView
              style={styles.argsScroll}
              contentContainerStyle={styles.argsScrollContent}
              nestedScrollEnabled
              showsVerticalScrollIndicator
            >
              <Text style={[styles.argsPre, { color: colors['text-secondary'] }]}>
                {args}
              </Text>
            </ScrollView>
          ) : (
            <Text style={[styles.argsPre, { color: colors['text-muted'] }]}>
              No arguments passed
            </Text>
          )}
        </View>
      )}
      {decision === 'pending' ? (
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Allow"
            onPress={() => decide('approved')}
            style={[
              styles.allow,
              { backgroundColor: chatToken(theme, 'verb-pill-bg') },
            ]}
          >
            <Check size={14} strokeWidth={2} color={chatToken(theme, 'verb-pill-text')} />
            <Text style={[styles.allowText, { color: chatToken(theme, 'verb-pill-text') }]}>
              Allow
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reject"
            onPress={() => decide('rejected')}
            style={[
              styles.reject,
              {
                backgroundColor: chatToken(theme, 'verb-pill-secondary-bg'),
                borderColor: chatToken(theme, 'verb-pill-secondary-border'),
              },
            ]}
          >
            <Text
              style={[
                styles.rejectText,
                { color: chatToken(theme, 'verb-pill-secondary-text') },
              ]}
            >
              Reject
            </Text>
          </Pressable>
        </View>
      ) : (
        <Text style={[styles.decided, { color: colors['text-muted'] }]}>
          {decision === 'approved' ? 'Approved' : 'Denied'}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    width: '100%',
    minWidth: 0,
    flexShrink: 1,
    marginVertical: 10,
    borderWidth: 1,
    borderRadius: 24,
    padding: 20,
    overflow: 'hidden',
  },
  blurFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    fontSize: 14.5,
    fontWeight: '600',
    letterSpacing: -0.15,
    flexShrink: 1,
  },
  toolChip: {
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '100%',
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  toolChipText: {
    fontSize: 11,
    fontWeight: '500',
  },
  argsBlock: {
    marginTop: 14,
    minWidth: 0,
    overflow: 'hidden',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  argsLabel: {
    fontSize: 11,
    fontWeight: '500',
  },
  argsScroll: {
    marginTop: 6,
    maxHeight: RAW_PRE_MAX_HEIGHT,
  },
  argsScrollContent: {
    flexGrow: 0,
  },
  argsPre: {
    fontFamily: 'monospace',
    fontSize: 12,
    lineHeight: 18,
  },
  askQuestion: {
    marginTop: 10,
  },
  askKicker: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  askPrompt: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
  },
  optRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    minWidth: 0,
  },
  optDot: {
    width: 6,
    height: 6,
    borderRadius: 9999,
    marginTop: 6,
    marginRight: 8,
    opacity: 0.6,
    flexShrink: 0,
  },
  optBody: {
    flex: 1,
    minWidth: 0,
  },
  optLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 8,
  },
  optLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
  },
  optTag: {
    flexShrink: 0,
    borderRadius: 9999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  optTagText: {
    fontSize: 10,
    fontWeight: '600',
  },
  optDesc: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    marginTop: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  allow: {
    flex: 1,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 9999,
    paddingHorizontal: 20,
  },
  allowText: {
    fontSize: 13,
    fontWeight: '600',
  },
  reject: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 20,
  },
  rejectText: {
    fontSize: 13,
    fontWeight: '500',
  },
  decided: {
    marginTop: 16,
    fontSize: 12,
    fontWeight: '500',
  },
});
