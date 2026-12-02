import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../../core/di/injection.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/document_modal.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../data/models/settings_models.dart';
import '../../../data/settings_repository.dart';
import 'settings_primitives.dart';

/// Matches `MemorySection` (`web/src/components/settings/sections.tsx:3038-3495`):
/// - `Curated Markdown` card (`SOUL.md`, `USER.md`, `MEMORY.md` with char budget bars + tap to open full-screen `DocumentModal`)
/// - `Semantic Recall` card (`Indexed Chunks`, `30d half` Time Decay)
/// - `Long-Term Semantic Memory` with `SearchPill` (`min 2 chars`), top-50% re-ranked hits, score badges, `Exclude`, `Delete`, and `Show full chunk`
/// - Full-screen `DocumentModal` editor:
///   - `SOUL.md`: formatted doc header with `~/.vigil/SOUL.md`, char counter, `Reset` button, full-area Markdown editor, header `Save` pill
///   - `USER.md` & `MEMORY.md`: `MemoryEntriesEditor` with char budget progress bar, per-entry Edit/Save/Cancel/Delete, and rounded-full `Add Entry` bar.
class MemoryIdentitySection extends StatefulWidget {
  const MemoryIdentitySection({super.key});

  @override
  State<MemoryIdentitySection> createState() => _MemoryIdentitySectionState();
}

class _MemoryIdentitySectionState extends State<MemoryIdentitySection> {
  SettingsRepository? get _repo =>
      sl.isRegistered<SettingsRepository>() ? sl<SettingsRepository>() : null;

