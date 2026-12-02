import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../constants/app_constants.dart';

/// Pending cross-tab action dispatched into the Chat branch (e.g. from Home
/// proactivity pills, Widgets, Search modal, or Tasks "Add to chat").
@immutable
class ChatIntent {
  const ChatIntent.seed(this.text) : submitImmediately = false;
  const ChatIntent.send(this.text) : submitImmediately = true;

  final String text;
  final bool submitImmediately;
}

/// Lightweight core coordinator shared between `HarkTopChrome`, `HomePage`,
/// `TasksPage`, `ChatPage`, and `Settings` without coupling modules to each other.
class AppChromeCoordinator extends ChangeNotifier {
  ChatIntent? _pendingChatIntent;
  int _activeBackgroundCount = 0;
  bool _showReasoningDetails = true;

  ChatIntent? get pendingChatIntent => _pendingChatIntent;
  int get activeBackgroundCount => _activeBackgroundCount;
  bool get showReasoningDetails => _showReasoningDetails;

  Future<void> restorePreferences([SharedPreferences? prefs]) async {
    try {
      final p = prefs ?? await SharedPreferences.getInstance();
      final saved = p.getBool(AppConstants.storageKeyShowReasoning);
      if (saved != null && saved != _showReasoningDetails) {
        _showReasoningDetails = saved;
        notifyListeners();
      }
    } catch (_) {
      // Ignore preference storage errors in headless/in-memory environments.
    }
  }

  Future<void> setShowReasoningDetails(
    bool value, [
    SharedPreferences? prefs,
  ]) async {
    if (_showReasoningDetails == value) return;
    _showReasoningDetails = value;
    notifyListeners();
    try {
      final p = prefs ?? await SharedPreferences.getInstance();
      await p.setBool(AppConstants.storageKeyShowReasoning, value);
    } catch (_) {}
  }

  void dispatchChatIntent(ChatIntent intent) {
    _pendingChatIntent = intent;
    notifyListeners();
  }

  ChatIntent? consumeChatIntent() {
    final next = _pendingChatIntent;
    if (next == null) return null;
    _pendingChatIntent = null;
    return next;
  }

  void setActiveBackgroundCount(int count) {
    if (_activeBackgroundCount == count) return;
    _activeBackgroundCount = count;
    notifyListeners();
  }
}
