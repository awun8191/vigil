/**
 * Markdown body (react-native-markdown-display) with typography relative to
 * the 14px root from chat.md §5, plus the fenced-CodeBlock shell: header row
 * with language label, line count and Copy button (copied flips for 2000ms).
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Markdown from 'react-native-markdown-display';
import { Check, Copy, FileCode2 } from 'lucide-react-native';

import type { ThemeName } from '@/theme/tokens';

interface MarkdownPalette {
  theme: ThemeName;
  text: string;
  secondary: string;
  muted: string;
  border: string;
  insetStrong: string;
}

export function CodeBlock({
  language,
  code,
  palette,
}: {
  language: string;
  code: string;
  palette: MarkdownPalette;
}) {
  const [copied, setCopied] = useState(false);
  const lineCount = code.split('\n').length;
  const dark = palette.theme === 'dark';

  const onCopy = () => {
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <View
      style={[
        styles.codeOuter,
        {
          backgroundColor: palette.insetStrong,
          borderColor: palette.border,
        },
      ]}
    >
      <View style={[styles.codeInner, { borderColor: palette.border }]}>
        <View style={[styles.codeHeader, { borderBottomColor: palette.border }]}>
          <FileCode2 size={13} strokeWidth={1.6} color={palette.muted} />
          <Text style={[styles.codeLang, { color: palette.text }]}>{language}</Text>
          {lineCount > 1 ? (
            <View
              style={[styles.codeLines, { backgroundColor: palette.insetStrong }]}
            >
              <Text style={[styles.codeLinesText, { color: palette.muted }]}>
                {lineCount} lines
              </Text>
            </View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copied ? 'Copied code' : 'Copy code to clipboard'}
            onPress={onCopy}
            style={styles.codeCopy}
          >
            {copied ? (
              <Check size={12} strokeWidth={2} color={palette.text} />
            ) : (
              <Copy size={12} strokeWidth={1.5} color={palette.muted} />
            )}
            <Text
              style={[
                styles.codeCopyText,
                { color: copied ? palette.text : palette.muted },
              ]}
            >
              {copied ? 'Copied' : 'Copy'}
            </Text>
          </Pressable>
        </View>
        <View
          style={[
            styles.codeBody,
            {
              backgroundColor: dark
                ? 'rgba(255,255,255,0.04)'
                : 'rgba(20,21,23,0.04)',
            },
          ]}
        >
          <Text style={[styles.codeText, { color: palette.text }]}>{code}</Text>
        </View>
      </View>
    </View>
  );
}

export function ChatMarkdown({
  content,
  palette,
  code,
}: {
  content: string;
  palette: MarkdownPalette;
  code?: { language: string; code: string };
}) {
  const rules = {
    // Render fenced blocks through the inventory CodeBlock shell.
    fence: (node: any) => {
      const language = String(node?.sourceInfo ?? 'text').toUpperCase() || 'TEXT';
      const text = String(node?.content ?? '').replace(/\n$/, '');
      return (
        <CodeBlock
          key={node?.key ?? language}
          language={language}
          code={text}
          palette={palette}
        />
      );
    },
  };

  return (
    <View>
      <Markdown
        style={markdownStyles(palette)}
        rules={rules as never}
        mergeStyle
      >
        {content}
      </Markdown>
      {code ? (
        <CodeBlock language={code.language} code={code.code} palette={palette} />
      ) : null}
    </View>
  );
}

function markdownStyles(p: MarkdownPalette) {
  const body = {
    color: p.text,
    fontSize: 14,
    lineHeight: 18.9,
  };
  return {
    body,
    paragraph: { marginBottom: 10, lineHeight: 18.9 },
    heading1: {
      color: p.text,
      fontSize: 18.9,
      fontWeight: '600' as const,
      letterSpacing: -0.38,
      marginTop: 24,
      marginBottom: 12,
    },
    heading2: {
      color: p.text,
      fontSize: 16.5,
      fontWeight: '600' as const,
      letterSpacing: -0.25,
      marginTop: 20,
      marginBottom: 10,
    },
    heading3: {
      color: p.text,
      fontSize: 14.8,
      fontWeight: '600' as const,
      letterSpacing: -0.15,
      marginTop: 16,
      marginBottom: 8,
    },
    heading4: {
      color: p.muted,
      fontSize: 13.4,
      fontWeight: '600' as const,
      textTransform: 'uppercase' as const,
      letterSpacing: 0.54,
      marginTop: 12,
      marginBottom: 6,
    },
    bullet_list: { marginBottom: 10 },
    ordered_list: { marginBottom: 10 },
    list_item: { ...body, paddingLeft: 2, marginBottom: 4 },
    strong: { color: p.text, fontWeight: '600' as const },
    em: { color: p.text },
    link: { color: p.text, fontWeight: '500' as const },
    blockquote: {
      color: p.muted,
      fontSize: 13.4,
      borderLeftWidth: 3,
      borderLeftColor: p.border,
      paddingLeft: 12,
      paddingVertical: 10,
      marginVertical: 14,
    },
    code_inline: {
      color: p.text,
      fontSize: 12,
      fontWeight: '500' as const,
      backgroundColor: p.insetStrong,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    fence: { ...body },
    code_block: { ...body },
  };
}

const styles = StyleSheet.create({
  codeOuter: {
    marginVertical: 16,
    borderRadius: 20,
    borderWidth: 1,
    padding: 4,
  },
  codeInner: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  codeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  codeLang: {
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.88,
    flex: 1,
  },
  codeLines: {
    borderRadius: 9999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  codeLinesText: {
    fontFamily: 'monospace',
    fontSize: 10,
  },
  codeCopy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 7,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  codeCopyText: {
    fontSize: 11,
    fontWeight: '500',
  },
  codeBody: {
    padding: 14,
  },
  codeText: {
    fontFamily: 'monospace',
    fontSize: 13,
    lineHeight: 21.5,
  },
});