  PersonalizationDto _data = const PersonalizationDto();
  int _chunksTotal = 0;
  bool _loading = true;
  String? _feedback;
  String _searchQuery = '';
  bool _searching = false;
  MemorySearchResponseDto? _searchResponse;
  String? _expandedHitId;
  Timer? _searchDebounce;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    final repo = _repo;
    if (repo == null) {
      setState(() => _loading = false);
      return;
    }
    try {
      final results = await Future.wait([
        repo.getPersonalization().catchError(
          (Object _) => const PersonalizationDto(),
        ),
        repo.getMemoryChunksCount().catchError((Object _) => 0),
      ]);
      if (!mounted) return;
      setState(() {
        _data = results[0] as PersonalizationDto;
        _chunksTotal = results[1] as int;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _showFeedback(String msg) {
    if (!mounted) return;
    setState(() => _feedback = msg);
    Future<void>.delayed(const Duration(seconds: 4), () {
      if (mounted && _feedback == msg) setState(() => _feedback = null);
    });
  }

  void _onSearchChanged(String q) {
    setState(() => _searchQuery = q);
    _searchDebounce?.cancel();
    final trimmed = q.trim();
    if (trimmed.length < 2) {
      setState(() {
        _searching = false;
        _searchResponse = null;
      });
      return;
    }
    _searchDebounce = Timer(const Duration(milliseconds: 240), () async {
      final repo = _repo;
      if (repo == null) return;
      if (mounted) setState(() => _searching = true);
      try {
        final res = await repo.searchMemory(trimmed);
        if (mounted && _searchQuery.trim() == trimmed) {
          setState(() {
            _searchResponse = res;
            _searching = false;
          });
        }
      } catch (_) {
        if (mounted) setState(() => _searching = false);
      }
    });
  }

  Future<void> _excludeHit(String id) async {
    final repo = _repo;
    if (repo == null) return;
    try {
      await repo.excludeMemoryChunk(id, true);
      _onSearchChanged(_searchQuery);
    } catch (e) {
      _showFeedback('$e');
    }
  }

  Future<void> _deleteHit(String id) async {
    final repo = _repo;
    if (repo == null) return;
    try {
      await repo.deleteMemoryChunk(id);
      setState(() {
        if (_chunksTotal > 0) _chunksTotal -= 1;
      });
      _onSearchChanged(_searchQuery);
    } catch (e) {
      _showFeedback('$e');
    }
  }

  List<MemorySearchHitDto> _rerankedHits() {
    final raw = _searchResponse?.results ?? const <MemorySearchHitDto>[];
    if (raw.isEmpty) return const [];
    final sorted = [...raw]..sort((a, b) => b.finalScore.compareTo(a.finalScore));
    final top = sorted.first.finalScore;
    final cap = (sorted.length * 0.5).ceil().clamp(1, 5);
    return sorted
        .where((h) => top <= 0 || h.finalScore >= top * 0.5)
        .take(cap)
        .toList(growable: false);
  }

  Future<void> _openDocModal(_MemoryDocKind kind) async {
    await showGeneralDialog<void>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Close ${kind.filename}',
      barrierColor: Colors.transparent,
      transitionDuration: const Duration(milliseconds: 220),
      pageBuilder: (ctx, a, b) => _MemoryDocModal(
        kind: kind,
        initialData: _data,
        repo: _repo,
        onSaved: (updated, feedbackMsg) {
          if (mounted) {
            setState(() => _data = updated);
            if (feedbackMsg != null) _showFeedback(feedbackMsg);
          }
        },
      ),
      transitionBuilder: (ctx, anim, sec, child) =>
          FadeTransition(opacity: anim, child: child),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    if (_loading) {
      return const Padding(
        padding: EdgeInsets.all(32),
        child: Center(child: CircularProgressIndicator()),
      );
    }

    final docs = [
      (
        kind: _MemoryDocKind.soul,
        title: 'SOUL.md',
        subtitle: 'Persona, tone, and principles',
        current: _data.soulMd.length,
        limit: _data.soulUsage.limit,
      ),
      (
        kind: _MemoryDocKind.user,
        title: 'USER.md',
        subtitle: 'Profile facts and preferences',
        current: _data.userUsage.current,
        limit: _data.userUsage.limit,
      ),
      (
        kind: _MemoryDocKind.memory,
        title: 'MEMORY.md',
        subtitle: 'Durable notes and conventions',
        current: _data.memoryUsage.current,
        limit: _data.memoryUsage.limit,
      ),
    ];

    final hits = _rerankedHits();
    final totalRaw = _searchResponse?.results.length ?? 0;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_feedback != null) ...[
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: BoxDecoration(
              color: p.panelInsetStrong,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: p.border),
            ),
            child: Text(_feedback!, style: t.bodySmall),
          ),
          const SizedBox(height: 14),
        ],

        // 1. Curated Markdown card
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Text('CURATED MARKDOWN', style: t.eyebrow),
                  const Spacer(),
                  Text(
                    'Tap to edit',
                    style: t.meta.copyWith(fontSize: 11.5, color: p.textMuted),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              for (var i = 0; i < docs.length; i++) ...[
                if (i > 0) const SizedBox(height: 10),
                _DocSummaryTile(
                  title: docs[i].title,
                  subtitle: docs[i].subtitle,
                  current: docs[i].current,
                  limit: docs[i].limit,
                  onTap: () => _openDocModal(docs[i].kind),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),

        // 2. Semantic Recall Summary card
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Text('SEMANTIC RECALL', style: t.eyebrow),
                  const Spacer(),
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: p.text,
                      shape: BoxShape.circle,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: p.panelInsetStrong,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Indexed Chunks',
                            style: t.meta.copyWith(
                              fontSize: 11,
                              color: p.textMuted,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            '$_chunksTotal',
                            style: t.serifGreeting.copyWith(
                              fontSize: 24,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(
                            'Time Decay',
                            style: t.meta.copyWith(
                              fontSize: 11,
                              color: p.textMuted,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            '30d half',
                            style: t.cardTitle.copyWith(fontSize: 20),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              Text(
                'Completed conversations are chunked and embedded locally with pgvector. Search below to inspect top matches.',
                style: t.bodySmall.copyWith(fontSize: 12, height: 1.45),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // 3. Long-Term Semantic Memory Search card
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Long-Term Semantic Memory',
                          style: t.cardTitle.copyWith(fontSize: 16),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'Search indexed memory by semantic similarity and time-decay.',
                          style: t.bodySmall.copyWith(fontSize: 12.5),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 11,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: p.panelInsetStrong,
                      borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                    ),
                    child: Text(
                      '$_chunksTotal chunks',
                      style: t.meta.copyWith(fontSize: 11.5, color: p.text),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              SettingsSearchPill(
                value: _searchQuery,
                onChanged: _onSearchChanged,
                placeholder: 'Search long-term semantic memory (min 2 chars)...',
              ),
              const SizedBox(height: 12),
              if (_searchQuery.trim().length >= 2) ...[
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        _searching
                            ? 'Searching & re-ranking...'
                            : hits.isNotEmpty
                            ? 'Top ${hits.length} of $totalRaw matches (top 50% re-ranked)'
                            : 'No matching semantic chunks found.',
                        style: t.bodySmall.copyWith(fontSize: 12),
                      ),
                    ),
                    if (_searchResponse?.path != null)
                      Text(
                        _searchResponse!.path!,
                        style: t.mono.copyWith(
                          fontSize: 11,
                          color: p.textMuted,
                        ),
                      ),
                  ],
                ),
                if (hits.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  for (var i = 0; i < hits.length; i++) ...[
                    if (i > 0) const SizedBox(height: 8),
                    _SemanticHitCard(
                      hit: hits[i],
                      expanded: _expandedHitId == hits[i].id,
                      onToggleExpand: () => setState(() {
                        _expandedHitId = _expandedHitId == hits[i].id
                            ? null
                            : hits[i].id;
                      }),
                      onExclude: () => _excludeHit(hits[i].id),
                      onDelete: () => _deleteHit(hits[i].id),
                    ),
                  ],
                ],
              ] else
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 12,
                  ),
                  decoration: BoxDecoration(
                    color: p.panelInsetStrong,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Text(
                    _chunksTotal > 0
                        ? 'Type at least 2 characters above to search. Only the top 50% re-ranked matches (up to 5) are displayed.'
                        : 'No semantic memory chunks indexed yet. Completed chat sessions are chunked automatically.',
                    style: t.bodySmall.copyWith(fontSize: 12.5, height: 1.45),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

enum _MemoryDocKind {
  soul('SOUL.md', '~/.vigil/SOUL.md', 'Agent persona, tone, and principles.'),
  user(
    'USER.md',
    '~/.vigil/memories/USER.md',
    'Your profile and preferences.',
  ),
  memory(
    'MEMORY.md',
    '~/.vigil/memories/MEMORY.md',
    'Durable notes and environment facts.',
  );

  const _MemoryDocKind(this.filename, this.pathBadge, this.description);
  final String filename;
  final String pathBadge;
  final String description;
}

class _DocSummaryTile extends StatelessWidget {
  const _DocSummaryTile({
    required this.title,
    required this.subtitle,
    required this.current,
    required this.limit,
    required this.onTap,
  });

  final String title;
  final String subtitle;
  final int current;
  final int limit;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final pct = ((current / limit.clamp(1, 1000000)) * 100).round().clamp(
      0,
      100,
    );
    final nearCap = pct >= 70;

    return Pressable(
      onTap: onTap,
      scale: 0.985,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        decoration: BoxDecoration(
          color: p.panelInsetStrong,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: t.bodyCompact.copyWith(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      Text(
                        subtitle,
                        style: t.bodySmall.copyWith(fontSize: 11.5),
                      ),
                    ],
                  ),
                ),
                Icon(
                  Icons.chevron_right_rounded,
                  size: 17,
                  color: p.textMuted,
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                    child: Container(
                      height: 5,
                      color: p.text.withValues(alpha: 0.1),
                      alignment: Alignment.centerLeft,
                      child: FractionallySizedBox(
                        widthFactor: (pct / 100).clamp(0.04, 1.0),
                        child: Container(
                          height: 5,
                          decoration: BoxDecoration(
                            color: nearCap ? p.signalVermilion : p.text,
                            borderRadius: BorderRadius.circular(
                              KiteTokens.radiusFull,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Text(
                  '$current / $limit',
                  style: t.meta.copyWith(
                    fontSize: 11,
                    color: nearCap ? p.signalVermilion : p.textMuted,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _SemanticHitCard extends StatelessWidget {
  const _SemanticHitCard({
    required this.hit,
    required this.expanded,
    required this.onToggleExpand,
    required this.onExclude,
    required this.onDelete,
  });

  final MemorySearchHitDto hit;
  final bool expanded;
  final VoidCallback onToggleExpand;
  final VoidCallback onExclude;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.panelInsetStrong,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: p.surfaceSolid,
                        borderRadius: BorderRadius.circular(
                          KiteTokens.radiusFull,
                        ),
                      ),
                      child: Text(
                        '${(hit.finalScore * 100).round()}% match',
                        style: t.mono.copyWith(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    Text(
                      'sim ${hit.similarity.toStringAsFixed(2)} · ${hit.ageDays.toStringAsFixed(1)}d ago',
                      style: t.mono.copyWith(fontSize: 10.5, color: p.textMuted),
                    ),
                  ],
                ),
              ),
              Pressable(
                onTap: onExclude,
                scale: 0.95,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: p.surfaceSolid,
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                  ),
                  child: Text(
                    'Exclude',
                    style: t.chip.copyWith(fontSize: 11, color: p.textMuted),
                  ),
                ),
              ),
              const SizedBox(width: 4),
              Pressable(
                onTap: onDelete,
                scale: 0.92,
                semanticsLabel: 'Delete memory chunk',
                child: SizedBox(
                  width: 28,
                  height: 28,
                  child: Icon(
                    Icons.delete_outline_rounded,
                    size: 15,
                    color: p.textMuted,
                  ),
                ),
              ),
            ],
          ),
          if (hit.summary != null && hit.summary!.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              hit.summary!,
              style: t.bodyCompact.copyWith(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
          const SizedBox(height: 6),
          Text(
            hit.content,
            maxLines: expanded ? null : 3,
            overflow: expanded ? TextOverflow.visible : TextOverflow.ellipsis,
            style: t.bodySmall.copyWith(
              fontSize: 12.5,
              color: p.textSecondary,
              height: 1.45,
            ),
          ),
          if (hit.content.length > 180) ...[
            const SizedBox(height: 6),
            Pressable(
              onTap: onToggleExpand,
              child: Text(
                expanded ? 'Show less' : 'Show full chunk',
                style: t.chip.copyWith(fontSize: 11.5, color: p.textMuted),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Full-screen formatted DocumentModal editor matching `sections.tsx:3379-3500`.
class _MemoryDocModal extends StatefulWidget {
  const _MemoryDocModal({
    required this.kind,
    required this.initialData,
    required this.repo,
    required this.onSaved,
  });

  final _MemoryDocKind kind;
  final PersonalizationDto initialData;
  final SettingsRepository? repo;
  final void Function(PersonalizationDto updated, String? feedback) onSaved;

  @override
  State<_MemoryDocModal> createState() => _MemoryDocModalState();
}

class _MemoryDocModalState extends State<_MemoryDocModal> {
  late PersonalizationDto _data = widget.initialData;
  late final TextEditingController _soulCtrl = TextEditingController(
    text: widget.initialData.soulMd,
  );
  final _newEntryCtrl = TextEditingController();
  int? _editingIndex;
  final _editEntryCtrl = TextEditingController();
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _soulCtrl.dispose();
    _newEntryCtrl.dispose();
    _editEntryCtrl.dispose();
    super.dispose();
  }

  Future<void> _saveSoul() async {
    final text = _soulCtrl.text;
    if (text.trim().isEmpty || widget.repo == null || _saving) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final updated = await widget.repo!.updatePersonalization({'soul_md': text});
      widget.onSaved(
        updated,
        'Saved SOUL.md persona. Active on the next turn.',
      );
      if (mounted) Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = '$e';
          _saving = false;
        });
      }
    }
  }

  Future<void> _resetSoul() async {
    if (widget.repo == null || _saving) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final updated = await widget.repo!.updatePersonalization({
        'reset_soul': true,
      });
      if (!mounted) return;
      _soulCtrl.text = updated.soulMd;
      setState(() {
        _data = updated;
        _saving = false;
      });
      widget.onSaved(updated, 'Reset SOUL.md to the default Vigil persona.');
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = '$e';
          _saving = false;
        });
      }
    }
  }

  Future<void> _saveEntries(List<String> next) async {
    if (widget.repo == null || _saving) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    final key = widget.kind == _MemoryDocKind.user
        ? 'user_entries'
        : 'memory_entries';
    try {
      final updated = await widget.repo!.updatePersonalization({key: next});
      if (!mounted) return;
      setState(() {
        _data = updated;
        _saving = false;
        _editingIndex = null;
        _editEntryCtrl.clear();
      });
      widget.onSaved(
        updated,
        widget.kind == _MemoryDocKind.user
            ? 'Updated USER.md profile & opinion store.'
            : 'Updated MEMORY.md agent notes.',
      );
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = '$e';
          _saving = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    final isSoul = widget.kind == _MemoryDocKind.soul;
    final entries = widget.kind == _MemoryDocKind.user
        ? _data.userEntries
        : _data.memoryEntries;
    final usage = isSoul
        ? PersonalizationUsageDto(
            current: _soulCtrl.text.length,
            limit: _data.soulUsage.limit,
          )
        : (widget.kind == _MemoryDocKind.user
            ? _data.userUsage
            : _data.memoryUsage);
    final pct = ((usage.current / usage.limit.clamp(1, 1000000)) * 100)
        .round()
        .clamp(0, 100);

    return DocumentModal(
      title: widget.kind.filename,
      action: isSoul
          ? DocumentModalActionPill(
              label: _saving ? 'Saving...' : 'Save',
              icon: Icons.check_rounded,
              disabled: _saving || _soulCtrl.text.trim().isEmpty,
              onTap: _saveSoul,
            )
          : DocumentModalActionPill(
              label: 'Done',
              icon: Icons.check_rounded,
              onTap: () => Navigator.of(context).pop(),
            ),
      child: KiteCard(
        radius: 26,
        color: p.surfaceSolid,
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Formatted Document Header matching sections.tsx:3415-3457
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.start,
              spacing: 12,
              runSpacing: 8,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          widget.kind.filename,
                          style: t.cardTitle.copyWith(fontSize: 18),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 9,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: p.panelInsetStrong,
                            borderRadius: BorderRadius.circular(
                              KiteTokens.radiusFull,
                            ),
                          ),
                          child: Text(
                            widget.kind.pathBadge,
                            style: t.mono.copyWith(
                              fontSize: 11,
                              color: p.textMuted,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      widget.kind.description,
                      style: t.bodySmall.copyWith(fontSize: 12.5),
                    ),
                  ],
                ),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      '${usage.current} / ${usage.limit} chars',
                      style: t.mono.copyWith(fontSize: 11.5, color: p.textMuted),
                    ),
                    if (isSoul) ...[
                      const SizedBox(width: 12),
                      Pressable(
                        onTap: _saving ? null : _resetSoul,
                        child: Text(
                          'Reset',
                          style: t.chip.copyWith(
                            fontSize: 12,
                            color: p.textMuted,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
            const SizedBox(height: 12),
            Divider(color: p.border, height: 1),
            const SizedBox(height: 14),
            if (_error != null) ...[
              SettingsFeedbackBanner(message: _error!, isError: true),
              const SizedBox(height: 10),
            ],
            if (isSoul)
              Expanded(
                child: TextField(
                  controller: _soulCtrl,
                  expands: true,
                  maxLines: null,
                  minLines: null,
                  textAlignVertical: TextAlignVertical.top,
                  onChanged: (_) => setState(() {}),
                  style: t.mono.copyWith(fontSize: 13, height: 1.55),
                  decoration: InputDecoration(
                    filled: true,
                    fillColor: p.panelInsetStrong,
                    hintText: 'Write persona instructions in Markdown...',
                    hintStyle: t.bodyMuted,
                    contentPadding: const EdgeInsets.all(14),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(18),
                      borderSide: BorderSide(color: p.border),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(18),
                      borderSide: BorderSide(color: p.borderStrong),
                    ),
                  ),
                ),
              )
            else ...[
              // Budget bar (MemoryEntriesEditor)
              ClipRRect(
                borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                child: Container(
                  height: 6,
                  color: p.text.withValues(alpha: 0.08),
                  alignment: Alignment.centerLeft,
                  child: FractionallySizedBox(
                    widthFactor: (pct / 100).clamp(0.02, 1.0),
                    child: Container(
                      height: 6,
                      color: p.text.withValues(alpha: pct > 90 ? 0.95 : 0.65),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Expanded(
                child: entries.isEmpty
                    ? Center(
                        child: Text(
                          'No entries saved yet. Add one below.',
                          style: t.bodySmall,
                        ),
                      )
                    : ListView.separated(
                        itemCount: entries.length,
                        separatorBuilder: (_, _) => const SizedBox(height: 8),
                        itemBuilder: (ctx, idx) {
                          final isEditing = _editingIndex == idx;
                          return Container(
                            padding: const EdgeInsets.all(13),
                            decoration: BoxDecoration(
                              color: p.panelInsetStrong,
                              borderRadius: BorderRadius.circular(16),
                            ),
                            child: isEditing
                                ? Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.stretch,
                                    children: [
                                      TextField(
                                        controller: _editEntryCtrl,
                                        maxLines: 3,
                                        minLines: 1,
                                        style: t.bodyCompact.copyWith(
                                          fontSize: 13,
                                        ),
                                        decoration: InputDecoration(
                                          isDense: true,
                                          filled: true,
                                          fillColor: p.surfaceSolid,
                                          contentPadding: const EdgeInsets.all(
                                            10,
                                          ),
                                          border: OutlineInputBorder(
                                            borderRadius: BorderRadius.circular(
                                              12,
                                            ),
                                            borderSide: BorderSide(
                                              color: p.border,
                                            ),
                                          ),
                                        ),
                                      ),
                                      const SizedBox(height: 8),
                                      Row(
                                        mainAxisAlignment:
                                            MainAxisAlignment.end,
                                        children: [
                                          Pressable(
                                            onTap: () => setState(() {
                                              _editingIndex = null;
                                              _editEntryCtrl.clear();
                                            }),
                                            child: Padding(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                    horizontal: 10,
                                                    vertical: 6,
                                                  ),
                                              child: Text(
                                                'Cancel',
                                                style: t.chip.copyWith(
                                                  fontSize: 12,
                                                  color: p.textMuted,
                                                ),
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 6),
                                          Pressable(
                                            onTap: _saving
                                                ? null
                                                : () {
                                                    final clean =
                                                        _editEntryCtrl.text
                                                            .trim();
                                                    if (clean.isEmpty) return;
                                                    final next = [...entries];
                                                    next[idx] = clean;
                                                    _saveEntries(next);
                                                  },
                                            child: Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                    horizontal: 12,
                                                    vertical: 6,
                                                  ),
                                              decoration: BoxDecoration(
                                                color: p.btnPrimaryBg,
                                                borderRadius:
                                                    BorderRadius.circular(
                                                      KiteTokens.radiusFull,
                                                    ),
                                              ),
                                              child: Text(
                                                'Save',
                                                style: t.chip.copyWith(
                                                  fontSize: 12,
                                                  color: p.btnPrimaryInk,
                                                ),
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                  )
                                : Row(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Expanded(
                                        child: Text(
                                          entries[idx],
                                          style: t.bodyCompact.copyWith(
                                            fontSize: 13,
                                            height: 1.45,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Pressable(
                                        onTap: () => setState(() {
                                          _editingIndex = idx;
                                          _editEntryCtrl.text = entries[idx];
                                        }),
                                        child: Icon(
                                          Icons.edit_outlined,
                                          size: 16,
                                          color: p.textMuted,
                                        ),
                                      ),
                                      const SizedBox(width: 10),
                                      Pressable(
                                        onTap: _saving
                                            ? null
                                            : () {
                                                final next = [...entries]
                                                  ..removeAt(idx);
                                                _saveEntries(next);
                                              },
                                        child: Icon(
                                          Icons.delete_outline_rounded,
                                          size: 16,
                                          color: p.textMuted,
                                        ),
                                      ),
                                    ],
                                  ),
                          );
                        },
                      ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: Container(
                      height: 44,
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      decoration: BoxDecoration(
                        color: p.panelInsetStrong,
                        borderRadius: BorderRadius.circular(
                          KiteTokens.radiusFull,
                        ),
                        border: Border.all(color: p.border),
                      ),
                      alignment: Alignment.center,
                      child: TextField(
                        controller: _newEntryCtrl,
                        style: t.bodyCompact.copyWith(fontSize: 13),
                        onSubmitted: (v) {
                          final clean = v.trim();
                          if (clean.isEmpty || _saving) return;
                          _newEntryCtrl.clear();
                          _saveEntries([...entries, clean]);
                        },
                        decoration: InputDecoration(
                          isDense: true,
                          border: InputBorder.none,
                          hintText: widget.kind == _MemoryDocKind.user
                              ? 'Add user fact or preference...'
                              : 'Add durable agent note...',
                          hintStyle: t.bodyMuted.copyWith(fontSize: 13),
                          contentPadding: EdgeInsets.zero,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Pressable(
                    onTap: _saving
                        ? null
                        : () {
                            final clean = _newEntryCtrl.text.trim();
                            if (clean.isEmpty) return;
                            _newEntryCtrl.clear();
                            _saveEntries([...entries, clean]);
                          },
                    scale: 0.96,
                    child: Container(
                      height: 44,
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      decoration: BoxDecoration(
                        color: p.btnPrimaryBg,
                        borderRadius: BorderRadius.circular(
                          KiteTokens.radiusFull,
                        ),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        'Add',
                        style: t.chip.copyWith(
                          fontSize: 12.5,
                          color: p.btnPrimaryInk,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
