import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../../core/di/injection.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/markdown_content.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../../../shared/widgets/thinking_capsule.dart';
import '../../../data/models/chat_models.dart';
import '../../../data/sources/chat_remote_source.dart';
import 'artifact_card.dart';
import 'live_browser_card.dart';

class ChatMessageList extends StatelessWidget {
  const ChatMessageList({
    super.key,
    required this.controller,
    required this.messages,
    required this.streamedText,
    required this.showThinking,
    this.toolActivity,
    this.liveSteps = const [],
    this.paused = false,
    this.hasMore = false,
    this.loadingMore = false,
    this.onLoadEarlier,
    this.onPause,
    this.onResume,
    this.onStop,
    this.topPadding = 8,
    this.bottomPadding = 16,
  });

  final ScrollController controller;
  final List<MessageDto> messages;
  final String streamedText;
  final String? toolActivity;
  final bool showThinking;
  final List<RunStepDto> liveSteps;
  final bool paused;
  final bool hasMore;
  final bool loadingMore;
  final VoidCallback? onLoadEarlier;
  final VoidCallback? onPause;
  final VoidCallback? onResume;
  final VoidCallback? onStop;
  final double topPadding;
  final double bottomPadding;

  @override
  Widget build(BuildContext context) {
    final hasLive =
        streamedText.isNotEmpty || showThinking || liveSteps.isNotEmpty;
    final entries = <Object>[];
    if (hasMore && onLoadEarlier != null) {
      entries.add(const _LoadMoreMarker());
    }
    DateTime? lastDay;
    for (final m in messages) {
      final day = DateTime(m.createdAt.year, m.createdAt.month, m.createdAt.day);
      if (lastDay != day) {
        entries.add(_DayMarker(day));
        lastDay = day;
      }
      entries.add(m);
    }
    if (hasLive) entries.add(const _LiveMarker());

    return ListView.builder(
      controller: controller,
      padding: EdgeInsets.fromLTRB(16, topPadding, 16, bottomPadding),
      itemCount: entries.length,
      itemBuilder: (context, index) {
        final entry = entries[index];
        if (entry is _LoadMoreMarker) {
          return _LoadEarlierButton(
            loading: loadingMore,
            onTap: onLoadEarlier!,
          );
        }
        if (entry is _DayMarker) return _DayDivider(day: entry.day);
        if (entry is MessageDto) {
          return RepaintBoundary(
            key: ValueKey(entry.id),
            child: _Bubble(message: entry),
          );
        }
        return RepaintBoundary(
          child: _LiveBubble(
            streamedText: streamedText,
            showThinking: showThinking,
            toolActivity: toolActivity,
            liveSteps: liveSteps,
            paused: paused,
            onPause: onPause,
            onResume: onResume,
            onStop: onStop,
          ),
        );
      },
    );
  }
}

class _LoadMoreMarker {
  const _LoadMoreMarker();
}

class _DayMarker {
  const _DayMarker(this.day);
  final DateTime day;
}

class _LiveMarker {
  const _LiveMarker();
}

class _LoadEarlierButton extends StatelessWidget {
  const _LoadEarlierButton({required this.loading, required this.onTap});

  final bool loading;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Center(
        child: Pressable(
          onTap: loading ? null : onTap,
          scale: 0.96,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
            decoration: BoxDecoration(
              color: p.panelInsetStrong,
              borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
              border: Border.all(color: p.border),
            ),
            child: Text(
              loading ? 'Loading earlier…' : 'Load earlier messages',
              style: t.chip.copyWith(fontSize: 12, color: p.textSecondary),
            ),
          ),
        ),
      ),
    );
  }
}

class _DayDivider extends StatelessWidget {
  const _DayDivider({required this.day});

  final DateTime day;

  static const _months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  String get _label {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    if (day == today) return 'Today';
    if (day == today.subtract(const Duration(days: 1))) return 'Yesterday';
    return '${_months[day.month - 1]} ${day.day}';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 14),
      child: Row(
        children: [
          Expanded(child: Container(height: 1, color: p.border)),
          const SizedBox(width: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: p.panelInset,
              borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
            ),
            child: Text(
              _label.toUpperCase(),
              style: t.meta.copyWith(fontSize: 10.5, letterSpacing: 0.9),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(child: Container(height: 1, color: p.border)),
        ],
      ),
    );
  }
}

