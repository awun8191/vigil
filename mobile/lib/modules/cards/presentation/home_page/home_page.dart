import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/di/injection.dart';
import '../../../../core/router/chat_intent.dart';
import '../../../../core/theme/kite_theme.dart';
import '../../../../core/theme/kite_tokens.dart';
import '../../../../shared/a2ui/a2ui_renderer.dart';
import '../../../../shared/widgets/kite_card.dart';
import '../../../../shared/widgets/kite_controls.dart';
import '../../../../shared/widgets/kite_indicators.dart';
import '../../../../shared/widgets/pressable.dart';
import '../../../chat/data/models/chat_models.dart';
import '../../../chat/repository/chat_repository.dart';
import '../../../settings/data/models/settings_models.dart';
import '../../../settings/data/settings_repository.dart';
import '../../../tasks/bloc/today_bloc.dart';
import '../../../widgets/data/widget_models.dart';
import '../../../widgets/data/widgets_repository.dart';
import '../../bloc/cards_bloc.dart';
import '../../data/models/card_models.dart';
import 'widgets/card_detail_sheet.dart';
import 'widgets/card_tile.dart';
import 'widgets/home_header.dart';
import 'widgets/proactivity_pill.dart';
import 'widgets/today_panel.dart';

enum _HomeViewSection { panels, usage }

