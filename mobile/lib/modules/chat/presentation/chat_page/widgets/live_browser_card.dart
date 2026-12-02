import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../../../../../core/di/injection.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/document_modal.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../data/models/chat_models.dart';
import '../../../data/sources/chat_remote_source.dart';

class BrowserActionStep {
  const BrowserActionStep({
    required this.id,
    required this.toolName,
    required this.label,
    required this.url,
    required this.status,
    this.screenshotArtifactId,
  });

  final String id;
  final String toolName;
  final String label;
  final String url;
  final String status; // 'running' | 'error' | 'success'
  final String? screenshotArtifactId;
}

class BrowserPreviewModel {
  BrowserPreviewModel({
    required this.id,
    required this.url,
    this.title,
    required this.status,
    required this.statusText,
    this.driver,
    this.elementCount = 0,
    this.screenshotArtifactId,
    this.error,
    required this.history,
  });

  final String id;
  String url;
  String? title;
  String status; // 'running' | 'error' | 'success'
  String statusText;
  String? driver;
  int elementCount;
  String? screenshotArtifactId;
  String? error;
  final List<BrowserActionStep> history;
}

const _browserTools = {
  'browser_navigate',
  'browser_snapshot',
  'browser_click',
  'browser_type',
  'browser_scroll',
  'browser_press_key',
  'browser_cua_task',
};

String _hostOf(String url) {
  final uri = Uri.tryParse(url);
  if (uri != null && uri.host.isNotEmpty) return uri.host;
  return url;
}

String _formatActionLabel(String toolName, Map<String, dynamic> args) {
  if (toolName == 'browser_navigate') {
    final url = args['url'] as String?;
    return (url != null && url.isNotEmpty) ? 'Open ${_hostOf(url)}' : 'Navigate';
  }
  if (toolName == 'browser_click') {
    final sel = args['selector'] as String?;
    if (sel != null && sel.isNotEmpty) return 'Click $sel';
    final x = args['x'];
    final y = args['y'];
    if (x is num && y is num) return 'Click (${x.round()}, ${y.round()})';
    return 'Click';
  }
  if (toolName == 'browser_type') {
    final val = args['text'] as String? ?? '';
    final short = val.length > 16 ? '${val.substring(0, 16)}…' : val;
    return val.isNotEmpty ? 'Type "$short"' : 'Type';
  }
  if (toolName == 'browser_scroll') {
    return 'Scroll ${args['direction'] ?? 'down'}';
  }
  if (toolName == 'browser_press_key') {
    return 'Key ${args['key'] ?? ''}'.trim();
  }
  if (toolName == 'browser_snapshot') return 'Snapshot';
  if (toolName == 'browser_cua_task') {
    final goal = args['goal'] as String? ?? '';
    return goal.isNotEmpty
        ? 'CUA: ${goal.length > 20 ? '${goal.substring(0, 20)}…' : goal}'
        : 'CUA Task';
  }
  return toolName.replaceFirst('browser_', '');
}