/// Shared session cache for historical run steps & artifacts so scrolling
/// never re-fetches already-loaded runs.
class _RunMetadataCache {
  static final Map<String, ({List<RunStepDto> steps, List<ArtifactDto> artifacts})>
  _cache = {};

  static ({List<RunStepDto> steps, List<ArtifactDto> artifacts})? get(
    String runId,
  ) => _cache[runId];

  static Future<({List<RunStepDto> steps, List<ArtifactDto> artifacts})?>
  load(String runId) async {
    final existing = _cache[runId];
    if (existing != null) return existing;
    if (!sl.isRegistered<ChatRemoteSource>()) return null;
    final remote = sl<ChatRemoteSource>();
    try {
      final results = await Future.wait([
        remote.getRunSteps(runId).catchError((Object _) => const <RunStepDto>[]),
        remote
            .getRunArtifacts(runId)
            .catchError((Object _) => const <ArtifactDto>[]),
      ]);
      final entry = (
        steps: results[0] as List<RunStepDto>,
        artifacts: results[1] as List<ArtifactDto>,
      );
      _cache[runId] = entry;
      return entry;
    } catch (_) {
      return null;
    }
  }
}

const _attachedBlockMarker = '[Attached Files in /workspace]';
const _defaultAttachmentPrompt =
    'Please inspect the attached file(s) and help me with them.';
final _attachmentLineRe = RegExp(
  r'^-\s+`([^`]+)`\s+\(path:\s+`([^`]+)`,\s+type:\s+`([^`]+)`,\s+size:\s+(\d+)\s+B\)',
);

({String cleanText, List<({String name, int sizeBytes})> parsedAttachments})
_parseUserContent(String raw) {
  final idx = raw.indexOf(_attachedBlockMarker);
  if (idx == -1) return (cleanText: raw, parsedAttachments: const []);
  final head = raw.slice(0, idx).trim();
  final clean = head == _defaultAttachmentPrompt ? '' : head;
  final tail = raw.substring(idx + _attachedBlockMarker.length);
  final out = <({String name, int sizeBytes})>[];
  for (final line in tail.split(RegExp(r'\r?\n'))) {
    final m = _attachmentLineRe.firstMatch(line.trim());
    if (m != null) {
      out.add((
        name: m.group(1) ?? 'file',
        sizeBytes: int.tryParse(m.group(4) ?? '0') ?? 0,
      ));
    }
  }
  return (cleanText: clean, parsedAttachments: out);
}

extension _StringSlice on String {
  String slice(int start, int end) => substring(start, end);
}

({
  String title,
  String status,
  String? runId,
  List<String> documents,
  String body,
})?
_parseTaskRunSummary(String content) {
  if (!content.startsWith('[TASK RUN SUMMARY |')) return null;
  final nl = content.indexOf('\n');
  final header = nl == -1 ? content : content.substring(0, nl);
  var rest = (nl == -1 ? '' : content.substring(nl + 1)).trim();
  final titleMatch = RegExp(r'title=([^|\]]+)').firstMatch(header);
  final statusMatch = RegExp(r'status=([^|\]]+)').firstMatch(header);
  final runMatch = RegExp(r'run_id=([^|\]]+)').firstMatch(header);
  var docs = <String>[];
  if (rest.startsWith('Documents:')) {
    final docEnd = rest.indexOf('\n');
    final docLine = docEnd == -1 ? rest : rest.substring(0, docEnd);
    docs = docLine
        .replaceFirst(RegExp(r'^Documents:\s*'), '')
        .split('|')
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty)
        .toList(growable: false);
    rest = docEnd == -1 ? '' : rest.substring(docEnd + 1).trim();
  }
  return (
    title: (titleMatch?.group(1) ?? 'Background Task').trim(),
    status: (statusMatch?.group(1) ?? 'unknown').trim(),
    runId: runMatch?.group(1)?.trim(),
    documents: docs,
    body: rest,
  );
}

class _Bubble extends StatefulWidget {
  const _Bubble({required this.message});

  final MessageDto message;

  @override
  State<_Bubble> createState() => _BubbleState();
}

class _BubbleState extends State<_Bubble> {
  List<RunStepDto> _steps = const [];
  List<ArtifactDto> _artifacts = const [];

  @override
  void initState() {
    super.initState();
    _loadRunData();
  }