/// Home surface matching `web/src/components/hark/DesktopHomeView.tsx` (mobile
/// layout): greeting + proactivity pill, `Panels / Usage & Runtime` switcher,
/// Your panels (A2UI), Today, Memory & Compaction, Usage & Model Spend,
/// Provider Context, Active Configs, and the proactive Briefing stream.
class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  _HomeViewSection _section = _HomeViewSection.panels;
  bool _menuOpen = false;

  List<WidgetDto> _widgets = const [];
  bool _widgetsLoading = true;
  bool _widgetsError = false;

  UserSettingsDto _settings = const UserSettingsDto();
  SystemLimitsDto _limits = const SystemLimitsDto();
  ModelCatalogDto _catalog = const ModelCatalogDto();
  ContextUsageDto? _contextUsage;
  int? _indexedChunks;
  int _connectedMcpCount = 0;

  @override
  void initState() {
    super.initState();
    context.read<CardsBloc>().add(const CardsStarted());
    context.read<TodayBloc>().add(const TodayStarted());
    unawaited(_loadDashboardExtras());
  }

  Future<void> _loadDashboardExtras() async {
    final widgetsRepo = sl.isRegistered<WidgetsRepository>()
        ? sl<WidgetsRepository>()
        : null;
    final settingsRepo = sl.isRegistered<SettingsRepository>()
        ? sl<SettingsRepository>()
        : null;
    final chatRepo = sl.isRegistered<ChatRepository>()
        ? sl<ChatRepository>()
        : null;

    var nextWidgets = _widgets;
    var nextWidgetsError = false;
    var nextSettings = _settings;
    var nextLimits = _limits;
    var nextCatalog = _catalog;
    var nextChunks = _indexedChunks;
    var nextMcpCount = _connectedMcpCount;
    var nextContext = _contextUsage;

    await Future.wait([
      if (widgetsRepo != null)
        widgetsRepo
            .listWidgets()
            .then((items) => nextWidgets = items)
            .catchError((Object _) {
              nextWidgetsError = true;
              return const <WidgetDto>[];
            }),
      if (settingsRepo != null) ...[
        settingsRepo
            .getUserSettings()
            .then((v) => nextSettings = v)
            .catchError((Object _) => nextSettings),
        settingsRepo
            .getLimits()
            .then((v) => nextLimits = v)
            .catchError((Object _) => nextLimits),
        settingsRepo
            .getModelCatalog()
            .then((v) => nextCatalog = v)
            .catchError((Object _) => nextCatalog),
        settingsRepo
            .getMemoryChunksCount()
            .then<int?>((v) => nextChunks = v)
            .catchError((Object _) => nextChunks),
        settingsRepo
            .getMcpServers()
            .then((list) => nextMcpCount = list.where((s) => s.enabled).length)
            .catchError((Object _) => 0),
      ],
      if (chatRepo != null)
        chatRepo
            .getPrimarySession()
            .then((s) => chatRepo.getContextUsage(s.sessionId))
            .then<ContextUsageDto?>((usage) => nextContext = usage)
            .catchError((Object _) => nextContext),
    ]);

    if (!mounted) return;
    setState(() {
      _widgets = nextWidgets;
      _widgetsLoading = false;
      _widgetsError = nextWidgetsError;
      _settings = nextSettings;
      _limits = nextLimits;
      _catalog = nextCatalog;
      _indexedChunks = nextChunks;
      _connectedMcpCount = nextMcpCount;
      _contextUsage = nextContext;
    });
  }

  void _openCard(CardDto card) {
    CardDetailSheet.show(
      context,
      card: card,
      onDismiss: () => context.read<CardsBloc>().add(
        CardDismissed(cardId: card.id),
      ),
    );
  }

  void _executeCardVerb(CardDto card) {
    final coordinator = sl.isRegistered<AppChromeCoordinator>()
        ? sl<AppChromeCoordinator>()
        : null;
    if (coordinator != null) {
      final prompt =
          'Help me with this: ${card.title}. ${card.summary ?? ''}'.trim();
      coordinator.dispatchChatIntent(ChatIntent.send(prompt));
    }
    GoRouter.maybeOf(context)?.go('/chat');
  }

  void _seedChat(String prompt) {
    final coordinator = sl.isRegistered<AppChromeCoordinator>()
        ? sl<AppChromeCoordinator>()
        : null;
    coordinator?.dispatchChatIntent(ChatIntent.seed(prompt));
    GoRouter.maybeOf(context)?.go('/chat');
  }

  Future<void> _deleteWidget(String widgetId) async {
    final repo = sl.isRegistered<WidgetsRepository>()
        ? sl<WidgetsRepository>()
        : null;
    if (repo == null) return;
    final previous = _widgets;
    setState(() {
      _widgets = _widgets.where((w) => w.id != widgetId).toList();
    });
    try {
      await repo.deleteWidget(widgetId);
    } catch (_) {
      if (mounted) setState(() => _widgets = previous);
    }
  }

  static int _rank(String urgency) => switch (urgency) {
    'critical' => 0,
    'high' => 1,
    'medium' => 2,
    _ => 3,
  };

  static CardDto? _topCard(List<CardDto> cards) {
    final open = cards.where((c) => c.isOpen).toList();
    if (open.isEmpty) return null;
    open.sort((a, b) => _rank(a.urgency).compareTo(_rank(b.urgency)));
    return open.first;
  }

  @override
  Widget build(BuildContext context) {
    final cardsBloc = context.read<CardsBloc>();
    final t = context.kiteType;
    final p = context.kite;
    final topInset = MediaQuery.paddingOf(context).top + 74;

    return BlocListener<TodayBloc, TodayState>(
      listener: (context, todayState) {
        if (sl.isRegistered<AppChromeCoordinator>()) {
          final active = todayState.forVigil
              .where(
                (it) =>
                    it.status == 'in_progress' ||
                    it.status == 'awaiting_approval',
              )
              .length;
          sl<AppChromeCoordinator>().setActiveBackgroundCount(active);
        }
      },
      child: RefreshIndicator(
        onRefresh: () async {
          cardsBloc.add(const CardsRefreshRequested());
          context.read<TodayBloc>().add(const TodayRefreshRequested());
          await Future.wait([
            cardsBloc.stream.firstWhere(
              (s) => s is CardsLoaded || s is CardsError,
            ),
            _loadDashboardExtras(),
          ]);
        },
        child: BlocBuilder<CardsBloc, CardsState>(
          builder: (context, state) {
            if (state is CardsLoading && state.cards.isEmpty) {
              return const Center(child: CircularProgressIndicator());
            }

            final top = _topCard(state.cards);
            final error = state.failure;

            final items = <Widget>[
              HomeHeader(cardCount: state.cards.length),
              if (top != null) ...[
                const SizedBox(height: 16),
                ProactivityPill(
                  card: top,
                  onTap: () => _openCard(top),
                  onVerbTap: () => _executeCardVerb(top),
                ),
              ],
              const SizedBox(height: 18),
              _SectionDropdown(
                section: _section,
                open: _menuOpen,
                onToggle: () => setState(() => _menuOpen = !_menuOpen),
                onSelect: (next) => setState(() {
                  _section = next;
                  _menuOpen = false;
                }),
              ),
              const SizedBox(height: 14),
              if (_section == _HomeViewSection.panels) ...[
                RepaintBoundary(
                  child: _PanelsCard(
                    widgets: _widgets,
                    loading: _widgetsLoading,
                    error: _widgetsError,
                    onRetry: _loadDashboardExtras,
                    onCreatePanel: () =>
                        _seedChat('Create a new dashboard panel'),
                    onAskVigil: (panel) =>
                        _seedChat('About my "${panel.title}" panel: '),
                    onDelete: (panel) => _deleteWidget(panel.id),
                  ),
                ),
                const SizedBox(height: 14),
                RepaintBoundary(
                  child: TodayPanel(
                    onOpenTasks: () => GoRouter.maybeOf(context)?.go('/tasks'),
                  ),
                ),
                const SizedBox(height: 14),
                RepaintBoundary(
                  child: _MemoryCompactionCard(
                    indexedChunks: _indexedChunks,
                    onInspectMemory: () =>
                        GoRouter.maybeOf(context)?.push('/settings/memory'),
                  ),
                ),
                if (error != null) ...[
                  const SizedBox(height: 14),
                  _ErrorBanner(
                    message: state.cards.isEmpty
                        ? error.message
                        : "Couldn't refresh: ${error.message}",
                    onRetry: () =>
                        context.read<CardsBloc>().add(const CardsStarted()),
                  ),
                ],
                const SizedBox(height: 20),
                Row(
                  children: [
                    Expanded(
                      child: Text('Briefing', style: t.cardTitle),
                    ),
                    if (state.cards.isNotEmpty)
                      Text(
                        '${state.cards.length}',
                        style: t.meta.copyWith(fontSize: 12),
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                if (state.cards.isEmpty) _EmptyBriefingCard(onPrompt: _seedChat),
              ] else ...[
                RepaintBoundary(
                  child: _UsageBudgetCard(
                    dailyCap: _limits.maxCostUsdPerRun,
                    monthlyCap: _settings.spendingCapUsdMonthly,
                    maxSteps: _settings.mainAgentMaxIterations,
                    subMaxSteps: _settings.subagentMaxIterations,
                  ),
                ),
                const SizedBox(height: 14),
                RepaintBoundary(
                  child: _ProviderContextCard(usage: _contextUsage),
                ),
                const SizedBox(height: 14),
                RepaintBoundary(
                  child: _ActiveConfigsCard(
                    settings: _settings,
                    limits: _limits,
                    catalog: _catalog,
                    contextUsage: _contextUsage,
                    connectedMcpCount: _connectedMcpCount,
                    onConfigure: (section) =>
                        GoRouter.maybeOf(context)?.push('/settings/$section'),
                  ),
                ),
              ],
            ];

            final showCards =
                _section == _HomeViewSection.panels && state.cards.isNotEmpty;
            final cardCount = showCards ? state.cards.length : 0;
            final totalCount = items.length + cardCount + 1;

            return ListView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: EdgeInsets.fromLTRB(16, topInset, 16, 36),
              itemCount: totalCount,
              itemBuilder: (context, index) {
                if (index < items.length) return items[index];
                final cardIdx = index - items.length;
                if (cardIdx < cardCount) {
                  final card = state.cards[cardIdx];
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: CardTile(
                      key: ValueKey(card.id),
                      card: card,
                      onOpen: () => _openCard(card),
                      onDismiss: () => context.read<CardsBloc>().add(
                        CardDismissed(cardId: card.id),
                      ),
                      onFeedback: (feedback) => context.read<CardsBloc>().add(
                        CardFeedbackSubmitted(
                          cardId: card.id,
                          feedback: feedback,
                        ),
                      ),
                    ),
                  );
                }
                return Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Center(
                    child: Text(
                      'Vigil · Self-hosted',
                      style: t.bodySmall.copyWith(color: p.textMuted),
                    ),
                  ),
                );
              },
            );
          },
        ),
      ),
    );
  }
}