/// Pairs CUA browser tool calls and results into live console cards
/// (`web/src/components/chat/LiveBrowserCard.tsx`).
List<BrowserPreviewModel> buildBrowserPreviews(
  List<RunStepDto> steps, [
  List<ArtifactDto> artifacts = const [],
]) {
  final artifactByPath = {for (final a in artifacts) a.path: a.id};
  final items = <BrowserPreviewModel>[];
  final byCallId = <String, BrowserPreviewModel>{};
  BrowserPreviewModel? current;

  for (final step in steps) {
    final toolName = step.payload['tool_name'] as String? ?? '';
    if (!_browserTools.contains(toolName)) continue;

    if (step.eventType == 'tool_call') {
      final args = step.payload['arguments'] is Map<String, dynamic>
          ? step.payload['arguments'] as Map<String, dynamic>
          : const <String, dynamic>{};
      final id =
          (step.payload['tool_call_id'] as String?) ??
          'browser-${step.stepNumber}';
      final label = _formatActionLabel(toolName, args);
      final url = (args['url'] as String?) ?? current?.url ?? '';

      if (current == null) {
        current = BrowserPreviewModel(
          id: id,
          url: url,
          status: 'running',
          statusText: 'Running',
          history: [],
        );
        items.add(current);
      } else {
        current.status = 'running';
        current.statusText = 'Running';
        if ((args['url'] as String?)?.isNotEmpty ?? false) {
          current.url = args['url'] as String;
        }
      }

      current.history.add(
        BrowserActionStep(
          id: id,
          toolName: toolName,
          label: label,
          url: url,
          status: 'running',
        ),
      );
      byCallId[id] = current;
      continue;
    }

    if (step.eventType != 'tool_result') continue;
    final callId = step.payload['tool_call_id'] as String?;
    final preview =
        (callId != null ? byCallId[callId] : null) ??
        current ??
        (items.isNotEmpty ? items.last : null);
    if (preview == null) continue;

    final result = step.payload['result'];
    if (result is! Map<String, dynamic>) continue;
    final content = result['content'] is Map<String, dynamic>
        ? result['content'] as Map<String, dynamic>
        : const <String, dynamic>{};
    final ok = result['ok'] == true;

    preview.status = ok ? 'success' : 'error';
    preview.statusText = ok ? 'Live' : 'Error';
    if ((content['url'] as String?)?.isNotEmpty ?? false) {
      preview.url = content['url'] as String;
    }
    if ((content['title'] as String?)?.isNotEmpty ?? false) {
      preview.title = content['title'] as String;
    }
    if ((content['driver'] as String?)?.isNotEmpty ?? false) {
      preview.driver = content['driver'] as String;
    }
    if (content['elements'] is List) {
      preview.elementCount = (content['elements'] as List).length;
    }
    if (!ok) {
      preview.error =
          (result['error'] as String?) ??
          (content['error'] as String?) ??
          'The browser step failed.';
    } else {
      preview.error = null;
    }

    final path =
        (content['path'] as String?) ?? (result['artifact_ref'] as String?);
    final artifactId =
        (content['artifact_id'] as String?) ??
        (result['artifact_id'] as String?) ??
        (path != null ? artifactByPath[path] : null);
    if (artifactId != null) preview.screenshotArtifactId = artifactId;

    final idx = callId != null
        ? preview.history.indexWhere((h) => h.id == callId)
        : preview.history.length - 1;
    if (idx >= 0) {
      final old = preview.history[idx];
      preview.history[idx] = BrowserActionStep(
        id: old.id,
        toolName: old.toolName,
        label: old.label,
        url: preview.url,
        status: ok ? 'success' : 'error',
        screenshotArtifactId: artifactId ?? old.screenshotArtifactId,
      );
    }
  }

  for (final p in items) {
    if (p.status == 'success') {
      p.statusText = p.driver == 'cdp' ? 'CUA Live' : 'Snapshot';
    }
  }

  return items
      .where(
        (p) =>
            p.url.isNotEmpty ||
            p.screenshotArtifactId != null ||
            p.status == 'error',
      )
      .toList(growable: false);
}

/// Live Browser console card (`web/src/components/chat/LiveBrowserCard.tsx`)
/// with URL bar, authenticated screenshot frame, action timeline, and
/// pinch-to-zoom full-screen `DocumentModal`.
class LiveBrowserCard extends StatefulWidget {
  const LiveBrowserCard({
    super.key,
    required this.preview,
    this.live = false,
  });

  final BrowserPreviewModel preview;
  final bool live;

  @override
  State<LiveBrowserCard> createState() => _LiveBrowserCardState();
}

class _LiveBrowserCardState extends State<LiveBrowserCard> {
  String? _selectedStepId;
  final Map<String, Uint8List> _imageCache = {};
  bool _loadingImage = false;

  String? get _activeArtifactId {
    if (_selectedStepId != null) {
      for (final h in widget.preview.history) {
        if (h.id == _selectedStepId && h.screenshotArtifactId != null) {
          return h.screenshotArtifactId;
        }
      }
    }
    return widget.preview.screenshotArtifactId;
  }

  @override
  void initState() {
    super.initState();
    _ensureImage();
  }

  @override
  void didUpdateWidget(LiveBrowserCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    _ensureImage();
  }

