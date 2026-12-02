import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../../core/constants/app_constants.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';

/// Formats the pairing code as the user types: `VIG-123456`.
class PairingCodeField extends StatelessWidget {
  const PairingCodeField({super.key, required this.controller});

  final TextEditingController controller;

  static const _prefix = 'VIG-';

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return TextFormField(
      controller: controller,
      textAlign: TextAlign.center,
      textCapitalization: TextCapitalization.characters,
      autocorrect: false,
      enableSuggestions: false,
      maxLength: _prefix.length + 6,
      inputFormatters: [
        UpperCaseFormatter(),
        FilteringTextInputFormatter.allow(RegExp(r'[A-Z0-9-]')),
        LengthLimitingTextInputFormatter(_prefix.length + 6),
      ],
      style: TextStyle(
        fontFamily: KiteType.monoFamily,
        fontSize: 26,
        fontWeight: FontWeight.w600,
        letterSpacing: 3.6,
        color: p.text,
      ),
      textAlignVertical: TextAlignVertical.center,
      decoration: InputDecoration(
        counterText: '',
        hintText: 'VIG-000000',
        hintStyle: TextStyle(
          fontFamily: KiteType.monoFamily,
          fontSize: 26,
          fontWeight: FontWeight.w500,
          letterSpacing: 3.6,
          color: p.textMuted.withValues(alpha: 0.6),
        ),
        filled: true,
        fillColor: p.panelInsetStrong,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusMd),
          borderSide: BorderSide(color: p.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusMd),
          borderSide: BorderSide(color: p.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusMd),
          borderSide: BorderSide(color: p.accent, width: 1.4),
        ),
        errorStyle: t.bodySmall.copyWith(color: p.signalVermilion),
      ),
      validator: (value) {
        final raw = (value ?? '').trim();
        final digits = raw.replaceFirst(_prefix, '');
        if (digits.length < AppConstants.pairingCodeMinLength) {
          return 'Enter the 6-character code';
        }
        return null;
      },
    );
  }
}

class UpperCaseFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) => newValue.copyWith(text: newValue.text.toUpperCase());
}
