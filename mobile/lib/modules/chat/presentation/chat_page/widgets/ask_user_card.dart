import 'package:flutter/material.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_controls.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../data/models/chat_models.dart';

/// Structured `ask_user` card matching `AskUserQuestionCard.tsx`:
/// supports single-select and multi-select option pills with descriptions &
/// recommended default badge, freeform custom details input, Skip and Confirm.
class AskUserCard extends StatefulWidget {
  const AskUserCard({
    super.key,
    required this.approval,
    required this.onDecided,
    required this.onReject,
  });

  final ApprovalRequestDto approval;
  final ValueChanged<Map<String, dynamic>> onDecided;
  final VoidCallback onReject;

  @override
  State<AskUserCard> createState() => _AskUserCardState();
}

class _OptionItem {
  const _OptionItem({required this.label, this.description});

  final String label;
  final String? description;
}

class _QuestionSpec {
  const _QuestionSpec({
    required this.id,
    required this.question,
    required this.options,
    this.header,
    this.multiSelect = false,
    this.recommendedDefault,
  });

  final String id;
  final String? header;
  final String question;
  final List<_OptionItem> options;
  final bool multiSelect;
  final String? recommendedDefault;
}

class _AskUserCardState extends State<AskUserCard> {
  late final List<_QuestionSpec> _questions;
  late final List<TextEditingController> _controllers;
  final Map<String, Set<String>> _selections = {};

  @override
  void initState() {
    super.initState();
    _questions = _extractQuestions(widget.approval.arguments);
    _controllers = List.generate(
      _questions.length,
      (_) => TextEditingController(),
    );
    for (final q in _questions) {
      if (q.recommendedDefault != null && q.recommendedDefault!.isNotEmpty) {
        _selections[q.id] = {q.recommendedDefault!};
      } else {
        _selections[q.id] = <String>{};
      }
    }
  }

  List<_QuestionSpec> _extractQuestions(Map<String, dynamic> args) {
    final rawList = args['questions'];
    if (rawList is List && rawList.isNotEmpty) {
      final parsed = <_QuestionSpec>[];
      for (var i = 0; i < rawList.length; i++) {
        final raw = rawList[i];
        if (raw is! Map) continue;
        final text = raw['question']?.toString() ?? '';
        if (text.isEmpty) continue;
        final id = (raw['id']?.toString().isNotEmpty == true)
            ? raw['id'].toString()
            : 'q_${i + 1}';
        final rec = raw['recommended_default']?.toString().trim();
        final opts = _normalizeOptions(raw['options']);
        parsed.add(
          _QuestionSpec(
            id: id,
            header: raw['header']?.toString(),
            question: text,
            options: opts,
            multiSelect: raw['multi_select'] == true,
            recommendedDefault: (rec != null && rec.isNotEmpty) ? rec : null,
          ),
        );
      }
      if (parsed.isNotEmpty) return parsed;
    }

    return [
      _QuestionSpec(
        id: 'q_1',
        question:
            args['question']?.toString() ?? 'Please provide an answer.',
        options: _normalizeOptions(args['options']),
        multiSelect: args['multi_select'] == true,
      ),
    ];
  }

  List<_OptionItem> _normalizeOptions(Object? raw) {
    if (raw is! List) return const [];
    final out = <_OptionItem>[];
    for (final item in raw) {
      if (item is String && item.isNotEmpty) {
        out.add(_OptionItem(label: item));
      } else if (item is Map) {
        final label =
            (item['label'] ?? item['value'] ?? '').toString().trim();
        if (label.isNotEmpty) {
          out.add(
            _OptionItem(
              label: label,
              description: item['description']?.toString(),
            ),
          );
        }
      }
    }
    return out;
  }

  @override
  void dispose() {
    for (final c in _controllers) {
      c.dispose();
    }
    super.dispose();
  }

  void _toggleOption(_QuestionSpec q, String label) {
    setState(() {
      final set = _selections.putIfAbsent(q.id, () => <String>{});
      if (q.multiSelect) {
        if (set.contains(label)) {
          set.remove(label);
        } else {
          set.add(label);
        }
      } else {
        set
          ..clear()
          ..add(label);
      }
    });
  }

