import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_controls.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../bloc/chat_bloc.dart';
import 'artifact_card.dart';

/// Floating composer (`web/src/components/chat/InputPill.tsx` + `HandoffBeam`):
/// 28px radius, `.composer-black` surface, reactive top/border beam when
/// thinking/speaking, `+` attachment sheet with preview chips, and Steer/Stop.
class InputPill extends StatefulWidget {
  const InputPill({
    super.key,
    required this.controller,
    required this.enabled,
    required this.busy,
    required this.onSubmit,
    required this.onCancel,
    this.onSubmitWithAttachments,
    this.onSteer,
    this.hasReplyTokens = false,
  });

  final TextEditingController controller;
  final bool enabled;
  final bool busy;
  final ValueChanged<String> onSubmit;
  final VoidCallback onCancel;
  final void Function(String text, List<PendingChatFile> attachments)?
  onSubmitWithAttachments;
  final ValueChanged<String>? onSteer;
  final bool hasReplyTokens;

  @override
  State<InputPill> createState() => _InputPillState();
}

class _InputPillState extends State<InputPill>
    with SingleTickerProviderStateMixin {
  bool _hasText = false;
  final List<PendingChatFile> _pendingFiles = [];
  late final AnimationController _beam = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2200),
  );

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onChanged);
    _hasText = widget.controller.text.trim().isNotEmpty;
    _syncBeam();
  }

  @override
  void didUpdateWidget(InputPill oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.busy != widget.busy) {
      _syncBeam();
    }
  }

  void _syncBeam() {
    if (widget.busy) {
      if (!_beam.isAnimating) _beam.repeat();
    } else {
      _beam.stop();
      _beam.value = 0;
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onChanged);
    _beam.dispose();
    super.dispose();
  }

  void _onChanged() {
    final has = widget.controller.text.trim().isNotEmpty;
    if (has != _hasText) setState(() => _hasText = has);
  }

  void _submit() {
    final text = widget.controller.text.trim();
    if (widget.busy) {
      if (text.isNotEmpty && widget.onSteer != null) {
        widget.onSteer!(text);
        widget.controller.clear();
      }
      return;
    }
    if (!widget.enabled) return;
    if (text.isEmpty && _pendingFiles.isEmpty) return;

    if (_pendingFiles.isNotEmpty && widget.onSubmitWithAttachments != null) {
      final files = List<PendingChatFile>.from(_pendingFiles);
      setState(() => _pendingFiles.clear());
      widget.onSubmitWithAttachments!(text, files);
    } else if (text.isNotEmpty) {
      widget.onSubmit(text);
    }
  }

  Future<void> _openAttachMenu() async {
    final t = context.kiteType;

    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      barrierColor: Colors.black.withValues(alpha: 0.42),
      builder: (sheetCtx) => SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
          child: KiteCard(
            radius: KiteTokens.radiusXl,
            blur: 24,
            padding: const EdgeInsets.all(18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Attach to message', style: t.cardTitle),
                const SizedBox(height: 12),
                _AttachOption(
                  icon: Icons.content_paste_rounded,
                  label: 'Paste clipboard as note',
                  sublabel: 'Creates a .txt attachment from your clipboard',
                  onTap: () async {
                    Navigator.of(sheetCtx).pop();
                    final clip = await Clipboard.getData(Clipboard.kTextPlain);
                    final raw = clip?.text?.trim() ?? '';
                    if (raw.isEmpty || !mounted) return;
                    setState(() {
                      _pendingFiles.add(
                        PendingChatFile(
                          name: 'clipboard-${_pendingFiles.length + 1}.txt',
                          bytes: utf8.encode(raw),
                          mimeType: 'text/plain',
                        ),
                      );
                    });
                  },
                ),
                const SizedBox(height: 8),
                _AttachOption(
                  icon: Icons.description_outlined,
                  label: 'New markdown note',
                  sublabel: 'Compose or paste structured text or code',
                  onTap: () async {
                    Navigator.of(sheetCtx).pop();
                    await _promptNoteAttachment();
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _promptNoteAttachment() async {
    final nameCtrl = TextEditingController(
      text: 'note-${_pendingFiles.length + 1}.md',
    );
    final bodyCtrl = TextEditingController();
    final p = context.kite;
    final t = context.kiteType;

    final created = await showDialog<PendingChatFile>(
      context: context,
      builder: (dlgCtx) => AlertDialog(
        backgroundColor: p.surfaceSolid,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusLg),
        ),
        title: Text('Attach note', style: t.cardTitle),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              style: t.body,
              decoration: InputDecoration(
                labelText: 'Filename',
                labelStyle: t.bodySmall,
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: bodyCtrl,
              minLines: 4,
              maxLines: 8,
              style: t.mono.copyWith(color: p.text),
              decoration: InputDecoration(
                hintText: 'Paste code, markdown, or data…',
                hintStyle: t.bodySmall,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
            ),
          ],
        ),
        actions: [
          KiteTextButton(
            label: 'Cancel',
            onPressed: () => Navigator.of(dlgCtx).pop(),
          ),
          KiteVerbPill(
            label: 'Attach',
            height: 34,
            onPressed: () {
              final body = bodyCtrl.text.trim();
              if (body.isEmpty) {
                Navigator.of(dlgCtx).pop();
                return;
              }
              final name = nameCtrl.text.trim().isEmpty
                  ? 'note.md'
                  : nameCtrl.text.trim();
              Navigator.of(dlgCtx).pop(
                PendingChatFile(
                  name: name,
                  bytes: utf8.encode(body),
                  mimeType: name.endsWith('.md') ? 'text/markdown' : 'text/plain',
                ),
              );
            },
          ),
        ],
      ),
    );

    nameCtrl.dispose();
    bodyCtrl.dispose();

    if (created != null && mounted) {
      setState(() => _pendingFiles.add(created));
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final reduce = MediaQuery.of(context).disableAnimations;

    final canSend = _hasText || _pendingFiles.isNotEmpty;
    final canSteerNow = widget.busy && _hasText && widget.onSteer != null;
    final solid = widget.busy || (canSend && widget.enabled);

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_pendingFiles.isNotEmpty) ...[
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (var i = 0; i < _pendingFiles.length; i++) ...[
                      if (i > 0) const SizedBox(width: 8),
                      PendingAttachmentChip(
                        name: _pendingFiles[i].name,
                        bytes: _pendingFiles[i].bytes,
                        mimeType: _pendingFiles[i].mimeType,
                        onRemove: () =>
                            setState(() => _pendingFiles.removeAt(i)),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 8),
            ],
            Container(
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                color: p.composerBg,
                borderRadius: BorderRadius.circular(KiteTokens.radiusXl),
                border: Border.all(color: p.composerBorder),
                boxShadow: p.shadow,
              ),
              child: Stack(
                children: [
                  // Reactive HandoffBeam top edge light (isolated in RepaintBoundary)
                  Positioned(
                    top: 0,
                    left: 0,
                    right: 0,
                    child: IgnorePointer(
                      child: RepaintBoundary(
                        child: AnimatedBuilder(
                          animation: _beam,
                          builder: (context, _) {
                            final sweep = widget.busy && !reduce
                                ? 0.5 +
                                      0.5 * math.sin(_beam.value * 2 * math.pi)
                                : 0.5;
                            final intensity = widget.busy
                                ? (widget.hasReplyTokens ? 0.16 : 0.22)
                                : 0.07;
                            return Container(
                              height: widget.busy ? 28 : 22,
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  begin: Alignment(-1.0 + sweep * 2.0, -1.0),
                                  end: Alignment.bottomCenter,
                                  colors: [
                                    p.accent.withValues(alpha: intensity),
                                    p.accent.withValues(alpha: 0),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 4, 6, 4),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Expanded(
                          child: TextField(
                            controller: widget.controller,
                            enabled: widget.enabled || widget.onSteer != null,
                            minLines: 1,
                            maxLines: 6,
                            textInputAction: TextInputAction.send,
                            onSubmitted: (_) => _submit(),
                            style: t.body.copyWith(fontSize: 14.5),
                            decoration: InputDecoration(
                              hintText: _pendingFiles.isNotEmpty
                                  ? 'Add a message about your file(s)…'
                                  : widget.busy && widget.onSteer != null
                                  ? 'Steer Vigil mid-run…'
                                  : widget.busy
                                  ? 'Vigil is working…'
                                  : 'Message Vigil',
                              hintStyle: t.body.copyWith(
                                fontSize: 14.5,
                                color: p.text.withValues(alpha: 0.48),
                              ),
                              isDense: true,
                              filled: false,
                              contentPadding: const EdgeInsets.symmetric(
                                vertical: 12,
                              ),
                              border: InputBorder.none,
                              enabledBorder: InputBorder.none,
                              focusedBorder: InputBorder.none,
                              disabledBorder: InputBorder.none,
                            ),
                          ),
                        ),
                        if (!widget.busy) ...[
                          Padding(
                            padding: const EdgeInsets.only(bottom: 4),
                            child: KiteIconButton(
                              icon: Icons.add_rounded,
                              semanticsLabel: 'Attach a file',
                              size: 36,
                              iconSize: 20,
                              color: p.textMuted,
                              onPressed: widget.enabled ? _openAttachMenu : null,
                            ),
                          ),
                          const SizedBox(width: 2),
                        ],
                        if (canSteerNow) ...[
                          Padding(
                            padding: const EdgeInsets.only(bottom: 4, right: 4),
                            child: Semantics(
                              button: true,
                              label: 'Send steering instruction',
                              child: Pressable(
                                onTap: _submit,
                                scale: 0.92,
                                child: Container(
                                  width: 36,
                                  height: 36,
                                  decoration: BoxDecoration(
                                    color: p.btnPrimaryBg,
                                    shape: BoxShape.circle,
                                  ),
                                  child: Icon(
                                    Icons.arrow_upward_rounded,
                                    size: 18,
                                    color: p.btnPrimaryInk,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ],
                        Padding(
                          padding: const EdgeInsets.only(bottom: 4),
                          child: Semantics(
                            button: true,
                            label: widget.busy ? 'Stop run' : 'Send message',
                            child: Pressable(
                              onTap: widget.busy
                                  ? widget.onCancel
                                  : (widget.enabled && canSend ? _submit : null),
                              scale: 0.92,
                              child: AnimatedContainer(
                                duration: reduce
                                    ? Duration.zero
                                    : const Duration(milliseconds: 160),
                                curve: kiteSpringCurve,
                                width: 36,
                                height: 36,
                                decoration: BoxDecoration(
                                  color: solid
                                      ? p.btnPrimaryBg
                                      : p.text.withValues(alpha: 0.08),
                                  shape: BoxShape.circle,
                                ),
                                child: Icon(
                                  widget.busy
                                      ? Icons.stop_rounded
                                      : Icons.arrow_upward_rounded,
                                  size: widget.busy ? 15 : 18,
                                  color: solid ? p.btnPrimaryInk : p.textMuted,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _AttachOption extends StatelessWidget {
  const _AttachOption({
    required this.icon,
    required this.label,
    required this.sublabel,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final String sublabel;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Pressable(
      onTap: onTap,
      scale: 0.98,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: p.panelInsetStrong,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: p.border),
        ),
        child: Row(
          children: [
            Icon(icon, size: 19, color: p.text),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: t.title.copyWith(fontSize: 14)),
                  Text(sublabel, style: t.bodySmall),
                ],
              ),
            ),
            Icon(Icons.chevron_right_rounded, size: 17, color: p.textMuted),
          ],
        ),
      ),
    );
  }
}
