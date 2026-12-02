import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import 'core/di/injection.dart';
import 'core/router/app_router.dart';
import 'core/router/chat_intent.dart';
import 'core/theme/app_theme.dart';
import 'core/theme/theme_cubit.dart';
import 'modules/auth/bloc/auth_bloc.dart';
import 'shared/widgets/atmosphere_background.dart';

/// Root widget: MaterialApp.router + global BlocProviders + theme mode.
class VigilApp extends StatefulWidget {
  const VigilApp({super.key});

  @override
  State<VigilApp> createState() => _VigilAppState();
}

class _VigilAppState extends State<VigilApp> {
  late final AuthBloc _authBloc;
  late final ThemeCubit _themeCubit;
  late final AppRouter _router;

  @override
  void initState() {
    super.initState();
    _authBloc = sl<AuthBloc>();
    _themeCubit = ThemeCubit()..restore();
    if (sl.isRegistered<AppChromeCoordinator>()) {
      sl<AppChromeCoordinator>().restorePreferences();
    }
    _router = AppRouter(_authBloc);
    // Bootstrap: hydrate + verify the stored device token.
    _authBloc.add(const AuthSessionRestored());
  }

  @override
  void dispose() {
    _router.dispose();
    // AuthBloc is a lazy singleton owned by the container; only close the
    // locally created theme cubit.
    _themeCubit.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MultiBlocProvider(
      providers: [
        BlocProvider<AuthBloc>.value(value: _authBloc),
        BlocProvider<ThemeCubit>.value(value: _themeCubit),
      ],
      child: BlocBuilder<ThemeCubit, ThemeMode>(
        builder: (context, themeMode) {
          return MaterialApp.router(
            title: 'Vigil',
            debugShowCheckedModeBanner: false,
            theme: AppTheme.light,
            darkTheme: AppTheme.dark,
            themeMode: themeMode,
            routerConfig: _router.router,
            builder: (context, child) => Stack(
              alignment: Alignment.topCenter,
              children: [
                const Positioned.fill(child: AtmosphereBackground()),
                if (child != null) Positioned.fill(child: child),
              ],
            ),
          );
        },
      ),
    );
  }
}