  void _submit() {
    final answers = <String, dynamic>{};
    for (var i = 0; i < _questions.length; i++) {
      final q = _questions[i];
      final chosen = _selections[q.id]?.toList() ?? const <String>[];
      final custom = _controllers[i].text.trim();
      if (q.multiSelect) {
        final combined = [
          ...chosen,
          if (custom.isNotEmpty) custom,
        ];
        answers[q.id] = combined;
      } else if (custom.isNotEmpty && chosen.isNotEmpty) {
        answers[q.id] = '${chosen.first} ($custom)';
      } else if (custom.isNotEmpty) {
        answers[q.id] = custom;
      } else {
        answers[q.id] = chosen.isNotEmpty ? chosen.first : '';
      }
    }
    widget.onDecided(answers);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return KiteCard(
      radius: KiteTokens.radiusLg,
      blur: 20,
      color: p.approvalBg,
      borderColor: p.approvalBorder,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Vigil needs your input', style: t.title),
          const SizedBox(height: 12),
          for (var i = 0; i < _questions.length; i++) ...[
            if (i > 0) const SizedBox(height: 14),
            Builder(
              builder: (context) {
                final q = _questions[i];
                final prefix = _questions.length > 1
                    ? '${q.header ?? 'Q${i + 1}'}: '
                    : (q.header != null ? '${q.header}: ' : '');
                final selectedSet = _selections[q.id] ?? const <String>{};

                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '$prefix${q.question}',
                      style: t.body.copyWith(
                        fontWeight: FontWeight.w500,
                        color: p.text,
                      ),
                    ),
                    if (q.options.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      for (final opt in q.options) ...[
                        Builder(
                          builder: (context) {
                            final selected = selectedSet.contains(opt.label);
                            final isRec =
                                q.recommendedDefault != null &&
                                opt.label.toLowerCase() ==
                                    q.recommendedDefault!.toLowerCase();
                            return Padding(
                              padding: const EdgeInsets.only(bottom: 6),
                              child: Pressable(
                                onTap: () => _toggleOption(q, opt.label),
                                scale: 0.985,
                                child: Container(
                                  width: double.infinity,
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 12,
                                    vertical: 10,
                                  ),
                                  decoration: BoxDecoration(
                                    color: selected
                                        ? p.btnPrimaryBg.withValues(alpha: 0.14)
                                        : p.panelInsetStrong,
                                    borderRadius: BorderRadius.circular(14),
                                    border: Border.all(
                                      color: selected
                                          ? p.btnPrimaryBg
                                          : p.border,
                                    ),
                                  ),
                                  child: Row(
                                    children: [
                                      Icon(
                                        q.multiSelect
                                            ? (selected
                                                ? Icons.check_box_rounded
                                                : Icons
                                                    .check_box_outline_blank_rounded)
                                            : (selected
                                                ? Icons.radio_button_checked
                                                : Icons
                                                    .radio_button_unchecked),
                                        size: 16,
                                        color: selected
                                            ? p.text
                                            : p.textMuted,
                                      ),
                                      const SizedBox(width: 10),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Row(
                                              children: [
                                                Flexible(
                                                  child: Text(
                                                    opt.label,
                                                    style: t.bodyCompact
                                                        .copyWith(
                                                      fontSize: 13.5,
                                                      fontWeight:
                                                          FontWeight.w600,
                                                    ),
                                                  ),
                                                ),
                                                if (isRec) ...[
                                                  const SizedBox(width: 6),
                                                  Text(
                                                    '· Recommended',
                                                    style: t.meta.copyWith(
                                                      fontSize: 11,
                                                      color: p.signalEmerald,
                                                    ),
                                                  ),
                                                ],
                                              ],
                                            ),
                                            if (opt.description != null &&
                                                opt.description!.isNotEmpty)
                                              Text(
                                                opt.description!,
                                                style: t.bodySmall.copyWith(
                                                  fontSize: 11.5,
                                                ),
                                              ),
                                          ],
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                      ],
                    ],
                    const SizedBox(height: 6),
                    TextField(
                      controller: _controllers[i],
                      style: t.bodyCompact.copyWith(fontSize: 13.5),
                      decoration: InputDecoration(
                        hintText: q.options.isNotEmpty
                            ? 'Type another option or add details...'
                            : 'Your answer',
                        hintStyle: t.bodyMuted,
                        filled: true,
                        fillColor: p.panelInsetStrong,
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 10,
                        ),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(
                            KiteTokens.radiusInner,
                          ),
                          borderSide: BorderSide(color: p.border),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(
                            KiteTokens.radiusInner,
                          ),
                          borderSide: BorderSide(color: p.border),
                        ),
                      ),
                    ),
                  ],
                );
              },
            ),
          ],
          const SizedBox(height: 14),
          Row(
            children: [
              KiteSecondaryPill(label: 'Skip', onPressed: widget.onReject),
              const SizedBox(width: 8),
              Expanded(
                child: KitePrimaryPill(
                  label: _questions.length > 1 ? 'Confirm answers' : 'Confirm',
                  height: 42,
                  expand: true,
                  onPressed: _submit,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
