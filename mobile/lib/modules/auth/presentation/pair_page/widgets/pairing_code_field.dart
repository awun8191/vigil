import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../../core/constants/app_constants.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';

/// Formats the pairing code as the user types: `VIG-1A2B3C4D5E6F7A8B`.
///
/// The backend issues eight bytes of entropy, so the body of the code is 16
/// hexadecimal characters, not 6. The field caps at that length and the type
/// is sized so 20 characters fit without scrolling.
class PairingCodeField extends StatelessWidget {
  const PairingCodeField({super.key, required this.controller});

  final TextEditingController controller;

  static const _prefix = 'VIG-';
  static const _bodyLength = 16;
  static const _maxLength = _prefix.length + _bodyLength;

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
      maxLength: _maxLength,
      inputFormatters: [
        UpperCaseFormatter(),
        FilteringTextInputFormatter.allow(RegExp(r'[A-Z0-9-]')),
        LengthLimitingTextInputFormatter(_maxLength),
      ],
      style: TextStyle(
        fontFamily: KiteType.monoFamily,
        fontSize: 20,
        fontWeight: FontWeight.w600,
        letterSpacing: 1.8,
        color: p.text,
      ),
      textAlignVertical: TextAlignVertical.center,
      decoration: InputDecoration(
        counterText: '',
        hintText: 'VIG-0000000000000000',
        hintStyle: TextStyle(
          fontFamily: KiteType.monoFamily,
          fontSize: 20,
          fontWeight: FontWeight.w500,
          letterSpacing: 1.8,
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
          return 'Enter the pairing code';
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