  Future<void> _ensureImage() async {
    final id = _activeArtifactId;
    if (id == null ||
        _imageCache.containsKey(id) ||
        !sl.isRegistered<ChatRemoteSource>()) {
      return;
    }
    setState(() => _loadingImage = true);
    try {
      final raw = await sl<ChatRemoteSource>().downloadArtifactBytes(id);
      if (mounted && raw.isNotEmpty) {
        setState(() {
          _imageCache[id] = Uint8List.fromList(raw);
          _loadingImage = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loadingImage = false);
    }
  }

  void _openFullScreen() {
    final id = _activeArtifactId;
    final bytes = id != null ? _imageCache[id] : null;
    final displayUrl = widget.preview.url.isNotEmpty
        ? widget.preview.url.replaceFirst(RegExp(r'^https?://'), '')
        : 'Browser preview';

    DocumentModal.show(
      context,
      title: displayUrl,
      child: KiteCard(
        radius: 24,
        color: context.kite.surfaceSolid,
        padding: const EdgeInsets.all(8),
        child: bytes != null
            ? Center(
                child: InteractiveViewer(
                  minScale: 0.8,
                  maxScale: 4.5,
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(14),
                    child: Image.memory(bytes, fit: BoxFit.contain),
                  ),
                ),
              )
            : Center(
                child: Text(
                  widget.preview.error ?? 'Waiting for browser screenshot…',
                  style: context.kiteType.bodyMuted,
                ),
              ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final preview = widget.preview;
    final displayUrl = preview.url.isNotEmpty
        ? preview.url.replaceFirst(RegExp(r'^https?://'), '')
        : 'about:blank';
    final activeId = _activeArtifactId;
    final bytes = activeId != null ? _imageCache[activeId] : null;

    return KiteCard(
      radius: 24,
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Top browser chrome bar
          Container(
            height: 48,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            decoration: BoxDecoration(
              color: p.surfaceSolid,
              border: Border(bottom: BorderSide(color: p.border)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Container(
                    height: 32,
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    decoration: BoxDecoration(
                      color: p.panelInsetStrong,
                      borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.lock_outline_rounded,
                          size: 12,
                          color: p.textMuted,
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            displayUrl,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: t.bodyCompact.copyWith(
                              fontSize: 12,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                if (preview.elementCount > 0) ...[
                  const SizedBox(width: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: p.panelInset,
                      borderRadius: BorderRadius.circular(
                        KiteTokens.radiusFull,
                      ),
                    ),
                    child: Text(
                      '${preview.elementCount}',
                      style: t.mono.copyWith(fontSize: 10.5),
                    ),
                  ),
                ],
                const SizedBox(width: 8),
                if (bytes != null)
                  Pressable(
                    onTap: _openFullScreen,
                    semanticsLabel: 'Full screen browser preview',
                    child: Container(
                      height: 28,
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      decoration: BoxDecoration(
                        color: p.btnPrimaryBg,
                        borderRadius: BorderRadius.circular(
                          KiteTokens.radiusFull,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.open_in_full_rounded,
                            size: 11,
                            color: p.btnPrimaryInk,
                          ),
                          const SizedBox(width: 4),
                          Text(
                            'Expand',
                            style: t.chip.copyWith(
                              fontSize: 11,
                              color: p.btnPrimaryInk,
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                else
                  _BrowserStatusPill(
                    status: preview.status,
                    label: preview.statusText,
                  ),
              ],
            ),
          ),

          // Viewport
          GestureDetector(
            onTap: bytes != null ? _openFullScreen : null,
            child: Container(
              height: 220,
              color: p.surfaceSolid,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (bytes != null)
                    Image.memory(
                      bytes,
                      fit: BoxFit.cover,
                      alignment: Alignment.topCenter,
                    )
                  else
                    Center(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              preview.status == 'error'
                                  ? Icons.error_outline_rounded
                                  : Icons.public_rounded,
                              size: 22,
                              color: preview.status == 'error'
                                  ? p.signalVermilion
                                  : p.textMuted,
                            ),
                            const SizedBox(height: 8),
                            Text(
                              preview.status == 'error'
                                  ? (preview.error ??
                                      'The browser could not open this page.')
                                  : (_loadingImage
                                      ? 'Loading screenshot…'
                                      : 'Opening ${_hostOf(preview.url)}…'),
                              textAlign: TextAlign.center,
                              style: t.bodySmall,
                            ),
                          ],
                        ),
                      ),
                    ),
                  if ((preview.status == 'running' || preview.status == 'error') &&
                      bytes != null)
                    Positioned(
                      right: 10,
                      bottom: 10,
                      child: _BrowserStatusPill(
                        status: preview.status,
                        label: preview.status == 'error'
                            ? 'Error'
                            : preview.statusText,
                      ),
                    ),
                ],
              ),
            ),
          ),

          // Step timeline strip
          if (preview.history.length > 1)
            Container(
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: p.border)),
              ),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (var i = 0; i < preview.history.length; i++) ...[
                      if (i > 0) const SizedBox(width: 6),
                      _StepChip(
                        index: i + 1,
                        label: preview.history[i].label,
                        selected: _selectedStepId != null
                            ? _selectedStepId == preview.history[i].id
                            : i == preview.history.length - 1,
                        onTap: () {
                          setState(() {
                            _selectedStepId = i == preview.history.length - 1
                                ? null
                                : preview.history[i].id;
                          });
                          _ensureImage();
                        },
                      ),
                    ],
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _BrowserStatusPill extends StatelessWidget {
  const _BrowserStatusPill({required this.status, required this.label});

  final String status;
  final String label;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final isErr = status == 'error';
    return Container(
      height: 26,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: isErr ? p.signalVermilion : p.text,
        borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 5,
            height: 5,
            decoration: BoxDecoration(
              color: isErr ? KiteTokens.onVermilion : p.surfaceSolid,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 5),
          Text(
            label,
            style: t.chip.copyWith(
              fontSize: 11,
              color: isErr ? KiteTokens.onVermilion : p.surfaceSolid,
            ),
          ),
        ],
      ),
    );
  }
}

class _StepChip extends StatelessWidget {
  const _StepChip({
    required this.index,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final int index;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Pressable(
      onTap: onTap,
      scale: 0.96,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: selected ? p.btnPrimaryBg : p.panelInsetStrong,
          borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
        ),
        child: Text(
          '$index. $label',
          style: t.chip.copyWith(
            fontSize: 11,
            fontWeight: FontWeight.w500,
            color: selected ? p.btnPrimaryInk : p.textMuted,
          ),
        ),
      ),
    );
  }
}