class _SectionDropdown extends StatelessWidget {
  const _SectionDropdown({
    required this.section,
    required this.open,
    required this.onToggle,
    required this.onSelect,
  });

  final _HomeViewSection section;
  final bool open;
  final VoidCallback onToggle;
  final ValueChanged<_HomeViewSection> onSelect;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Pressable(
          onTap: onToggle,
          scale: 0.97,
          semanticsLabel: 'Switch home section',
          child: GlassPill(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  section == _HomeViewSection.panels
                      ? 'Panels'
                      : 'Usage & Runtime',
                  style: t.chip.copyWith(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                    color: p.text,
                  ),
                ),
                const SizedBox(width: 6),
                AnimatedRotation(
                  turns: open ? 0.5 : 0,
                  duration: const Duration(milliseconds: 180),
                  child: Icon(
                    Icons.keyboard_arrow_down_rounded,
                    size: 16,
                    color: p.text,
                  ),
                ),
              ],
            ),
          ),
        ),
        if (open) ...[
          const SizedBox(height: 8),
          SizedBox(
            width: 224,
            child: KiteCard(
              radius: 18,
              blur: 20,
              color: p.surfaceSolid,
              padding: const EdgeInsets.all(6),
              child: Column(
                children: [
                  _DropdownOption(
                    label: 'Panels',
                    selected: section == _HomeViewSection.panels,
                    onTap: () => onSelect(_HomeViewSection.panels),
                  ),
                  _DropdownOption(
                    label: 'Usage & Runtime',
                    selected: section == _HomeViewSection.usage,
                    onTap: () => onSelect(_HomeViewSection.usage),
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class _DropdownOption extends StatelessWidget {
  const _DropdownOption({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Pressable(
      onTap: onTap,
      scale: 0.98,
      child: Container(
        height: 40,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(
          color: selected ? p.panelInsetStrong : Colors.transparent,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          children: [
            Expanded(
              child: Text(
                label,
                style: t.bodyCompact.copyWith(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w500,
                  color: p.text,
                ),
              ),
            ),
            if (selected) Icon(Icons.check_rounded, size: 15, color: p.text),
          ],
        ),
      ),
    );
  }
}

class _PanelsCard extends StatelessWidget {
  const _PanelsCard({
    required this.widgets,
    required this.loading,
    required this.error,
    required this.onRetry,
    required this.onCreatePanel,
    required this.onAskVigil,
    required this.onDelete,
  });

  final List<WidgetDto> widgets;
  final bool loading;
  final bool error;
  final VoidCallback onRetry;
  final VoidCallback onCreatePanel;
  final ValueChanged<WidgetDto> onAskVigil;
  final ValueChanged<WidgetDto> onDelete;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return KiteCard(
      radius: 26,
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text('Your panels', style: t.cardTitle)),
              Pressable(
                onTap: onCreatePanel,
                semanticsLabel: 'Create a new panel',
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 5,
                  ),
                  decoration: BoxDecoration(
                    color: p.panelInsetStrong,
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                    border: Border.all(color: p.border),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.add_rounded, size: 13, color: p.text),
                      const SizedBox(width: 4),
                      Text(
                        'New',
                        style: t.chip.copyWith(fontSize: 11.5, color: p.text),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          if (loading)
            _InsetNote(text: 'Loading panels...')
          else if (error)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: p.panelInsetStrong,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Panels are unavailable right now.',
                    style: t.bodyCompact.copyWith(color: p.textMuted),
                  ),
                  const SizedBox(height: 6),
                  KiteTextButton(label: 'Retry', onPressed: onRetry),
                ],
              ),
            )
          else if (widgets.isEmpty)
            const _InsetNote(
              text: 'No panels yet. Ask Vigil to track something from chat.',
            )
          else
            for (var i = 0; i < widgets.length; i++) ...[
              if (i > 0) const SizedBox(height: 10),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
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
                          child: Text(
                            widgets[i].title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: t.title.copyWith(fontSize: 14),
                          ),
                        ),
                        KiteIconButton(
                          icon: Icons.chat_bubble_outline_rounded,
                          size: 28,
                          iconSize: 14,
                          semanticsLabel: 'Ask Vigil about ${widgets[i].title}',
                          onPressed: () => onAskVigil(widgets[i]),
                        ),
                        KiteIconButton(
                          icon: Icons.close_rounded,
                          size: 28,
                          iconSize: 14,
                          semanticsLabel: 'Remove ${widgets[i].title}',
                          onPressed: () => onDelete(widgets[i]),
                        ),
                      ],
                    ),
                    if (widgets[i].components.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      A2UiRenderer(
                        components: widgets[i].components,
                        dataModel: widgets[i].dataModel,
                        rootId: widgets[i].rootId,
                        onAction: (_, action) => onAskVigil(widgets[i]),
                      ),
                    ],
                  ],
                ),
              ),
            ],
        ],
      ),
    );
  }
}