  @override
  void didUpdateWidget(_Bubble oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.message.runId != widget.message.runId) {
      _loadRunData();
    }
  }

  Future<void> _loadRunData() async {
    final runId = widget.message.runId;
    if (widget.message.isUser || runId == null || runId.isEmpty) return;
    final cached = _RunMetadataCache.get(runId);
    if (cached != null) {
      _steps = cached.steps;
      _artifacts = cached.artifacts;
      return;
    }
    final loaded = await _RunMetadataCache.load(runId);
    if (loaded != null && mounted) {
      setState(() {
        _steps = loaded.steps;
        _artifacts = loaded.artifacts;
      });
    }
  }

  String _formatSize(int bytes) {
    if (bytes < 1024) return '$bytes B';
    if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final isUser = widget.message.isUser;
    final maxWidth = MediaQuery.sizeOf(context).width * 0.86;

    const tight = Radius.circular(8);
    const round = Radius.circular(22);

    final deliverables = !isUser
        ? buildDeliverables(_artifacts, _steps)
        : const <DeliverableItem>[];
    final browserPreviews = !isUser
        ? buildBrowserPreviews(_steps, _artifacts)
        : const <BrowserPreviewModel>[];

    final parsedUser = isUser ? _parseUserContent(widget.message.content) : null;
    final taskSummary = !isUser
        ? _parseTaskRunSummary(widget.message.content)
        : null;
    final copyText = isUser
        ? (parsedUser!.cleanText.isNotEmpty
            ? parsedUser.cleanText
            : widget.message.content)
        : widget.message.content;

    final Widget messageBody;
    if (taskSummary != null) {
      messageBody = Container(
        constraints: BoxConstraints(maxWidth: maxWidth),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: p.panelInset,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: p.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text('TASK RUN SUMMARY', style: t.eyebrow),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: p.surfaceSolid,
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                  ),
                  child: Text(
                    taskSummary.status,
                    style: t.meta.copyWith(fontSize: 10.5),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(taskSummary.title, style: t.cardTitle.copyWith(fontSize: 15)),
            if (taskSummary.documents.isNotEmpty) ...[
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final doc in taskSummary.documents)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: p.surfaceSolid,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: p.border),
                      ),
                      child: Text(
                        doc,
                        style: t.mono.copyWith(
                          fontSize: 11,
                          color: p.textMuted,
                        ),
                      ),
                    ),
                ],
              ),
            ],
            if (taskSummary.body.isNotEmpty) ...[
              const SizedBox(height: 8),
              MarkdownContent(data: taskSummary.body, selectable: true),
            ],
          ],
        ),
      );
    } else if (isUser && parsedUser!.cleanText.isEmpty) {
      messageBody = const SizedBox.shrink();
    } else {
      final content = isUser ? parsedUser!.cleanText : widget.message.content;
      messageBody = Container(
        constraints: BoxConstraints(maxWidth: maxWidth),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(
          color: isUser ? p.bubbleUser : p.bubbleAssistant,
          border: Border.all(
            color: isUser ? p.bubbleUserBorder : p.bubbleAssistantBorder,
          ),
          borderRadius: BorderRadius.only(
            topLeft: round,
            topRight: round,
            bottomLeft: isUser ? round : tight,
            bottomRight: isUser ? tight : round,
          ),
        ),
        child: MarkdownContent(data: content, selectable: true),
      );
    }

    return _Entrance(
      messageId: widget.message.id,
      child: Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: Column(
          crossAxisAlignment: isUser
              ? CrossAxisAlignment.end
              : CrossAxisAlignment.start,
          children: [
            if (!isUser && _steps.isNotEmpty) ...[
              ThinkingCapsule(active: false, steps: _steps),
              const SizedBox(height: 8),
            ],
            if (!(isUser && parsedUser!.cleanText.isEmpty))
              Align(
                alignment: isUser
                    ? Alignment.centerRight
                    : Alignment.centerLeft,
                child: messageBody,
              ),
            if (isUser && parsedUser!.parsedAttachments.isNotEmpty) ...[
              const SizedBox(height: 6),
              Wrap(
                alignment: WrapAlignment.end,
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final att in parsedUser.parsedAttachments)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 6,
                      ),
                      decoration: BoxDecoration(
                        color: p.panelInsetStrong,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: p.border),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.attach_file_rounded,
                            size: 13,
                            color: p.textMuted,
                          ),
                          const SizedBox(width: 5),
                          Text(
                            '${att.name} · ${_formatSize(att.sizeBytes)}',
                            style: t.chip.copyWith(fontSize: 11.5),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ],
            if (browserPreviews.isNotEmpty) ...[
              const SizedBox(height: 8),
              for (final preview in browserPreviews) ...[
                ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: maxWidth),
                  child: LiveBrowserCard(preview: preview),
                ),
                const SizedBox(height: 8),
              ],
            ],
            if (deliverables.isNotEmpty) ...[
              const SizedBox(height: 8),
              for (final item in deliverables) ...[
                ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: maxWidth),
                  child: ArtifactCard(item: item),
                ),
                const SizedBox(height: 8),
              ],
            ],
            const SizedBox(height: 4),
            _MetaRow(message: widget.message, copyText: copyText),
          ],
        ),
      ),
    );
  }
}

