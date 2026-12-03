/**
 * InlineApprovalCard: delegates `ask_user` prompts to the interactive A2UI
 * `AskUserQuestionCard`, and renders standard tool approvals with Allow / Reject.
 */
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Check } from 'lucide-react-native';

import {
  AskUserQuestionCard,
  extractAskQuestions,
  type AskDecisionExtras,
} from './AskUserQuestionCard';
import { chatToken } from './chatTokens';
import type { ThemeName, ThemeTokens } from '@/theme/tokens';

const RAW_PRE_MAX_HEIGHT = 176;

export function InlineApprovalCard({
  tool,
  args,
  colors,
  theme,
  approvalId,
  decided = 'pending',
  submittedAnswers,
  onDecide,
}: {
  tool: string;
  args: string;
  colors: ThemeTokens;
  theme: ThemeName;
  approvalId?: string;
  decided?: 'pending' | 'approved' | 'rejected';
  submittedAnswers?: Record<string, unknown>;
  onDecide?: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    extras?: AskDecisionExtras,
  ) => Promise<void> | void;
}) {
  const [localDecision, setLocalDecision] = useState<'approved' | 'rejected' | null>(null);
  const effectiveDecision = localDecision ?? decided;

  const isAskUser = useMemo(() => {
    if (tool === 'ask_user') return true;
    return extractAskQuestions(args) !== null;
  }, [tool, args]);

  if (isAskUser) {
    return (
      <AskUserQuestionCard
        args={args}
        colors={colors}
        theme={theme}
        approvalId={approvalId}
        decidedState={effectiveDecision}
        submittedAnswers={submittedAnswers}
        onDecide={onDecide}
      />
    );
  }

  const decide = (next: 'approved' | 'rejected') => {
    setLocalDecision(next);
    if (approvalId && onDecide) {
      void onDecide(approvalId, next);
    }
  };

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

      {effectiveDecision === 'pending' ? (
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Allow"
            onPress={() => decide('approved')}
            style={({ pressed }) => [
              styles.allow,
              { backgroundColor: chatToken(theme, 'verb-pill-bg') },
              pressed ? { opacity: 0.85 } : null,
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
            style={({ pressed }) => [
              styles.reject,
              {
                backgroundColor: chatToken(theme, 'verb-pill-secondary-bg'),
                borderColor: chatToken(theme, 'verb-pill-secondary-border'),
              },
              pressed ? { opacity: 0.8 } : null,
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
          {effectiveDecision === 'approved' ? 'Approved' : 'Denied'}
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
