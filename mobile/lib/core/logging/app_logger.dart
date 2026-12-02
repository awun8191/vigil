import 'package:flutter/foundation.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

/// Structured logger with a stable tag per zone.
///
/// Debug output is gated behind [kDebugMode]; release builds stay silent
/// unless a future crash reporter subscribes to [logStream].
class AppLogger {
  AppLogger(this.tag);

  final String tag;

  static final List<void Function(String line)> _sinks = [];

  /// Register an additional sink (crash reporting, file logging).
  static void addSink(void Function(String line) sink) => _sinks.add(sink);

  void debug(String message) => _emit('D', message);

  void info(String message) => _emit('I', message);

  void warn(String message, [Object? error]) =>
      _emit('W', error == null ? message : '$message | $error');

  void error(String message, [Object? error, StackTrace? stack]) => _emit(
    'E',
    '$message${error == null ? '' : ' | $error'}'
        '${stack == null ? '' : '\n$stack'}',
  );

  void _emit(String level, String message) {
    final line = '[$level/$tag] $message';
    if (kDebugMode) debugPrint(line);
    for (final sink in _sinks) {
      sink(line);
    }
  }
}

/// Logs every cubit/bloc state transition and uncaught error so streaming
/// state-machine bugs are visible in the console during development.
class AppBlocObserver extends BlocObserver {
  AppBlocObserver([AppLogger? logger]) : _log = logger ?? AppLogger('bloc');

  final AppLogger _log;

  @override
  void onTransition(Bloc bloc, Transition transition) {
    super.onTransition(bloc, transition);
    if (kDebugMode) {
      _log.debug(
        '${bloc.runtimeType} ${transition.currentState} -> '
        '${transition.nextState}',
      );
    }
  }

  @override
  void onError(BlocBase bloc, Object error, StackTrace stackTrace) {
    super.onError(bloc, error, stackTrace);
    _log.error('${bloc.runtimeType} error', error, stackTrace);
  }
}