class _LiveBubble extends StatelessWidget {
  const _LiveBubble({
    required this.streamedText,
    required this.showThinking,
    required this.toolActivity,
    required this.liveSteps,
    required this.paused,
    this.onPause,
    this.onResume,
    this.onStop,
  });

  final String streamedText;
  final bool showThinking;
  final String? toolActivity;
  final List<RunStepDto> liveSteps;
  final bool paused;
  final VoidCallback? onPause;
  final VoidCallback? onResume;
  final VoidCallback? onStop;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final maxWidth = MediaQuery.sizeOf(context).width * 0.86;
    final browserPreviews = buildBrowserPreviews(liveSteps);

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (streamedText.isNotEmpty)
            Align(
              alignment: Alignment.centerLeft,
              child: Container(
                constraints: BoxConstraints(maxWidth: maxWidth),
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 12,
                ),
                decoration: BoxDecoration(
                  color: p.bubbleAssistant,
                  border: Border.all(color: p.bubbleAssistantBorder),
                  borderRadius: const BorderRadius.only(
                    topLeft: Radius.circular(22),
                    topRight: Radius.circular(22),
                    bottomLeft: Radius.circular(8),
                    bottomRight: Radius.circular(22),
                  ),
                ),
                child: _ThrottledMarkdown(text: streamedText),
              ),
            ),
          if (showThinking || streamedText.isEmpty || liveSteps.isNotEmpty) ...[
            if (streamedText.isNotEmpty) const SizedBox(height: 8),
            ThinkingCapsule(
              active: showThinking || streamedText.isEmpty,
              paused: paused,
              label: toolActivity ?? 'Thinking',
              steps: liveSteps,
              onPause: onPause,
              onResume: onResume,
              onStop: onStop,
            ),
          ],
          if (browserPreviews.isNotEmpty) ...[
            const SizedBox(height: 8),
            ConstrainedBox(
              constraints: BoxConstraints(maxWidth: maxWidth),
              child: LiveBrowserCard(preview: browserPreviews.last, live: true),
            ),
          ],
        ],
      ),
    );
  }
}

class _MetaRow extends StatefulWidget {
  const _MetaRow({required this.message, required this.copyText});

  final MessageDto message;
  final String copyText;

  @override
  State<_MetaRow> createState() => _MetaRowState();
}

class _MetaRowState extends State<_MetaRow> {
  bool _copied = false;
  bool _reporting = false;
  bool _reported = false;
  bool _submittingErrata = false;
  final _noteCtrl = TextEditingController();

  @override
  void dispose() {
    _noteCtrl.dispose();
    super.dispose();
  }

  String get _time {
    final d = widget.message.createdAt.toLocal();
    final h = d.hour.toString().padLeft(2, '0');
    final m = d.minute.toString().padLeft(2, '0');
    return '$h:$m';
  }

  Future<void> _copy() async {
    await Clipboard.setData(ClipboardData(text: widget.copyText));
    if (!mounted) return;
    setState(() => _copied = true);
    Future<void>.delayed(const Duration(seconds: 1), () {
      if (mounted) setState(() => _copied = false);
    });
  }

