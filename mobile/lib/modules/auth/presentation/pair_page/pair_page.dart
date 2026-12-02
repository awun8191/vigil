import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/theme/kite_theme.dart';
import '../../../../core/theme/kite_tokens.dart';
import '../../../../shared/widgets/kite_card.dart';
import '../../../../shared/widgets/pressable.dart';
import '../../bloc/auth_bloc.dart';
import 'widgets/pairing_code_field.dart';

/// Full-screen device pairing over the atmospheric canvas (design.md §10.1):
/// kicker strip, serif wordmark, pitch, frosted hark-card form, footer.
class PairPage extends StatefulWidget {
  const PairPage({super.key});

  @override
  State<PairPage> createState() => _PairPageState();
}

class _PairPageState extends State<PairPage> {
  final _codeController = TextEditingController();
  final _deviceController = TextEditingController();
  final _formKey = GlobalKey<FormState>();
  String? _error;

  @override
  void dispose() {
    _codeController.dispose();
    _deviceController.dispose();
    super.dispose();
  }

  void _submit() {
    setState(() => _error = null);
    if (!(_formKey.currentState?.validate() ?? false)) return;
    FocusManager.instance.primaryFocus?.unfocus();
    context.read<AuthBloc>().add(
      AuthPairSubmitted(
        pairingCode: _codeController.text,
        deviceName: _deviceController.text,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Scaffold(
      backgroundColor: Colors.transparent,
      body: BlocConsumer<AuthBloc, AuthState>(
        listener: (context, state) {
          if (state is AuthPaired) {
            context.go('/');
          } else if (state is AuthPairFailure) {
            setState(() => _error = state.message);
          }
        },
        builder: (context, state) {
          final pairing = state is AuthPairing;
          return SafeArea(
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(24, 12, 24, 0),
                  child: Align(
                    alignment: Alignment.centerRight,
                    child: Text(
                      'VIGIL SELF-HOSTED',
                      style: t.kicker.copyWith(letterSpacing: 1.6),
                    ),
                  ),
                ),
                Expanded(
                  child: SingleChildScrollView(
                    child: Center(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 440),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 24),
                          child: Form(
                            key: _formKey,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    crossAxisAlignment:
                                        CrossAxisAlignment.baseline,
                                    textBaseline: TextBaseline.alphabetic,
                                    children: [
                                      Text(
                                        'vigil',
                                        style: t.serifGreeting.copyWith(
                                          fontSize: 48,
                                          fontWeight: FontWeight.w500,
                                          color: p.text,
                                        ),
                                      ),
                                      const SizedBox(width: 10),
                                      Text(
                                        'agent',
                                        style: t.serifGreeting.copyWith(
                                          fontSize: 46,
                                          fontStyle: FontStyle.italic,
                                          color: p.textMuted,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(height: 12),
                                Text(
                                  'Your proactive AI assistant with '
                                  'approval-gated sandboxed execution and '
                                  'local memory.',
                                  textAlign: TextAlign.center,
                                  style: t.body.copyWith(
                                    color: p.textSecondary,
                                  ),
                                ),
                                const SizedBox(height: 28),
                                KiteCard(
                                  radius: KiteTokens.radiusXl,
                                  blur: 20,
                                  padding: const EdgeInsets.all(20),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.stretch,
                                    children: [
                                      Text(
                                        'Pair this device',
                                        style: t.cardTitle,
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        'Enter the code printed by your Vigil '
                                        'server.',
                                        style: t.bodySmall,
                                      ),
                                      const SizedBox(height: 16),
                                      PairingCodeField(
                                        controller: _codeController,
                                      ),
                                      const SizedBox(height: 12),
                                      TextFormField(
                                        controller: _deviceController,
                                        textCapitalization:
                                            TextCapitalization.words,
                                        style: t.body,
                                        decoration: InputDecoration(
                                          labelText: 'Device name',
                                          hintText: 'Pixel 8 Pro',
                                          filled: true,
                                          fillColor: p.surfaceSolid,
                                          labelStyle: t.bodySmall,
                                          hintStyle: t.bodyMuted,
                                          contentPadding:
                                              const EdgeInsets.symmetric(
                                                horizontal: 14,
                                                vertical: 12,
                                              ),
                                          border: OutlineInputBorder(
                                            borderRadius:
                                                BorderRadius.circular(16),
                                            borderSide: BorderSide(
                                              color: p.border,
                                            ),
                                          ),
                                          enabledBorder: OutlineInputBorder(
                                            borderRadius:
                                                BorderRadius.circular(16),
                                            borderSide: BorderSide(
                                              color: p.border,
                                            ),
                                          ),
                                          focusedBorder: OutlineInputBorder(
                                            borderRadius:
                                                BorderRadius.circular(16),
                                            borderSide: BorderSide(
                                              color: p.accent,
                                              width: 1.4,
                                            ),
                                          ),
                                        ),
                                        validator: (value) =>
                                            (value == null ||
                                                value.trim().isEmpty)
                                            ? 'Give this device a name'
                                            : null,
                                      ),
                                      if (_error != null) ...[
                                        const SizedBox(height: 12),
                                        _InlineError(message: _error!),
                                      ],
                                      const SizedBox(height: 20),
                                      _SubmitButton(
                                        pairing: pairing,
                                        onPressed: _submit,
                                      ),
                                      const SizedBox(height: 12),
                                      Text(
                                        'The code appears once when the Vigil '
                                        'server starts.',
                                        textAlign: TextAlign.center,
                                        style: t.bodySmall,
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.only(bottom: 8, top: 4),
                  child: TextButton(
                    onPressed: pairing ? null : () => context.go('/login'),
                    child: Text(
                      'Sign in with email and password',
                      textAlign: TextAlign.center,
                      style: t.bodySmall.copyWith(color: p.accent),
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.only(bottom: 16, top: 8),
                  child: Text(
                    'Self-hosted on your machine.',
                    textAlign: TextAlign.center,
                    style: t.bodySmall,
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _InlineError extends StatelessWidget {
  const _InlineError({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
        decoration: BoxDecoration(
          color: p.tagUrgentBg,
          borderRadius: BorderRadius.circular(KiteTokens.radiusInner),
          border: Border.all(color: p.tagUrgentBorder),
        ),
        child: Row(
          children: [
            Icon(Icons.error_outline, size: 16, color: p.signalVermilion),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                message,
                style: context.kiteType.bodySmall.copyWith(
                  color: p.signalVermilion,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SubmitButton extends StatelessWidget {
  const _SubmitButton({required this.pairing, required this.onPressed});

  final bool pairing;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    return Pressable(
      onTap: pairing ? null : onPressed,
      semanticsLabel: 'Pair device',
      child: Container(
        height: 50,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: p.btnPrimaryBg,
          borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
        ),
        child: pairing
            ? SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: p.btnPrimaryInk,
                ),
              )
            : Text(
                'Pair device',
                style: context.kiteType.chip.copyWith(
                  fontSize: 14,
                  color: p.btnPrimaryInk,
                  fontWeight: FontWeight.w600,
                ),
              ),
      ),
    );
  }
}
