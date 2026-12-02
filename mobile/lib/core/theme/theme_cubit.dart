import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../constants/app_constants.dart';
import '../logging/app_logger.dart';

/// Theme mode controller with persistence. Mounted once above the router;
/// the Settings → Appearance section switches it.
class ThemeCubit extends Cubit<ThemeMode> {
  ThemeCubit([SharedPreferences? prefs, AppLogger? logger])
    : _prefs = prefs,
      _log = logger ?? AppLogger('theme'),
      super(ThemeMode.system);

  final SharedPreferences? _prefs;
  final AppLogger _log;

  /// Loads the persisted mode (defaults to system).
  Future<void> restore() async {
    final prefs = _prefs ?? await SharedPreferences.getInstance();
    final raw = prefs.getString(AppConstants.storageKeyThemeMode);
    emit(switch (raw) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    });
  }

  Future<void> setMode(ThemeMode mode) async {
    emit(mode);
    try {
      final prefs = _prefs ?? await SharedPreferences.getInstance();
      await prefs.setString(AppConstants.storageKeyThemeMode, switch (mode) {
        ThemeMode.light => 'light',
        ThemeMode.dark => 'dark',
        ThemeMode.system => 'system',
      });
    } catch (e) {
      _log.warn('theme persistence failed', e);
    }
  }
}
