import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../config/env.dart';
import '../di/injection.dart';
import '../theme/kite_theme.dart';
import '../../modules/auth/bloc/auth_bloc.dart';
import '../../modules/auth/presentation/login_page/login_page.dart';
import '../../modules/auth/presentation/pair_page/pair_page.dart';
import '../../modules/cards/bloc/cards_bloc.dart';
import '../../modules/cards/presentation/home_page/home_page.dart';
import '../../modules/chat/bloc/chat_bloc.dart';
import '../../modules/chat/presentation/chat_page/chat_page.dart';
import '../../modules/settings/presentation/settings_page/settings_page.dart';
import '../../modules/tasks/bloc/tasks_bloc.dart';
import '../../modules/tasks/bloc/today_bloc.dart';
import '../../modules/tasks/presentation/tasks_page/tasks_page.dart';
import '../../shared/widgets/atmosphere_background.dart';
import '../../shared/widgets/floating_nav.dart';
import 'chat_intent.dart';

/// Route table: Home, Chat, Tasks inside `VigilShell` (with floating top
/// chrome), plus `/settings` (standalone `MobileShell`) and `/pair`.
class AppRouter {
  AppRouter(this._authBloc) {
    // Re-evaluate redirects when auth state changes.
    _authBloc.stream.listen((_) => refresh());
  }

  final AuthBloc _authBloc;

  /// Called by go_router to re-run redirects (Listenable API).
  final ValueNotifier<int> _refresh = ValueNotifier(0);

  ValueListenable<int> get refreshListenable => _refresh;

  void refresh() => _refresh.value++;

  void dispose() => _refresh.dispose();

  late final GoRouter router = GoRouter(
    initialLocation: '/',
    refreshListenable: _refresh,
    redirect: _redirect,
    routes: [
      GoRoute(
        path: '/splash',
        builder: (context, state) => const _SplashView(),
      ),
      GoRoute(path: '/pair', builder: (context, state) => const PairPage()),
      GoRoute(path: '/login', builder: (context, state) => const LoginPage()),
      GoRoute(
        path: '/settings',
        builder: (context, state) => const SettingsPage(),
      ),
      GoRoute(
        path: '/settings/:section',
        builder: (context, state) =>
            SettingsPage(initialSection: state.pathParameters['section']),
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) =>
            VigilShell(navigationShell: navigationShell),
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/',
                builder: (context, state) => MultiBlocProvider(
                  providers: [
                    BlocProvider(create: (_) => sl<CardsBloc>()),
                    BlocProvider(create: (_) => sl<TodayBloc>()),
                  ],
                  child: const HomePage(),
                ),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/chat',
                builder: (context, state) => BlocProvider(
                  create: (_) => sl<ChatBloc>(),
                  child: const ChatPage(),
                ),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/tasks',
                builder: (context, state) => BlocProvider(
                  create: (_) => sl<TasksBloc>(),
                  child: const TasksPage(),
                ),
              ),
            ],
          ),
        ],
      ),
    ],
  );

  String? _redirect(BuildContext context, GoRouterState state) {
    final location = state.matchedLocation;
    if (Env.uiPreviewMode) {
      return location == '/pair' || location == '/splash' ? '/' : null;
    }

    final paired = _authBloc.isPaired;
    final restoring =
        _authBloc.state is AuthUnknown || _authBloc.state is AuthRestoring;

    // Splash: hold on the splash route until bootstrap verification settles,
    // so branch pages never mount (and never fetch) while unpaired.
    if (restoring) return location == '/splash' ? null : '/splash';

    if (!paired && location != '/pair' && location != '/login') return '/pair';
    if (paired && (location == '/pair' || location == '/splash' || location == '/login')) {
      return '/';
    }
    return null;
  }
}

/// Top floating glass navigation shell (`HarkTopChrome`) shared by Home, Chat,
/// and Tasks. Content scrolls smoothly beneath the `.top-fade` scrim.
class VigilShell extends StatelessWidget {
  const VigilShell({super.key, required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  @override
  Widget build(BuildContext context) {
    final coordinator = sl<AppChromeCoordinator>();
    final displayName = context.select<AuthBloc, String?>((bloc) {
      final s = bloc.state;
      return s is AuthPaired ? s.displayName : null;
    });

    return Scaffold(
      backgroundColor: Colors.transparent,
      body: Stack(
        fit: StackFit.expand,
        children: [
          navigationShell,
          const Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: TopFadeScrim(height: 112),
          ),
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: ListenableBuilder(
              listenable: coordinator,
              builder: (context, _) => HarkTopChrome(
                currentIndex: navigationShell.currentIndex,
                displayName: displayName,
                activeBackgroundCount: coordinator.activeBackgroundCount,
                onSelect: (index) => navigationShell.goBranch(
                  index,
                  initialLocation: index == navigationShell.currentIndex,
                ),
                onProfileTap: () => context.push('/settings'),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Shown while the stored device token is being verified at bootstrap.
class _SplashView extends StatelessWidget {
  const _SplashView();

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;
    return Scaffold(
      backgroundColor: Colors.transparent,
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                Text(
                  'vigil',
                  style: t.serifGreeting.copyWith(
                    fontSize: 44,
                    fontWeight: FontWeight.w500,
                    color: p.text,
                  ),
                ),
                const SizedBox(width: 8),
                Text(
                  'agent',
                  style: t.serifGreeting.copyWith(
                    fontSize: 42,
                    fontStyle: FontStyle.italic,
                    color: p.textMuted,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 24),
            SizedBox(
              width: 22,
              height: 22,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: p.textMuted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
