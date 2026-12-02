import 'package:flutter/material.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/document_modal.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../data/models/settings_models.dart';
import '../../../data/settings_repository.dart';
import 'settings_primitives.dart';

/// Matches `AIModelPickerCard` in `web/src/components/settings/sections.tsx`
/// (1676-2035), including the full-screen `Select AI Model` [DocumentModal]
/// with provider tabs, model search + custom model ID selection, and inline
/// provider API key pills backed by [CredentialDialog].
class AiModelPickerCard extends StatefulWidget {
  const AiModelPickerCard({
    super.key,
    required this.catalog,
    required this.vaultSecrets,
    required this.repo,
    required this.onUpdated,
  });

  final ModelCatalogDto catalog;
  final List<VaultSecretDto> vaultSecrets;
  final SettingsRepository? repo;
  final VoidCallback onUpdated;

  @override
  State<AiModelPickerCard> createState() => _AiModelPickerCardState();
}

class _AiModelPickerCardState extends State<AiModelPickerCard> {
  String? _feedbackText;
  bool _feedbackError = false;

  Future<void> _openPicker() async {
    final selected = await showGeneralDialog<(String, String)?>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Close Select AI Model',
      barrierColor: Colors.transparent,
      transitionDuration: const Duration(milliseconds: 220),
      pageBuilder: (ctx, anim, sec) => _ModelPickerModal(
        initialCatalog: widget.catalog,
        vaultSecrets: widget.vaultSecrets,
        repo: widget.repo,
        onSecretsChanged: widget.onUpdated,
      ),
      transitionBuilder: (ctx, anim, sec, child) =>
          FadeTransition(opacity: anim, child: child),
    );
    if (selected == null || !mounted || widget.repo == null) return;
    final (provider, modelId) = selected;
    try {
      final updated = await widget.repo!.updateUserSettings({
        'preferred_model_provider': provider,
        'preferred_model_id': modelId,
      });
      if (!mounted) return;
      setState(() {
        _feedbackError = false;
        _feedbackText =
            'Active model updated to ${updated.preferredModelId.isNotEmpty ? updated.preferredModelId : modelId}.';
      });
      widget.onUpdated();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _feedbackError = true;
        _feedbackText = '$e';
      });
    }
  }

  Future<void> _openProviderKey(ProviderCatalogDto prov) async {
    final repo = widget.repo;
    if (repo == null || prov.vaultKey.isEmpty) return;
    final saved = widget.vaultSecrets
        .where((s) => s.keyName == prov.vaultKey)
        .firstOrNull;
    final changed = await CredentialDialog.show(
      context,
      repo: repo,
      target: VaultCredTarget(
        name: prov.displayName,
        keyName: prov.vaultKey,
        hint: prov.hint,
      ),
      saved: saved,
    );
    if (changed) widget.onUpdated();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    final providers = widget.catalog.providers;
    final activeProvider = widget.catalog.activeProviderSpec ??
        (providers.isNotEmpty ? providers.first : null);
    final activeModelId = widget.catalog.activeModelId;
    final activeModelSpec = activeProvider?.models
        .where((m) => m.id == activeModelId)
        .firstOrNull;

    final configured = providers.where((e) => e.hasKey).toList();
    final unconfigured = providers.where((e) => !e.hasKey).toList();
    final orderedProviders = [...configured, ...unconfigured];

    return KiteCard(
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
                    Text('AI Model', style: t.cardTitle.copyWith(fontSize: 15)),
                    const SizedBox(height: 2),
                    Text(
                      'Active reasoning model across primary runs and delegated subagents.',
                      style: t.bodySmall.copyWith(fontSize: 12),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Pressable(
                onTap: _openPicker,
                scale: 0.96,
                child: Container(
                  height: 36,
                  padding: const EdgeInsets.symmetric(horizontal: 15),
                  decoration: BoxDecoration(
                    color: p.btnPrimaryBg,
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                  ),
                  alignment: Alignment.center,
                  child: Text(
                    'Switch model',
                    style: t.chip.copyWith(
                      fontSize: 12.5,
                      color: p.btnPrimaryInk,
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Pressable(
            onTap: _openPicker,
            scale: 0.99,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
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
                        Row(
                          children: [
                            Text(
                              'Reasoning Model',
                              style: t.meta.copyWith(
                                fontSize: 11.5,
                                color: p.textMuted,
                              ),
                            ),
                            if (activeProvider != null) ...[
                              Flexible(
                                child: Text(
                                  ' · ${activeProvider.displayName}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: t.meta.copyWith(
                                    fontSize: 11.5,
                                    color: p.textMuted,
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(
                          activeModelSpec?.displayName.isNotEmpty == true
                              ? activeModelSpec!.displayName
                              : (activeModelId.isNotEmpty
                                  ? activeModelId
                                  : 'Select a model'),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.cardTitle.copyWith(fontSize: 15),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          activeModelId.isNotEmpty ? activeModelId : '—',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.mono.copyWith(
                            fontSize: 11,
                            color: p.textMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Icon(
                    Icons.chevron_right_rounded,
                    size: 18,
                    color: p.textMuted,
                  ),
                ],
              ),
            ),
          ),
          if (orderedProviders.isNotEmpty) ...[
            const SizedBox(height: 14),
            Divider(color: p.border, height: 1),
            const SizedBox(height: 12),
            Row(
              children: [
                Text(
                  'API Keys',
                  style: t.meta.copyWith(fontSize: 11, color: p.textMuted),
                ),
                const Spacer(),
                Text(
                  configured.isNotEmpty
                      ? '${configured.length} configured'
                      : 'Tap any platform to add a key',
                  style: t.meta.copyWith(fontSize: 11, color: p.textMuted),
                ),
              ],
            ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (var i = 0; i < orderedProviders.length; i++) ...[
                    if (i > 0) const SizedBox(width: 8),
                    _ProviderKeyPill(
                      provider: orderedProviders[i],
                      onTap: () => _openProviderKey(orderedProviders[i]),
                    ),
                  ],
                ],
              ),
            ),
          ],
          if (_feedbackText != null) ...[
            const SizedBox(height: 10),
            SettingsFeedbackBanner(
              message: _feedbackText!,
              isError: _feedbackError,
            ),
          ],
        ],
      ),
    );
  }
}

class _ProviderKeyPill extends StatelessWidget {
  const _ProviderKeyPill({required this.provider, required this.onTap});

  final ProviderCatalogDto provider;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final dotColor = provider.hasKey
        ? p.signalEmerald
        : provider.supportsPublicAccess
        ? p.signalAmber
        : p.textMuted;
    final statusText = provider.keySource == 'vault'
        ? 'Vault'
        : provider.keySource == 'env'
        ? 'Env'
        : provider.supportsPublicAccess
        ? 'Free tier'
        : 'Add key';

    return Pressable(
      onTap: onTap,
      scale: 0.96,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
        decoration: BoxDecoration(
          color: provider.hasKey ? p.panelInsetStrong : p.panelInset,
          borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
          border: Border.all(
            color: provider.hasKey ? p.borderStrong : p.border,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 6,
              height: 6,
              decoration: BoxDecoration(
                color: dotColor,
                shape: BoxShape.circle,
              ),
            ),
            const SizedBox(width: 7),
            Text(
              provider.displayName,
              style: t.chip.copyWith(
                fontSize: 11.5,
                color: provider.hasKey ? p.text : p.textMuted,
              ),
            ),
            const SizedBox(width: 6),
            Text(
              statusText,
              style: t.meta.copyWith(fontSize: 10.5, color: p.textMuted),
            ),
          ],
        ),
      ),
    );
  }
}

class _ModelPickerModal extends StatefulWidget {
  const _ModelPickerModal({
    required this.initialCatalog,
    required this.vaultSecrets,
    required this.repo,
    required this.onSecretsChanged,
  });

  final ModelCatalogDto initialCatalog;
  final List<VaultSecretDto> vaultSecrets;
  final SettingsRepository? repo;
  final VoidCallback onSecretsChanged;

  @override
  State<_ModelPickerModal> createState() => _ModelPickerModalState();
}

class _ModelPickerModalState extends State<_ModelPickerModal> {
  static const _providerTabOrder = <(String, String)>[
    ('meta', 'Meta'),
    ('xiaomi', 'Xiaomi'),
    ('google', 'Google'),
    ('openrouter', 'OpenRouter'),
    ('opencode', 'OpenCode'),
  ];

  late ModelCatalogDto _catalog = widget.initialCatalog;
  late String _tabSlug = _catalog.activeProvider.isNotEmpty
      ? _catalog.activeProvider
      : 'meta';
  String _search = '';
  bool _refreshing = false;

  Future<void> _refresh() async {
    final repo = widget.repo;
    if (repo == null || _refreshing) return;
    setState(() => _refreshing = true);
    try {
      final fresh = await repo.getModelCatalog(refresh: true);
      if (mounted) setState(() => _catalog = fresh);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _refreshing = false);
    }
  }

  Future<void> _connectProviderKey(ProviderCatalogDto prov) async {
    final repo = widget.repo;
    if (repo == null || prov.vaultKey.isEmpty) return;
    final saved = widget.vaultSecrets
        .where((s) => s.keyName == prov.vaultKey)
        .firstOrNull;
    final changed = await CredentialDialog.show(
      context,
      repo: repo,
      target: VaultCredTarget(
        name: prov.displayName,
        keyName: prov.vaultKey,
        hint: prov.hint,
      ),
      saved: saved,
    );
    if (changed) {
      widget.onSecretsChanged();
      await _refresh();
    }
  }

  String? _formatContextCompact(int? tokens) {
    if (tokens == null || tokens <= 0) return null;
    if (tokens >= 1000000) {
      return '${(tokens / 1000000).toStringAsFixed(1)}M';
    }
    if (tokens >= 1000) return '${(tokens / 1000).round()}K';
    return '$tokens';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    final providers = _catalog.providers;
    final tabOptions = providers.isEmpty
        ? _providerTabOrder
        : [
            for (final pr in providers) (pr.slug, pr.displayName),
          ];

    final modalProvider = providers
        .where((e) => e.slug == _tabSlug)
        .firstOrNull ??
        (providers.isNotEmpty ? providers.first : null);
    final query = _search.trim();
    final queryLower = query.toLowerCase();
    final allModels = modalProvider?.models ?? const <CatalogModelDto>[];
    final filtered = queryLower.isEmpty
        ? allModels
        : allModels
            .where(
              (m) =>
                  m.id.toLowerCase().contains(queryLower) ||
                  m.displayName.toLowerCase().contains(queryLower),
            )
            .toList(growable: false);
    final hasExact =
        query.isNotEmpty &&
        allModels.any((m) => m.id.toLowerCase() == queryLower);
    final liveCount = allModels.where((m) => m.source == 'live').length;

    return DocumentModal(
      title: 'Select AI Model',
      action: DocumentModalActionPill(
        label: _refreshing ? 'Syncing...' : 'Refresh',
        icon: Icons.refresh_rounded,
        spinIcon: _refreshing,
        disabled: _refreshing,
        onTap: _refresh,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SettingsSegmentedTabs<String>(
            options: tabOptions,
            value: modalProvider?.slug ?? _tabSlug,
            onChanged: (next) => setState(() {
              _tabSlug = next;
              _search = '';
            }),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: SettingsSearchPill(
                  value: _search,
                  onChanged: (v) => setState(() => _search = v),
                  placeholder: modalProvider != null
                      ? 'Search ${modalProvider.displayName} (${allModels.length}) or custom ID...'
                      : 'Search models...',
                ),
              ),
              if (modalProvider != null && modalProvider.vaultKey.isNotEmpty) ...[
                const SizedBox(width: 8),
                Pressable(
                  onTap: () => _connectProviderKey(modalProvider),
                  scale: 0.96,
                  child: Container(
                    height: 46,
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    decoration: BoxDecoration(
                      color: p.panelInsetStrong,
                      borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                      border: Border.all(color: p.border),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Container(
                          width: 6,
                          height: 6,
                          decoration: BoxDecoration(
                            color: modalProvider.hasKey
                                ? p.signalEmerald
                                : modalProvider.supportsPublicAccess
                                ? p.signalAmber
                                : p.signalVermilion,
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 7),
                        Text(
                          modalProvider.hasKey
                              ? 'Key set'
                              : 'Connect',
                          style: t.chip.copyWith(fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 12),
          Expanded(
            child: KiteCard(
              radius: 24,
              color: p.surfaceSolid,
              padding: const EdgeInsets.all(10),
              child: ListView(
                children: [
                  if (query.isNotEmpty && !hasExact && modalProvider != null)
                    _ModelOptionTile(
                      title: 'Use custom ID $query',
                      subtitle:
                          'Run on ${modalProvider.displayName} (${modalProvider.defaultBaseUrl})',
                      meta: null,
                      selected: false,
                      onTap: () => Navigator.of(
                        context,
                      ).pop((modalProvider.slug, query)),
                    ),
                  for (var i = 0; i < filtered.length; i++) ...[
                    if (i > 0 || (query.isNotEmpty && !hasExact))
                      Divider(color: p.border, height: 1),
                    _ModelOptionTile(
                      title: filtered[i].displayName,
                      subtitle: filtered[i].id,
                      meta: [
                        if (filtered[i].free) 'Free',
                        if (filtered[i].vision) 'Vision',
                        if (_formatContextCompact(filtered[i].contextWindow) !=
                            null)
                          _formatContextCompact(filtered[i].contextWindow)!,
                      ].join(' · '),
                      selected:
                          modalProvider?.slug == _catalog.activeProvider &&
                          filtered[i].id == _catalog.activeModelId,
                      onTap: modalProvider == null
                          ? null
                          : () => Navigator.of(
                              context,
                            ).pop((modalProvider.slug, filtered[i].id)),
                    ),
                  ],
                  if (filtered.isEmpty && query.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 28,
                      ),
                      child: Text(
                        'No models returned yet. Add an API key or tap Refresh to query ${modalProvider?.displayName ?? 'provider'} models.',
                        textAlign: TextAlign.center,
                        style: t.bodySmall,
                      ),
                    ),
                ],
              ),
            ),
          ),
          if (modalProvider != null) ...[
            const SizedBox(height: 8),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      modalProvider.defaultBaseUrl,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: t.mono.copyWith(
                        fontSize: 11,
                        color: Colors.white70,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    liveCount > 0
                        ? 'Live API · $liveCount models'
                        : '${allModels.length} defaults · connect key for live',
                    style: t.meta.copyWith(fontSize: 11, color: Colors.white70),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ModelOptionTile extends StatelessWidget {
  const _ModelOptionTile({
    required this.title,
    required this.subtitle,
    required this.meta,
    required this.selected,
    required this.onTap,
  });

  final String title;
  final String subtitle;
  final String? meta;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Pressable(
      onTap: onTap,
      behavior: HitTestBehavior.opaque,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.bodyCompact.copyWith(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      if (selected) ...[
                        const SizedBox(width: 7),
                        Container(
                          width: 6,
                          height: 6,
                          decoration: BoxDecoration(
                            color: p.signalEmerald,
                            shape: BoxShape.circle,
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: t.mono.copyWith(fontSize: 11.5, color: p.textMuted),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            if (meta != null && meta!.isNotEmpty) ...[
              Text(
                meta!,
                style: t.meta.copyWith(fontSize: 11, color: p.textMuted),
              ),
              const SizedBox(width: 6),
            ],
            Icon(
              selected ? Icons.check_rounded : Icons.chevron_right_rounded,
              size: 16,
              color: selected ? p.signalEmerald : p.textMuted,
            ),
          ],
        ),
      ),
    );
  }
}
