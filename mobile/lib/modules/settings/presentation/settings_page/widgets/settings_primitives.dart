import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../data/models/settings_models.dart';
import '../../../data/settings_repository.dart';

/// Frosted search pill matching `SearchPill` in `web/src/components/settings/sections.tsx`.
class SettingsSearchPill extends StatefulWidget {
  const SettingsSearchPill({
    super.key,
    required this.value,
    required this.onChanged,
    this.placeholder = 'Search',
    this.height = 46,
    this.autofocus = false,
  });

  final String value;
  final ValueChanged<String> onChanged;
  final String placeholder;
  final double height;
  final bool autofocus;

  @override
  State<SettingsSearchPill> createState() => _SettingsSearchPillState();
}

class _SettingsSearchPillState extends State<SettingsSearchPill> {
  late final TextEditingController _controller = TextEditingController(
    text: widget.value,
  );

  @override
  void didUpdateWidget(SettingsSearchPill oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.value != _controller.text) {
      _controller.value = TextEditingValue(
        text: widget.value,
        selection: TextSelection.collapsed(offset: widget.value.length),
      );
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Container(
      height: widget.height,
      padding: const EdgeInsets.symmetric(horizontal: 14),
      decoration: BoxDecoration(
        color: p.card,
        borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
        border: Border.all(color: p.border),
      ),
      child: Row(
        children: [
          Icon(Icons.search_rounded, size: 17, color: p.textMuted),
          const SizedBox(width: 10),
          Expanded(
            child: TextField(
              controller: _controller,
              autofocus: widget.autofocus,
              onChanged: widget.onChanged,
              style: t.bodyCompact.copyWith(fontSize: 13.5),
              decoration: InputDecoration(
                isDense: true,
                border: InputBorder.none,
                hintText: widget.placeholder,
                hintStyle: t.bodyMuted.copyWith(fontSize: 13.5),
                contentPadding: EdgeInsets.zero,
              ),
            ),
          ),
          if (widget.value.isNotEmpty)
            Pressable(
              onTap: () => widget.onChanged(''),
              scale: 0.92,
              semanticsLabel: 'Clear search',
              child: Container(
                width: 26,
                height: 26,
                decoration: BoxDecoration(
                  color: p.panelInsetStrong,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.close_rounded,
                  size: 13,
                  color: p.textSecondary,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Horizontal segmented pill tabs matching `SegmentedTabs` in `sections.tsx`.
class SettingsSegmentedTabs<T> extends StatelessWidget {
  const SettingsSegmentedTabs({
    super.key,
    required this.options,
    required this.value,
    required this.onChanged,
  });

  final List<(T, String)> options;
  final T value;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Container(
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(
          color: p.panelInsetStrong,
          borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final (optValue, label) in options)
              Pressable(
                onTap: () => onChanged(optValue),
                scale: 0.96,
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 160),
                  curve: kiteSpringCurve,
                  height: 32,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: value == optValue
                        ? p.btnPrimaryBg
                        : Colors.transparent,
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                  ),
                  child: Text(
                    label,
                    style: t.chip.copyWith(
                      fontSize: 12,
                      color: value == optValue ? p.btnPrimaryInk : p.textMuted,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Web-matched pill switch (`ToggleSwitch` in `sections.tsx`).
class SettingsToggleSwitch extends StatelessWidget {
  const SettingsToggleSwitch({
    super.key,
    required this.checked,
    required this.onToggle,
    this.disabled = false,
  });

  final bool checked;
  final VoidCallback onToggle;
  final bool disabled;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    return AnimatedOpacity(
      duration: const Duration(milliseconds: 140),
      opacity: disabled ? 0.5 : 1,
      child: Pressable(
        onTap: disabled ? null : onToggle,
        scale: 0.95,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          curve: kiteSpringCurve,
          width: 48,
          height: 28,
          padding: const EdgeInsets.all(4),
          decoration: BoxDecoration(
            color: checked ? p.btnPrimaryBg : p.panelInsetStrong,
            borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
            border: checked ? null : Border.all(color: p.border),
          ),
          alignment: checked ? Alignment.centerRight : Alignment.centerLeft,
          child: Container(
            width: 20,
            height: 20,
            decoration: BoxDecoration(
              color: checked ? p.btnPrimaryInk : p.textMuted,
              shape: BoxShape.circle,
            ),
          ),
        ),
      ),
    );
  }
}

/// Colored status dot + label + optional right detail (`StatusLine` in `sections.tsx`).
class SettingsStatusLine extends StatelessWidget {
  const SettingsStatusLine({
    super.key,
    required this.label,
    required this.tone,
    this.detail,
  });

  final String label;
  final SettingsTone tone;
  final String? detail;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final dotColor = switch (tone) {
      SettingsTone.ok => p.signalEmerald,
      SettingsTone.warn => p.signalAmber,
      SettingsTone.bad => p.signalVermilion,
      SettingsTone.idle => p.textMuted,
    };

    return Row(
      children: [
        Container(
          width: 7,
          height: 7,
          decoration: BoxDecoration(color: dotColor, shape: BoxShape.circle),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            label,
            style: t.bodyCompact.copyWith(fontWeight: FontWeight.w500),
          ),
        ),
        if (detail != null && detail!.isNotEmpty)
          Text(
            detail!,
            style: t.meta.copyWith(color: p.textMuted, fontSize: 12),
          ),
      ],
    );
  }
}

enum SettingsTone { ok, warn, bad, idle }

/// Key-value row matching web `Row` (`sections.tsx`).
class SettingsKvRow extends StatelessWidget {
  const SettingsKvRow(this.label, this.value, {super.key, this.mono = false});

  final String label;
  final String value;
  final bool mono;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Text(
              label,
              style: t.bodyCompact.copyWith(color: p.textMuted),
            ),
          ),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              value,
              textAlign: TextAlign.end,
              style: (mono ? t.mono : t.bodyCompact).copyWith(
                fontWeight: FontWeight.w500,
                fontSize: mono ? 12 : 13.5,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Blurb helper text (`Blurb` in `sections.tsx`).
class SettingsBlurb extends StatelessWidget {
  const SettingsBlurb(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Text(
        text,
        style: context.kiteType.bodySmall.copyWith(height: 1.45),
      ),
    );
  }
}

/// Feedback banner with tone (ok vs error).
class SettingsFeedbackBanner extends StatelessWidget {
  const SettingsFeedbackBanner({
    super.key,
    required this.message,
    required this.isError,
  });

  final String message;
  final bool isError;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Text(
      message,
      style: t.bodySmall.copyWith(
        color: isError ? p.signalVermilion : p.signalEmerald,
        fontWeight: FontWeight.w500,
      ),
    );
  }
}

/// Target descriptor for [CredentialDialog].
class VaultCredTarget {
  const VaultCredTarget({
    required this.name,
    required this.keyName,
    this.hint,
  });

  final String name;
  final String keyName;
  final String? hint;
}

/// Modal dialog matching `CredentialDialog` (`sections.tsx:631-760`):
/// masked saved banner, password input, Test, Disconnect, Save.
class CredentialDialog extends StatefulWidget {
  const CredentialDialog({
    super.key,
    required this.target,
    required this.repo,
    this.saved,
  });

  final VaultCredTarget target;
  final SettingsRepository repo;
  final VaultSecretDto? saved;

  static Future<bool> show(
    BuildContext context, {
    required VaultCredTarget target,
    required SettingsRepository repo,
    VaultSecretDto? saved,
  }) async {
    final result = await showGeneralDialog<bool>(
      context: context,
      barrierDismissible: true,
      barrierLabel: '${target.name} credentials',
      barrierColor: Colors.transparent,
      transitionDuration: const Duration(milliseconds: 180),
      pageBuilder: (ctx, a, b) =>
          CredentialDialog(target: target, repo: repo, saved: saved),
      transitionBuilder: (ctx, anim, sec, child) =>
          FadeTransition(opacity: anim, child: child),
    );
    return result ?? false;
  }

  @override
  State<CredentialDialog> createState() => _CredentialDialogState();
}

class _CredentialDialogState extends State<CredentialDialog> {
  final _ctrl = TextEditingController();
  bool _saving = false;
  bool _testing = false;
  bool _deleting = false;
  VaultValidationResultDto? _testResult;
  String? _error;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  Future<void> _test() async {
    final val = _ctrl.text.trim();
    if (val.isEmpty || _testing) return;
    setState(() {
      _testing = true;
      _error = null;
    });
    try {
      final res = await widget.repo.testVaultSecret(widget.target.keyName, val);
      if (mounted) {
        setState(() {
          _testResult = res;
          _testing = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _testResult = VaultValidationResultDto(
            keyName: widget.target.keyName,
            valid: false,
            message: '$e',
          );
          _testing = false;
        });
      }
    }
  }

  Future<void> _save() async {
    final val = _ctrl.text.trim();
    if (val.isEmpty || _saving) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.repo.setVaultSecret(widget.target.keyName, val);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = '$e';
          _saving = false;
        });
      }
    }
  }

  Future<void> _disconnect() async {
    if (_deleting) return;
    setState(() {
      _deleting = true;
      _error = null;
    });
    try {
      await widget.repo.deleteVaultSecret(widget.target.keyName);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = '$e';
          _deleting = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final trimmed = _ctrl.text.trim();

    return Material(
      type: MaterialType.transparency,
      child: Stack(
        fit: StackFit.expand,
        children: [
          GestureDetector(
            onTap: () => Navigator.of(context).pop(false),
            child: BackdropFilter(
              filter: ui.ImageFilter.blur(sigmaX: 12, sigmaY: 12),
              child: ColoredBox(color: Colors.black.withValues(alpha: 0.65)),
            ),
          ),
          Center(
            child: SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(
                16,
                24,
                16,
                24 + MediaQuery.viewInsetsOf(context).bottom,
              ),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 440),
                child: KiteCard(
                  radius: 26,
                  color: p.surfaceSolid,
                  padding: const EdgeInsets.all(22),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Connect ${widget.target.name}',
                                  style: t.cardTitle.copyWith(fontSize: 17),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  widget.target.keyName,
                                  style: t.mono.copyWith(
                                    fontSize: 11.5,
                                    color: p.textMuted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          Pressable(
                            onTap: () => Navigator.of(context).pop(false),
                            scale: 0.92,
                            semanticsLabel: 'Close',
                            child: SizedBox(
                              width: 32,
                              height: 32,
                              child: Icon(
                                Icons.close_rounded,
                                size: 17,
                                color: p.textMuted,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (widget.target.hint != null &&
                          widget.target.hint!.isNotEmpty) ...[
                        const SizedBox(height: 10),
                        Text(widget.target.hint!, style: t.bodySmall),
                      ],
                      if (widget.saved != null) ...[
                        const SizedBox(height: 12),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 9,
                          ),
                          decoration: BoxDecoration(
                            color: p.panelInsetStrong,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Text(
                            'Saved: ${widget.saved!.maskedValue}. Enter a new value to replace it.',
                            style: t.bodySmall.copyWith(fontSize: 12),
                          ),
                        ),
                      ],
                      const SizedBox(height: 14),
                      TextField(
                        controller: _ctrl,
                        autofocus: true,
                        obscureText: true,
                        autocorrect: false,
                        enableSuggestions: false,
                        onChanged: (_) => setState(() => _testResult = null),
                        style: t.mono.copyWith(fontSize: 13),
                        decoration: InputDecoration(
                          hintText: 'Paste secret token...',
                          hintStyle: t.bodyMuted.copyWith(fontSize: 13),
                          filled: true,
                          fillColor: p.panelInsetStrong,
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 11,
                          ),
                          enabledBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(12),
                            borderSide: BorderSide(color: p.border),
                          ),
                          focusedBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(12),
                            borderSide: BorderSide(color: p.borderStrong),
                          ),
                        ),
                      ),
                      if (_testResult != null) ...[
                        const SizedBox(height: 10),
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(
                              _testResult!.valid
                                  ? Icons.check_rounded
                                  : Icons.close_rounded,
                              size: 14,
                              color: _testResult!.valid
                                  ? p.signalEmerald
                                  : p.signalVermilion,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                _testResult!.message,
                                style: t.bodySmall.copyWith(fontSize: 12),
                              ),
                            ),
                          ],
                        ),
                      ],
                      if (_error != null) ...[
                        const SizedBox(height: 10),
                        Text(
                          _error!,
                          style: t.bodySmall.copyWith(color: p.signalVermilion),
                        ),
                      ],
                      const SizedBox(height: 16),
                      Row(
                        children: [
                          if (widget.saved != null)
                            Pressable(
                              onTap: _deleting ? null : _disconnect,
                              scale: 0.96,
                              child: Container(
                                height: 38,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                ),
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(
                                    KiteTokens.radiusFull,
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      Icons.delete_outline_rounded,
                                      size: 14,
                                      color: p.signalVermilion,
                                    ),
                                    const SizedBox(width: 5),
                                    Text(
                                      'Disconnect',
                                      style: t.chip.copyWith(
                                        fontSize: 12,
                                        color: p.signalVermilion,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            )
                          else
                            const Spacer(),
                          if (widget.saved != null) const Spacer(),
                          Pressable(
                            onTap: _testing || trimmed.isEmpty ? null : _test,
                            scale: 0.96,
                            child: AnimatedOpacity(
                              duration: const Duration(milliseconds: 120),
                              opacity: _testing || trimmed.isEmpty ? 0.45 : 1,
                              child: Container(
                                height: 38,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 15,
                                ),
                                decoration: BoxDecoration(
                                  color: p.panelInsetStrong,
                                  borderRadius: BorderRadius.circular(
                                    KiteTokens.radiusFull,
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: Text(
                                  _testing ? 'Testing...' : 'Test',
                                  style: t.chip.copyWith(fontSize: 12),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Pressable(
                            onTap: _saving || trimmed.isEmpty ? null : _save,
                            scale: 0.96,
                            child: AnimatedOpacity(
                              duration: const Duration(milliseconds: 120),
                              opacity: _saving || trimmed.isEmpty ? 0.45 : 1,
                              child: Container(
                                height: 38,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 16,
                                ),
                                decoration: BoxDecoration(
                                  color: p.btnPrimaryBg,
                                  borderRadius: BorderRadius.circular(
                                    KiteTokens.radiusFull,
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      Icons.lock_outline_rounded,
                                      size: 13,
                                      color: p.btnPrimaryInk,
                                    ),
                                    const SizedBox(width: 5),
                                    Text(
                                      _saving ? 'Saving...' : 'Save',
                                      style: t.chip.copyWith(
                                        fontSize: 12,
                                        color: p.btnPrimaryInk,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
