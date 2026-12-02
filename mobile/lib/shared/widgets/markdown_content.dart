import 'package:flutter/material.dart';
import 'package:flutter_markdown/flutter_markdown.dart';
import 'package:markdown/markdown.dart' show ExtensionSet;

import '../../core/theme/kite_theme.dart';

/// Splits a growing assistant reply into a markdown-stable prefix and a
/// plain-text tail. The prefix ends on a blank line outside an open fence so
/// the markdown parser runs when a block finishes, not on every token.
(String committed, String tail) splitStreamingMarkdown(String text) {
  var fence = 0;
  var lastBlank = -1;
  final n = text.length;
  for (var i = 0; i < n - 1; i++) {
    final unit = text.codeUnitAt(i);
    if (unit == 96 &&
        text.codeUnitAt(i + 1) == 96 &&
        i + 2 < n &&
        text.codeUnitAt(i + 2) == 96) {
      fence++;
      i += 2;
      continue;
    }
    if (fence.isEven && unit == 10 && text.codeUnitAt(i + 1) == 10) {
      lastBlank = i;
    }
  }
  if (lastBlank < 0) return ('', text);
  return (text.substring(0, lastBlank), text.substring(lastBlank + 2));
}

/// GFM markdown body used for assistant messages and artifact previews.
///
/// Caches [MarkdownStyleSheet] per brightness/base-style and precompiles the
/// math block regex so streaming and list scrolling avoid per-frame allocations.
class MarkdownContent extends StatelessWidget {
  const MarkdownContent({
    super.key,
    required this.data,
    this.onTapLink,
    this.selectable = false,
    this.textStyle,
  });

  final String data;
  final void Function(String href, String title)? onTapLink;
  final bool selectable;
  final TextStyle? textStyle;

  static final RegExp _mathBlockRegex = RegExp(r'\$\$(.+?)\$\$', dotAll: true);

  static final Map<int, MarkdownStyleSheet> _sheetCache = {};

  static MarkdownStyleSheet _sheetFor(
    BuildContext context,
    TextStyle baseStyle,
  ) {
    final theme = Theme.of(context);
    final p = context.kite;
    final t = context.kiteType;
    final key = Object.hash(
      theme.brightness,
      baseStyle.fontSize,
      baseStyle.color?.toARGB32(),
      baseStyle.height,
    );
    return _sheetCache.putIfAbsent(key, () {
      return MarkdownStyleSheet.fromTheme(theme).copyWith(
        p: baseStyle,
        a: baseStyle.copyWith(
          color: p.accent,
          decoration: TextDecoration.underline,
          decorationColor: p.accent,
        ),
        h1: t.serifSection.copyWith(fontSize: 26),
        h2: t.cardTitle.copyWith(fontSize: 20),
        h3: t.cardTitle,
        h4: t.title,
        strong: baseStyle.copyWith(fontWeight: FontWeight.w600),
        em: baseStyle.copyWith(fontStyle: FontStyle.italic),
        code: baseStyle.copyWith(
          fontFamily: KiteType.monoFamily,
          fontSize: 12.5,
          backgroundColor: p.text.withValues(alpha: 0.07),
        ),
        codeblockDecoration: BoxDecoration(
          color: p.text.withValues(alpha: 0.06),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: p.border),
        ),
        codeblockPadding: const EdgeInsets.all(12),
        blockquoteDecoration: BoxDecoration(
          border: Border(left: BorderSide(color: p.accent, width: 3)),
        ),
        blockquotePadding: const EdgeInsets.only(left: 12),
        blockquote: baseStyle.copyWith(color: p.textSecondary),
        listBullet: baseStyle,
        listIndent: 18,
        tableBorder: TableBorder.all(color: p.border),
        tableHead: baseStyle.copyWith(fontWeight: FontWeight.w600),
        tableBody: baseStyle,
        horizontalRuleDecoration: BoxDecoration(
          border: Border(top: BorderSide(color: p.border)),
        ),
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final baseStyle = textStyle ?? t.body.copyWith(height: 1.6);

    return MarkdownBody(
      data: _preprocess(data),
      selectable: selectable,
      extensionSet: ExtensionSet.gitHubFlavored,
      onTapLink: onTapLink == null
          ? null
          : (href, title, href2) => onTapLink!(href, title ?? ''),
      styleSheet: _sheetFor(context, baseStyle),
    );
  }

  /// Shields math from GFM interpretation until native KaTeX lands.
  static String _preprocess(String source) {
    if (!source.contains(r'$$')) return source;
    return source.replaceAllMapped(
      _mathBlockRegex,
      (m) => '```\n${m[1]!.trim()}\n```',
    );
  }
}