class _MemoryCompactionCard extends StatelessWidget {
  const _MemoryCompactionCard({
    required this.indexedChunks,
    required this.onInspectMemory,
  });

  final int? indexedChunks;
  final VoidCallback onInspectMemory;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return KiteCard(
      radius: 26,
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text('Memory & Compaction', style: t.cardTitle),
              ),
              Text('30d · ONNX', style: t.meta),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              const Expanded(
                child: _MetricTile(
                  label: 'Rolling',
                  value: '8 turns',
                  sub: 'Verbatim',
                ),
              ),
              const SizedBox(width: 8),
              const Expanded(
                child: _MetricTile(
                  label: 'Vector',
                  value: '384d',
                  sub: 'int8',
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _MetricTile(
                  label: 'Chunks',
                  value: indexedChunks != null ? '$indexedChunks' : '—',
                  sub: 'pgvector',
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Divider(color: p.border, height: 1),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: Text(
                  'Embedder: bge-small-en-v1.5',
                  style: t.bodySmall.copyWith(fontSize: 12),
                ),
              ),
              KiteTextButton(
                label: 'Inspect Memory',
                onPressed: onInspectMemory,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _UsageBudgetCard extends StatelessWidget {
  const _UsageBudgetCard({
    required this.dailyCap,
    required this.monthlyCap,
    required this.maxSteps,
    required this.subMaxSteps,
  });

  final double dailyCap;
  final double monthlyCap;
  final int maxSteps;
  final int subMaxSteps;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final ratio = ((dailyCap / (monthlyCap <= 0 ? 1 : monthlyCap)) * 6).clamp(
      0.08,
      1.0,
    );

    return KiteCard(
      radius: 26,
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text('Usage & Model Spend', style: t.cardTitle),
              ),
              Text('Run Budget', style: t.meta),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text(
                '\$${dailyCap.toStringAsFixed(2)}',
                style: t.serifMetric,
              ),
              const SizedBox(width: 8),
              Text(
                '/ \$${monthlyCap.toStringAsFixed(2)} monthly cap',
                style: t.bodySmall.copyWith(fontSize: 13),
              ),
            ],
          ),
          const SizedBox(height: 14),
          KiteProgressBar(value: ratio, color: p.signalVermilion),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: _MetricTile(
                  label: 'Monthly Cap',
                  value: '\$${monthlyCap.toStringAsFixed(2)} / mo',
                  compact: true,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _MetricTile(
                  label: 'Run Limits',
                  value: 'Main $maxSteps · Sub $subMaxSteps',
                  compact: true,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ProviderContextCard extends StatelessWidget {
  const _ProviderContextCard({required this.usage});

  final ContextUsageDto? usage;

  String _fmtTok(int? tokens) {
    if (tokens == null) return '-';
    if (tokens >= 1000) return '${(tokens / 1000).toStringAsFixed(1)}k';
    return '$tokens';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final limit = usage?.contextLimitTokens ?? 64000;
    final used = usage?.estimatedTokens;
    final pct = used != null && limit > 0
        ? ((used / limit) * 100).round().clamp(0, 100)
        : 0;
    final threshold = usage != null && limit > 0
        ? (usage!.compactionThresholdTokens / limit).clamp(0.0, 1.0)
        : 0.70;
    final barColor =
        used != null &&
            usage != null &&
            used >= usage!.compactionThresholdTokens &&
            usage!.compactionThresholdTokens > 0
        ? p.signalVermilion
        : pct >= 55
        ? p.signalAmber
        : p.text;

    return KiteCard(
      radius: 26,
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text('Provider Context', style: t.cardTitle),
              ),
              Flexible(
                child: Text(
                  (usage?.model.isNotEmpty ?? false) ? usage!.model : 'Default',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: t.meta,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text(_fmtTok(used), style: t.serifMetric),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '/ ${_fmtTok(limit)} tokens (${used != null ? '$pct%' : '-'})',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: t.bodySmall.copyWith(fontSize: 13),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          KiteProgressBar(
            value: used != null ? (pct / 100).clamp(0.04, 1.0) : 0,
            color: barColor,
            threshold: threshold,
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: _MetricTile(
                  label: 'System',
                  value: '${_fmtTok(usage?.systemPromptTokens)} tok',
                  sub: 'SOUL & skills',
                  compact: true,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _MetricTile(
                  label: 'Tools',
                  value: '${_fmtTok(usage?.toolSchemasTokens)} tok',
                  sub: usage != null ? '${usage!.toolCount} tools' : 'Declared',
                  compact: true,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _MetricTile(
                  label: 'History',
                  value: usage != null
                      ? '${_fmtTok(usage!.historyTokens + usage!.rollingSummaryTokens)} tok'
                      : '- tok',
                  sub: usage != null
                      ? '${usage!.uncompactedTurns} turns'
                      : 'Thread',
                  compact: true,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ActiveConfigsCard extends StatelessWidget {
  const _ActiveConfigsCard({
    required this.settings,
    required this.limits,
    required this.catalog,
    required this.contextUsage,
    required this.connectedMcpCount,
    required this.onConfigure,
  });

  final UserSettingsDto settings;
  final SystemLimitsDto limits;
  final ModelCatalogDto catalog;
  final ContextUsageDto? contextUsage;
  final int connectedMcpCount;
  final ValueChanged<String> onConfigure;

  String _ttl(int seconds) {
    if (seconds >= 3600 && seconds % 3600 == 0) {
      return '${seconds ~/ 3600}h';
    }
    if (seconds >= 60) return '${(seconds / 60).round()}m';
    return '${seconds}s';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    final prov = catalog.activeProviderSpec;
    final modelDot = prov != null
        ? (prov.isReady ? p.signalEmerald : p.signalAmber)
        : null;
    final modelLabel = catalog.activeModelId.isNotEmpty
        ? catalog.activeModelId
        : settings.preferredModelId.isNotEmpty
        ? settings.preferredModelId
        : (contextUsage?.model.isNotEmpty ?? false)
        ? contextUsage!.model
        : settings.preferredModelTier;

    return KiteCard(
      radius: 26,
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text('Active Configs', style: t.cardTitle)),
              KiteTextButton(
                label: 'Configure',
                onPressed: () => onConfigure('usage'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          _ConfigRow(
            label: 'Reasoning Model',
            value: modelLabel,
            dotColor: modelDot,
            onTap: () => onConfigure('usage'),
          ),
          Divider(color: p.border, height: 1),
          _ConfigRow(
            label: 'Loop Limits',
            value:
                '${settings.mainAgentMaxIterations} main · ${settings.subagentMaxIterations} sub',
            onTap: () => onConfigure('agents'),
          ),
          Divider(color: p.border, height: 1),
          _ConfigRow(
            label: 'Task TTLs',
            value:
                '${_ttl(settings.backgroundTaskTtlSeconds)} bg · ${_ttl(settings.subagentTtlSeconds)} sub',
            onTap: () => onConfigure('agents'),
          ),
          Divider(color: p.border, height: 1),
          _ConfigRow(
            label: 'Sandbox Memory',
            value: limits.dockerMemoryLimit,
            onTap: () => onConfigure('security'),
          ),
          Divider(color: p.border, height: 1),
          _ConfigRow(
            label: 'Sandbox Internet',
            value: settings.sandboxInternetEnabled ? 'Enabled' : 'Isolated',
            dotColor: settings.sandboxInternetEnabled
                ? p.signalEmerald
                : p.textMuted,
            onTap: () => onConfigure('security'),
          ),
          Divider(color: p.border, height: 1),
          _ConfigRow(
            label: 'Browser Driver',
            value: settings.defaultBrowserDriver,
            onTap: () => onConfigure('connectors'),
          ),
          Divider(color: p.border, height: 1),
          _ConfigRow(
            label: 'MCP Connectors',
            value: '$connectedMcpCount connected',
            dotColor: connectedMcpCount > 0 ? p.signalEmerald : null,
            onTap: () => onConfigure('connectors'),
          ),
          Divider(color: p.border, height: 1),
          const _ConfigRow(
            label: 'Embedding Model',
            value: 'bge-small-en-v1.5',
          ),
        ],
      ),
    );
  }
}

class _ConfigRow extends StatelessWidget {
  const _ConfigRow({
    required this.label,
    required this.value,
    this.dotColor,
    this.onTap,
  });

  final String label;
  final String value;
  final Color? dotColor;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    final row = Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(
        children: [
          Text(
            label,
            style: t.bodyCompact.copyWith(
              color: p.textMuted,
              fontWeight: FontWeight.w500,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                if (dotColor != null) ...[
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: dotColor,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 6),
                ],
                Flexible(
                  child: Text(
                    value,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.right,
                    style: t.bodyCompact.copyWith(
                      fontWeight: FontWeight.w500,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
                if (onTap != null) ...[
                  const SizedBox(width: 4),
                  Icon(
                    Icons.chevron_right_rounded,
                    size: 15,
                    color: p.textMuted,
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );

    if (onTap == null) return row;
    return Pressable(onTap: onTap, scale: 0.99, child: row);
  }
}

class _MetricTile extends StatelessWidget {
  const _MetricTile({
    required this.label,
    required this.value,
    this.sub,
    this.compact = false,
  });

  final String label;
  final String value;
  final String? sub;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 12 : 14,
        vertical: compact ? 11 : 13,
      ),
      decoration: BoxDecoration(
        color: p.panelInsetStrong,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: t.bodySmall.copyWith(fontSize: 11.5),
          ),
          SizedBox(height: compact ? 6 : 8),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: (compact ? t.title : t.cardTitle).copyWith(
              fontSize: compact ? 14 : 20,
              height: 1.1,
              fontWeight: FontWeight.w600,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
          if (sub != null) ...[
            const SizedBox(height: 4),
            Text(
              sub!,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: t.bodySmall.copyWith(fontSize: 11),
            ),
          ],
        ],
      ),
    );
  }
}

class _InsetNote extends StatelessWidget {
  const _InsetNote({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      decoration: BoxDecoration(
        color: p.panelInsetStrong,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Text(
        text,
        style: t.bodyCompact.copyWith(color: p.textMuted),
      ),
    );
  }
}

class _EmptyBriefingCard extends StatelessWidget {
  const _EmptyBriefingCard({required this.onPrompt});

  final ValueChanged<String> onPrompt;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;

    return Column(
      children: [
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
          child: Column(
            children: [
              Icon(Icons.inbox_outlined, size: 36, color: p.textMuted),
              const SizedBox(height: 10),
              Text("You're all caught up.", style: t.cardTitle),
              const SizedBox(height: 4),
              Text(
                'Vigil is monitoring in the background.',
                textAlign: TextAlign.center,
                style: t.bodySmall,
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          alignment: WrapAlignment.center,
          children: [
            for (final prompt in const [
              'What needs my attention?',
              'Summarise my day',
              'Draft a reply',
            ])
              Pressable(
                onTap: () => onPrompt(prompt),
                scale: 0.97,
                semanticsLabel: prompt,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: p.card,
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                    border: Border.all(color: p.border),
                  ),
                  child: Text(
                    prompt,
                    style: t.bodyCompact.copyWith(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w500,
                      color: p.textSecondary,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

class _ErrorBanner extends StatelessWidget {
  const _ErrorBanner({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
      decoration: BoxDecoration(
        color: p.tagUrgentBg,
        borderRadius: BorderRadius.circular(KiteTokens.radiusSm),
        border: Border.all(color: p.tagUrgentBorder),
      ),
      child: Row(
        children: [
          Icon(Icons.error_outline, size: 16, color: p.signalVermilion),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: t.bodySmall.copyWith(color: p.signalVermilion),
            ),
          ),
          KiteTextButton(label: 'Retry', onPressed: onRetry),
        ],
      ),
    );
  }
}
