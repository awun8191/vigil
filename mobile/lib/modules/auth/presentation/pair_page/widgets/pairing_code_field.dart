import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../../core/constants/app_constants.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';

/// Accepts the generated pairing code format: `VIG-` plus 16 hex characters.
///
/// The backend issues eight bytes of entropy, so the body is 16 hexadecimal
/// characters and the full code is 20 characters.
class PairingCodeField extends StatelessWidget {
  const PairingCodeField({super.key, required this.controller});

  final TextEditingController controller;

  static const _prefix = 'VIG-';
  static const _bodyLength = AppConstants.pairingCodeSuffixLength;
  static const _maxLength = AppConstants.pairingCodeLength;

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
        final body = raw.startsWith(_prefix)
            ? raw.substring(_prefix.length)
            : '';
        if (raw.length != _maxLength ||
            body.length != _bodyLength ||
            !RegExp(r'^[A-F0-9]+$').hasMatch(body)) {
          return 'Enter the full 20-character pairing code';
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