  Future<void> _submitErrata() async {
    if (_submittingErrata || !sl.isRegistered<ChatRemoteSource>()) return;
    final cleaned = _noteCtrl.text.trim();
    final snippet = widget.message.content.length > 180
        ? widget.message.content.substring(0, 180)
        : widget.message.content;
    setState(() => _submittingErrata = true);
    try {
      await sl<ChatRemoteSource>().createErrata(
        verbatimText: cleaned.isNotEmpty
            ? cleaned
            : 'User reported miss on reply: $snippet',
        runId: widget.message.runId,
      );
      if (mounted) {
        setState(() {
          _reported = true;
          _reporting = false;
          _submittingErrata = false;
          _noteCtrl.clear();
        });
      }
    } catch (_) {
      if (mounted) setState(() => _submittingErrata = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;
    return Column(
      crossAxisAlignment: widget.message.isUser
          ? CrossAxisAlignment.end
          : CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_time, style: t.meta.copyWith(fontSize: 10.5)),
            if (!widget.message.isUser) ...[
              const SizedBox(width: 8),
              Pressable(
                onTap: _copy,
                scale: 0.96,
                semanticsLabel: 'Copy message',
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      _copied ? Icons.check_rounded : Icons.copy_rounded,
                      size: 11,
                      color: p.textMuted,
                    ),
                    const SizedBox(width: 3),
                    Text(
                      _copied ? 'Copied' : 'Copy',
                      style: t.meta.copyWith(fontSize: 10.5),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (_reported)
                Text(
                  'Reported',
                  style: t.meta.copyWith(fontSize: 10.5, color: p.signalAmber),
                )
              else
                Pressable(
                  onTap: () => setState(() => _reporting = !_reporting),
                  scale: 0.96,
                  semanticsLabel: 'Report miss',
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.thumb_down_alt_outlined,
                        size: 11,
                        color: p.textMuted,
                      ),
                      const SizedBox(width: 3),
                      Text(
                        'Report miss',
                        style: t.meta.copyWith(fontSize: 10.5),
                      ),
                    ],
                  ),
                ),
            ],
          ],
        ),
        if (_reporting && !widget.message.isUser) ...[
          const SizedBox(height: 6),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: p.panelInsetStrong,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: p.border),
            ),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _noteCtrl,
                    style: t.bodySmall.copyWith(color: p.text),
                    onSubmitted: (_) => _submitErrata(),
                    decoration: InputDecoration(
                      isDense: true,
                      border: InputBorder.none,
                      hintText: 'What went wrong or missed the mark?',
                      hintStyle: t.bodyMuted.copyWith(fontSize: 11.5),
                      contentPadding: EdgeInsets.zero,
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                Pressable(
                  onTap: _submittingErrata ? null : _submitErrata,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: p.btnPrimaryBg,
                      borderRadius: BorderRadius.circular(
                        KiteTokens.radiusFull,
                      ),
                    ),
                    child: Text(
                      'Log errata',
                      style: t.chip.copyWith(
                        fontSize: 11,
                        color: p.btnPrimaryInk,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _ThrottledMarkdown extends StatefulWidget {
  const _ThrottledMarkdown({required this.text});

  final String text;

  @override
  State<_ThrottledMarkdown> createState() => _ThrottledMarkdownState();
}

class _ThrottledMarkdownState extends State<_ThrottledMarkdown> {
  late String _rendered = widget.text;
  Timer? _timer;

  @override
  void didUpdateWidget(_ThrottledMarkdown oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.text == _rendered) return;
    if (widget.text.length < _rendered.length || _rendered.isEmpty) {
      _timer?.cancel();
      _timer = null;
      _rendered = widget.text;
      return;
    }
    _timer ??= Timer(const Duration(milliseconds: 36), () {
      _timer = null;
      if (!mounted) return;
      setState(() => _rendered = widget.text);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MarkdownContent(data: _rendered, selectable: true);
  }
}

class _Entrance extends StatefulWidget {
  const _Entrance({required this.messageId, required this.child});

  final String messageId;
  final Widget child;

  static final Set<String> _seenIds = <String>{};

  @override
  State<_Entrance> createState() => _EntranceState();
}

class _EntranceState extends State<_Entrance> {
  late final bool _shouldAnimate;

  @override
  void initState() {
    super.initState();
    if (_Entrance._seenIds.contains(widget.messageId)) {
      _shouldAnimate = false;
    } else {
      _shouldAnimate = true;
      if (_Entrance._seenIds.length > 250) {
        _Entrance._seenIds.remove(_Entrance._seenIds.first);
      }
      _Entrance._seenIds.add(widget.messageId);
    }
  }

  @override
  Widget build(BuildContext context) {
    final reduce = MediaQuery.of(context).disableAnimations;
    if (reduce || !_shouldAnimate) return widget.child;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 200),
      curve: kiteSpringCurve,
      builder: (context, value, child) => Opacity(
        opacity: value,
        child: Transform.translate(
          offset: Offset(0, 8 * (1 - value)),
          child: child,
        ),
      ),
      child: widget.child,
    );
  }
}
