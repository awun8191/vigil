import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/di/injection.dart';
import '../../../../core/network/token_store.dart';
import '../../../../core/theme/kite_theme.dart';
import '../../../../core/theme/kite_tokens.dart';
import '../../bloc/auth_bloc.dart';
import '../../bloc/auth_event.dart';
import '../../data/session_auth.dart';

/// Email and password sign-in.
///
/// This is the recoverable path into Vigil: a user can sign in again from the
/// app, where a device token could only be replaced from the server. A session
/// is written to the device token store so every existing request picks it up.
class LoginPage extends StatefulWidget {
  const LoginPage({super.key});

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _api = SessionApi();
  final _sessions = SessionStore();

  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final email = _email.text.trim();
    final password = _password.text;
    if (email.isEmpty || password.isEmpty) {
      setState(() => _error = 'Enter your email and password.');
      return;
    }

    setState(() {
      _busy = true;
      _error = null;
    });

    try {
      final session = await _api.signIn(email: email, password: password);
      await _sessions.write(session);
      if (sl.isRegistered<TokenStore>()) {
        await sl<TokenStore>().writeToken(session.accessToken);
      }
      // Re-verify through the auth bloc so the router sees a paired session.
      // Splash holds the route until the verification settles.
      if (sl.isRegistered<AuthBloc>()) {
        sl<AuthBloc>().add(const AuthSessionRestored());
      }
      if (mounted) context.go('/splash');
    } on SessionAuthException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Scaffold(
      backgroundColor: p.surfaceSolid,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 32),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Sign in',
                    style: t.serifGreeting.copyWith(color: p.text),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Use the email and password for your Vigil account.',
                    style: t.bodyMuted,
                  ),
                  const SizedBox(height: 28),
                  TextField(
                    controller: _email,
                    keyboardType: TextInputType.emailAddress,
                    autocorrect: false,
                    enableSuggestions: false,
                    textInputAction: TextInputAction.next,
                    style: TextStyle(color: p.text),
                    decoration: _decoration(context, 'Email'),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: _password,
                    obscureText: true,
                    autocorrect: false,
                    enableSuggestions: false,
                    textInputAction: TextInputAction.done,
                    onSubmitted: (_) => _submit(),
                    style: TextStyle(color: p.text),
                    decoration: _decoration(context, 'Password'),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 14),
                    Text(
                      _error!,
                      style: t.bodySmall.copyWith(color: p.signalVermilion),
                    ),
                  ],
                  const SizedBox(height: 22),
                  FilledButton(
                    onPressed: _busy ? null : _submit,
                    style: FilledButton.styleFrom(
                      backgroundColor: p.text,
                      foregroundColor: p.surfaceSolid,
                      padding: const EdgeInsets.symmetric(vertical: 16),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(KiteTokens.radiusMd),
                      ),
                    ),
                    child: _busy
                        ? SizedBox(
                            height: 18,
                            width: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: p.surfaceSolid,
                            ),
                          )
                        : const Text('Sign in'),
                  ),
                  const SizedBox(height: 12),
                  TextButton(
                    onPressed: _busy ? null : () => context.go('/pair'),
                    child: Text(
                      'Use a pairing code instead',
                      style: t.bodySmall.copyWith(color: p.textMuted),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  InputDecoration _decoration(BuildContext context, String hint) {
    final p = context.kite;
    return InputDecoration(
      hintText: hint,
      hintStyle: TextStyle(color: p.textMuted.withValues(alpha: 0.6)),
      filled: true,
      fillColor: p.panelInsetStrong,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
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
    );
  }
}
