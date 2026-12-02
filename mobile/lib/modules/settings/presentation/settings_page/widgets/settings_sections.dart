import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../../core/di/injection.dart';
import '../../../../../core/router/chat_intent.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../core/theme/theme_cubit.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_controls.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../../auth/bloc/auth_bloc.dart';
import '../../../../auth/data/models/auth_models.dart';
import '../../../../chat/data/models/chat_models.dart';
import '../../../../chat/repository/chat_repository.dart';
import '../../../data/models/settings_models.dart';
import '../../../data/settings_repository.dart';
import 'ai_model_picker_card.dart';
import 'settings_primitives.dart';

export 'agents_section.dart';
export 'connectors_mcp_section.dart';
export 'memory_identity_section.dart';

SettingsRepository? _repo() =>
    sl.isRegistered<SettingsRepository>() ? sl<SettingsRepository>() : null;

/// System Preferences section matching web `AppearanceSection` + `ProfileSection`
/// + `NotificationsSection` + `AccountSection` + `VoiceSection`.
class SystemPreferencesSection extends StatefulWidget {
  const SystemPreferencesSection({super.key});

  @override
  State<SystemPreferencesSection> createState() =>
      _SystemPreferencesSectionState();
}

class _SystemPreferencesSectionState extends State<SystemPreferencesSection> {
  final _nameCtrl = TextEditingController();
  bool _loading = true;
  bool _savingName = false;
  String? _nameFeedback;
  bool _nameError = false;
  UserSettingsDto _settings = const UserSettingsDto();
  HealthStatusDto _health = const HealthStatusDto();
  PersonalizationDto _personalization = const PersonalizationDto();
  AuthMeDto? _authMe;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final repo = _repo();
    if (repo == null) {
      setState(() => _loading = false);
      return;
    }
    try {
      final results = await Future.wait([
        repo.getUserSettings().catchError((Object _) => const UserSettingsDto()),
        repo.getHealth().catchError((Object _) => const HealthStatusDto()),
        repo.getPersonalization().catchError(
          (Object _) => const PersonalizationDto(),
        ),
        repo.getAuthMe().then<AuthMeDto?>((v) => v).catchError((Object _) => null),
      ]);
      if (!mounted) return;
      final pers = results[2] as PersonalizationDto;
      final me = results[3] as AuthMeDto?;
      _nameCtrl.text = pers.displayName.isNotEmpty
          ? pers.displayName
          : (me?.userDisplayName ?? '');
      setState(() {
        _settings = results[0] as UserSettingsDto;
        _health = results[1] as HealthStatusDto;
        _personalization = pers;
        _authMe = me;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _savePreferredName() async {
    final repo = _repo();
    final name = _nameCtrl.text.trim();
    if (repo == null || name.isEmpty || _savingName) return;
    setState(() {
      _savingName = true;
      _nameFeedback = null;
    });
    try {
      final updated = await repo.updatePersonalization({'display_name': name});
      if (!mounted) return;
      setState(() {
        _personalization = updated;
        _savingName = false;
        _nameError = false;
        _nameFeedback =
            'Saved as ${updated.displayName}. USER.md updated for the next turn.';
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _savingName = false;
          _nameError = true;
          _nameFeedback = '$e';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;
    final coordinator = sl.isRegistered<AppChromeCoordinator>()
        ? sl<AppChromeCoordinator>()
        : null;

    final backendOk = _health.status == 'ok';
    final dbOk = _health.database == 'ok';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // 1. Appearance (Polarity + Show reasoning details)
        BlocBuilder<ThemeCubit, ThemeMode>(
          builder: (context, mode) {
            final options = <(ThemeMode, String, IconData)>[
              (ThemeMode.system, 'System', Icons.brightness_auto_outlined),
              (ThemeMode.light, 'Light', Icons.light_mode_outlined),
              (ThemeMode.dark, 'Dark', Icons.dark_mode_outlined),
            ];
            return KiteCard(
              radius: 26,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(10, 8, 10, 6),
                    child: Text('APPEARANCE', style: t.eyebrow),
                  ),
                  for (var i = 0; i < options.length; i++) ...[
                    if (i > 0)
                      Padding(
                        padding: const EdgeInsets.only(left: 44),
                        child: Container(height: 1, color: p.border),
                      ),
                    Pressable(
                      onTap: () =>
                          context.read<ThemeCubit>().setMode(options[i].$1),
                      behavior: HitTestBehavior.opaque,
                      semanticsLabel: options[i].$2,
                      child: SizedBox(
                        height: 48,
                        child: Row(
                          children: [
                            const SizedBox(width: 10),
                            Icon(options[i].$3, size: 18, color: p.textSecondary),
                            const SizedBox(width: 14),
                            Expanded(
                              child: Text(
                                options[i].$2,
                                style: t.bodyCompact.copyWith(
                                  fontSize: 14.5,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                            if (mode == options[i].$1)
                              Icon(Icons.check_rounded, size: 18, color: p.text),
                            const SizedBox(width: 10),
                          ],
                        ),
                      ),
                    ),
                  ],
                  if (coordinator != null) ...[
                    Divider(color: p.border, height: 1),
                    AnimatedBuilder(
                      animation: coordinator,
                      builder: (context, _) => Padding(
                        padding: const EdgeInsets.fromLTRB(10, 12, 10, 8),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Show reasoning details',
                                    style: t.bodyCompact.copyWith(
                                      fontSize: 14,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    'Expand Vigil thinking, tool steps, and terminal previews during live runs and past messages.',
                                    style: t.bodySmall.copyWith(fontSize: 12),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 12),
                            SettingsToggleSwitch(
                              checked: coordinator.showReasoningDetails,
                              onToggle: () => coordinator.setShowReasoningDetails(
                                !coordinator.showReasoningDetails,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            );
          },
        ),
        const SizedBox(height: 14),

        // 2. Profile & Identity (Preferred Name synced to USER.md)
        BlocBuilder<AuthBloc, AuthState>(
          builder: (context, authState) {
            final activeName = _personalization.displayName.isNotEmpty
                ? _personalization.displayName
                : (authState is AuthPaired && authState.displayName.isNotEmpty
                    ? authState.displayName
                    : 'Paired user');
            final userId = _authMe?.userId.isNotEmpty == true
                ? _authMe!.userId
                : (authState is AuthPaired && authState.userId.isNotEmpty
                    ? authState.userId
                    : 'unknown');

            return KiteCard(
              radius: 26,
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('PROFILE', style: t.eyebrow),
                  const SizedBox(height: 6),
                  Text(
                    'Tell Vigil what to call you. Changes write straight into USER.md so the next turn addresses you properly.',
                    style: t.bodySmall.copyWith(fontSize: 12.5),
                  ),
                  const SizedBox(height: 14),
                  Text('Preferred Name', style: t.meta),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _nameCtrl,
                          style: t.bodyCompact.copyWith(fontSize: 13.5),
                          onSubmitted: (_) => _savePreferredName(),
                          decoration: InputDecoration(
                            isDense: true,
                            hintText: 'Your name or preferred handle...',
                            hintStyle: t.bodyMuted,
                            filled: true,
                            fillColor: p.panelInsetStrong,
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 11,
                            ),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(12),
                              borderSide: BorderSide(color: p.border),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Pressable(
                        onTap: _savingName ? null : _savePreferredName,
                        scale: 0.96,
                        child: Container(
                          height: 40,
                          padding: const EdgeInsets.symmetric(horizontal: 16),
                          decoration: BoxDecoration(
                            color: p.btnPrimaryBg,
                            borderRadius: BorderRadius.circular(
                              KiteTokens.radiusFull,
                            ),
                          ),
                          alignment: Alignment.center,
                          child: Text(
                            _savingName ? 'Saving...' : 'Save',
                            style: t.chip.copyWith(
                              fontSize: 12.5,
                              color: p.btnPrimaryInk,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (_nameFeedback != null) ...[
                    const SizedBox(height: 8),
                    SettingsFeedbackBanner(
                      message: _nameFeedback!,
                      isError: _nameError,
                    ),
                  ],
                  const SizedBox(height: 10),
                  Divider(color: p.border, height: 1),
                  SettingsKvRow('Active Name', activeName),
                  Divider(color: p.border, height: 1),
                  SettingsKvRow('User ID', userId, mono: true),
                ],
              ),
            );
          },
        ),
        const SizedBox(height: 14),

        // 3. Notifications & Polling (matches NotificationsSection)
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('NOTIFICATIONS & POLLING', style: t.eyebrow),
              const SizedBox(height: 10),
              SettingsKvRow(
                'Check interval',
                _loading
                    ? 'Checking...'
                    : '${_settings.pollingIntervalSeconds} seconds',
              ),
              Divider(color: p.border, height: 1),
              const SizedBox(height: 10),
              SettingsStatusLine(
                label: 'Backend',
                tone: _loading
                    ? SettingsTone.idle
                    : (backendOk ? SettingsTone.ok : SettingsTone.bad),
                detail: _loading
                    ? 'checking'
                    : (backendOk ? 'reachable' : 'offline'),
              ),
              const SizedBox(height: 8),
              SettingsStatusLine(
                label: 'Database',
                tone: _loading
                    ? SettingsTone.idle
                    : (dbOk ? SettingsTone.ok : SettingsTone.warn),
                detail: _loading ? 'checking' : (dbOk ? 'ok' : _health.database),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // 4. Account & Voice
        BlocBuilder<AuthBloc, AuthState>(
          builder: (context, authState) {
            final userId = _authMe?.userId.isNotEmpty == true
                ? _authMe!.userId
                : (authState is AuthPaired && authState.userId.isNotEmpty
                    ? authState.userId
                    : 'unknown');
            return KiteCard(
              radius: 26,
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('ACCOUNT & DEVICE', style: t.eyebrow),
                  const SizedBox(height: 8),
                  const SettingsKvRow('Mode', 'Self-hosted'),
                  Divider(color: p.border, height: 1),
                  SettingsKvRow('User ID', userId, mono: true),
                  Divider(color: p.border, height: 1),
                  const SettingsKvRow('Devices', 'This device'),
                  const SizedBox(height: 14),
                  KiteSecondaryPill(
                    label: 'Sign out & unpair',
                    expand: true,
                    onPressed: () {
                      context.read<AuthBloc>().add(
                        const AuthSignOutRequested(),
                      );
                    },
                  ),
                ],
              ),
            );
          },
        ),
      ],
    );
  }
}

/// Usage & Runtime section: `AiModelPickerCard`, spend & sandbox caps, context window, and audit log.
class UsageRuntimeSection extends StatefulWidget {
  const UsageRuntimeSection({super.key});

  @override
  State<UsageRuntimeSection> createState() => _UsageRuntimeSectionState();
}

class _UsageRuntimeSectionState extends State<UsageRuntimeSection> {
  UserSettingsDto _settings = const UserSettingsDto();
  SystemLimitsDto _limits = const SystemLimitsDto();
  ModelCatalogDto _catalog = const ModelCatalogDto();
  List<VaultSecretDto> _vaultSecrets = const [];
  ContextUsageDto? _context;
  List<AuditLogDto> _audit = const [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final repo = _repo();
    if (repo == null) {
      setState(() => _loading = false);
      return;
    }
    try {
      final results = await Future.wait([
        repo.getUserSettings().catchError((Object _) => const UserSettingsDto()),
        repo.getLimits().catchError((Object _) => const SystemLimitsDto()),
        repo.getModelCatalog().catchError((Object _) => const ModelCatalogDto()),
        repo.listVaultSecrets().catchError((Object _) => const <VaultSecretDto>[]),
        repo.getAuditLogs(limit: 15).catchError((Object _) => const <AuditLogDto>[]),
      ]);
      ContextUsageDto? ctx;
      if (sl.isRegistered<ChatRepository>()) {
        final chatRepo = sl<ChatRepository>();
        try {
          final s = await chatRepo.getPrimarySession();
          ctx = await chatRepo.getContextUsage(s.sessionId);
        } catch (_) {}
      }
      if (!mounted) return;
      setState(() {
        _settings = results[0] as UserSettingsDto;
        _limits = results[1] as SystemLimitsDto;
        _catalog = results[2] as ModelCatalogDto;
        _vaultSecrets = results[3] as List<VaultSecretDto>;
        _audit = results[4] as List<AuditLogDto>;
        _context = ctx;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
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

    final pct = ((_context?.fillRatio ?? 0) * 100).round().clamp(0, 100);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SettingsBlurb(
          'Select the active AI platform and model, and review spend caps and sandbox resource ceilings.',
        ),
        AiModelPickerCard(
          catalog: _catalog,
          vaultSecrets: _vaultSecrets,
          repo: _repo(),
          onUpdated: _load,
        ),
        const SizedBox(height: 14),
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('SPEND & RUNTIME CAPS', style: t.eyebrow),
              const SizedBox(height: 8),
              SettingsKvRow(
                'Monthly spend cap',
                '\$${_settings.spendingCapUsdMonthly.toStringAsFixed(2)}',
              ),
              Divider(color: p.border, height: 1),
              SettingsKvRow(
                'Cost cap per run',
                '\$${_limits.maxCostUsdPerRun.toStringAsFixed(2)}',
              ),
              Divider(color: p.border, height: 1),
              SettingsKvRow('Run timeout', '${_limits.runTimeoutSeconds} seconds'),
              Divider(color: p.border, height: 1),
              SettingsKvRow('Sandbox memory', _limits.dockerMemoryLimit),
            ],
          ),
        ),
        if (_context != null && _context!.contextLimitTokens > 0) ...[
          const SizedBox(height: 14),
          KiteCard(
            radius: 26,
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text('SESSION CONTEXT', style: t.eyebrow),
                    const Spacer(),
                    Text('$pct%', style: t.mono.copyWith(fontSize: 11.5)),
                  ],
                ),
                const SizedBox(height: 10),
                ClipRRect(
                  borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                  child: LinearProgressIndicator(
                    value: (_context!.fillRatio).clamp(0.0, 1.0),
                    minHeight: 5,
                    backgroundColor: p.panelInsetStrong,
                    valueColor: AlwaysStoppedAnimation(
                      pct > 80 ? p.signalVermilion : p.text,
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  '${_context!.estimatedTokens} / ${_context!.contextLimitTokens} tokens',
                  style: t.bodySmall,
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 14),
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('AUDIT LOG', style: t.eyebrow),
              const SizedBox(height: 10),
              if (_audit.isEmpty)
                Text('No audit entries recorded yet.', style: t.bodySmall)
              else
                for (var i = 0; i < _audit.length; i++) ...[
                  if (i > 0) Divider(color: p.border, height: 1),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          _audit[i].action,
                          style: t.bodyCompact.copyWith(
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                        Text(
                          '${_audit[i].actor} · ${_audit[i].subject}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.bodySmall,
                        ),
                      ],
                    ),
                  ),
                ],
            ],
          ),
        ),
      ],
    );
  }
}

/// Skills section matching web `SkillsSection` (`sections.tsx:3542-3681`):
/// Install from Git, SearchPill, SegmentedTabs (`All | Enabled | Disabled`), toggles.
class SkillsSection extends StatefulWidget {
  const SkillsSection({super.key});

  @override
  State<SkillsSection> createState() => _SkillsSectionState();
}

enum _SkillFilter { all, enabled, disabled }

class _SkillsSectionState extends State<SkillsSection> {
  List<SkillDto> _skills = const [];
  bool _loading = true;
  bool _installing = false;
  String _search = '';
  _SkillFilter _filter = _SkillFilter.all;
  final _repoCtrl = TextEditingController();
  final _commitCtrl = TextEditingController();
  String? _installError;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _repoCtrl.dispose();
    _commitCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final repo = _repo();
    if (repo == null) {
      setState(() => _loading = false);
      return;
    }
    try {
      final s = await repo.getSkills();
      if (mounted) {
        setState(() {
          _skills = s;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggle(SkillDto skill) async {
    final repo = _repo();
    if (repo == null) return;
    try {
      final updated = await repo.setSkillEnabled(skill.id, !skill.enabled);
      if (!mounted) return;
      setState(() {
        _skills = [
          for (final s in _skills) s.id == updated.id ? updated : s,
        ];
      });
    } catch (_) {}
  }

  Future<void> _install() async {
    final repo = _repo();
    final url = _repoCtrl.text.trim();
    final commit = _commitCtrl.text.trim();
    if (repo == null || url.isEmpty || commit.isEmpty || _installing) return;
    setState(() {
      _installing = true;
      _installError = null;
    });
    try {
      await repo.installSkill(repoUrl: url, commit: commit);
      _repoCtrl.clear();
      _commitCtrl.clear();
      await _load();
    } catch (e) {
      if (mounted) setState(() => _installError = '$e');
    } finally {
      if (mounted) setState(() => _installing = false);
    }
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

    final enabledCount = _skills.where((s) => s.enabled).length;
    final q = _search.trim().toLowerCase();
    final filtered = _skills
        .where((s) {
          if (_filter == _SkillFilter.enabled && !s.enabled) return false;
          if (_filter == _SkillFilter.disabled && s.enabled) return false;
          if (q.isEmpty) return true;
          return s.name.toLowerCase().contains(q) ||
              s.description.toLowerCase().contains(q) ||
              s.source.toLowerCase().contains(q);
        })
        .toList(growable: false);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsBlurb(
          'Toggle which capabilities Vigil announces on new runs. Changes take effect on the next prompt. ($enabledCount of ${_skills.length} enabled)',
        ),

        // Install from Git
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('INSTALL FROM GIT', style: t.eyebrow),
              const SizedBox(height: 12),
              TextField(
                controller: _repoCtrl,
                style: t.bodyCompact.copyWith(fontSize: 13),
                decoration: InputDecoration(
                  isDense: true,
                  hintText: 'https://github.com/org/skill.git',
                  hintStyle: t.bodyMuted,
                  filled: true,
                  fillColor: p.panelInsetStrong,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: BorderSide(color: p.border),
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _commitCtrl,
                      style: t.mono.copyWith(fontSize: 12.5),
                      decoration: InputDecoration(
                        isDense: true,
                        hintText: 'Commit SHA',
                        hintStyle: t.bodyMuted,
                        filled: true,
                        fillColor: p.panelInsetStrong,
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 10,
                        ),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide: BorderSide(color: p.border),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Pressable(
                    onTap: _installing ? null : _install,
                    scale: 0.96,
                    child: Container(
                      height: 38,
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      decoration: BoxDecoration(
                        color: p.btnPrimaryBg,
                        borderRadius: BorderRadius.circular(
                          KiteTokens.radiusFull,
                        ),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        _installing ? 'Installing...' : 'Install',
                        style: t.chip.copyWith(
                          fontSize: 12.5,
                          color: p.btnPrimaryInk,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              if (_installError != null) ...[
                const SizedBox(height: 8),
                SettingsFeedbackBanner(message: _installError!, isError: true),
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),
        SettingsSearchPill(
          value: _search,
          onChanged: (v) => setState(() => _search = v),
          placeholder: 'Search skills',
        ),
        const SizedBox(height: 10),
        SettingsSegmentedTabs<_SkillFilter>(
          value: _filter,
          onChanged: (v) => setState(() => _filter = v),
          options: const [
            (_SkillFilter.all, 'All'),
            (_SkillFilter.enabled, 'Enabled'),
            (_SkillFilter.disabled, 'Disabled'),
          ],
        ),
        const SizedBox(height: 14),
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('INSTALLED SKILLS (${filtered.length})', style: t.eyebrow),
              const SizedBox(height: 10),
              if (filtered.isEmpty)
                Text(
                  _skills.isEmpty
                      ? 'No skills registered yet.'
                      : 'No skills match this filter.',
                  style: t.bodySmall,
                )
              else
                for (var i = 0; i < filtered.length; i++) ...[
                  if (i > 0) Divider(color: p.border, height: 1),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 11),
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
                                      filtered[i].name,
                                      style: t.bodyCompact.copyWith(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: p.panelInsetStrong,
                                      borderRadius: BorderRadius.circular(
                                        KiteTokens.radiusFull,
                                      ),
                                    ),
                                    child: Text(
                                      filtered[i].source,
                                      style: t.mono.copyWith(
                                        fontSize: 10,
                                        color: p.textMuted,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              if (filtered[i].description.isNotEmpty) ...[
                                const SizedBox(height: 3),
                                Text(
                                  filtered[i].description,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: t.bodySmall.copyWith(fontSize: 12),
                                ),
                              ],
                            ],
                          ),
                        ),
                        const SizedBox(width: 10),
                        SettingsToggleSwitch(
                          checked: filtered[i].enabled,
                          onToggle: () => _toggle(filtered[i]),
                        ),
                      ],
                    ),
                  ),
                ],
            ],
          ),
        ),
      ],
    );
  }
}

/// Approvals & Sandbox section matching web `SecuritySection` (`sections.tsx:471-576`):
/// Sandbox internet access toggle + status badge, Device card with last_seen + Unpair,
/// Paired metadata + `approval_defaults` rows.
class SecuritySandboxSection extends StatefulWidget {
  const SecuritySandboxSection({super.key});

  @override
  State<SecuritySandboxSection> createState() => _SecuritySandboxSectionState();
}

class _SecuritySandboxSectionState extends State<SecuritySandboxSection> {
  UserSettingsDto _settings = const UserSettingsDto();
  AuthMeDto? _authMe;
  bool _loading = true;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final repo = _repo();
    if (repo == null) {
      setState(() => _loading = false);
      return;
    }
    try {
      final results = await Future.wait([
        repo.getUserSettings().catchError((Object _) => const UserSettingsDto()),
        repo.getAuthMe().then<AuthMeDto?>((v) => v).catchError((Object _) => null),
      ]);
      if (mounted) {
        setState(() {
          _settings = results[0] as UserSettingsDto;
          _authMe = results[1] as AuthMeDto?;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleSandbox() async {
    final repo = _repo();
    if (repo == null || _saving) return;
    setState(() => _saving = true);
    try {
      final next = await repo.updateUserSettings({
        'sandbox_internet_enabled': !_settings.sandboxInternetEnabled,
      });
      if (mounted) {
        setState(() {
          _settings = next;
          _saving = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _saving = false);
    }
  }

  String _fmtDate(DateTime? dt) {
    if (dt == null) return 'unknown';
    final local = dt.toLocal();
    return '${local.year}-${local.month.toString().padLeft(2, '0')}-${local.day.toString().padLeft(2, '0')}';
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

    final approvals = _settings.approvalDefaults.entries.toList();
    final online = _settings.sandboxInternetEnabled;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SettingsBlurb(
          'Control sandbox network isolation and device pairing. Each container runs non-root with a read-only filesystem.',
        ),

        // Sandbox internet access
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          'Sandbox internet access',
                          style: t.bodyCompact.copyWith(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: p.panelInsetStrong,
                            borderRadius: BorderRadius.circular(
                              KiteTokens.radiusFull,
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Container(
                                width: 6,
                                height: 6,
                                decoration: BoxDecoration(
                                  color: online
                                      ? p.signalEmerald
                                      : p.signalAmber,
                                  shape: BoxShape.circle,
                                ),
                              ),
                              const SizedBox(width: 5),
                              Text(
                                online ? 'Bridge online' : 'Isolated',
                                style: t.meta.copyWith(
                                  fontSize: 10.5,
                                  color: p.textMuted,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      online
                          ? 'Containers attach to the egress network bridge.'
                          : 'Containers run with network disabled.',
                      style: t.bodySmall.copyWith(fontSize: 12),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              SettingsToggleSwitch(
                checked: online,
                disabled: _saving,
                onToggle: _toggleSandbox,
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // Device Card + Unpair CTA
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
                          _authMe?.deviceName.isNotEmpty == true
                              ? _authMe!.deviceName
                              : 'This Device',
                          style: t.bodyCompact.copyWith(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          _authMe?.lastSeenAt != null
                              ? 'Last seen ${_fmtDate(_authMe!.lastSeenAt)}'
                              : 'Paired session active',
                          style: t.bodySmall.copyWith(fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                  KiteSecondaryPill(
                    label: 'Unpair device',
                    onPressed: () {
                      context.read<AuthBloc>().add(
                        const AuthSignOutRequested(),
                      );
                    },
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Divider(color: p.border, height: 1),
              SettingsKvRow('Paired', _fmtDate(_authMe?.createdAt)),
              Divider(color: p.border, height: 1),
              SettingsKvRow(
                'Device ID',
                _authMe?.deviceId ?? 'unknown',
                mono: true,
              ),
              for (final entry in approvals) ...[
                Divider(color: p.border, height: 1),
                SettingsKvRow('${entry.key} actions', entry.value),
              ],
            ],
          ),
        ),
      ],
    );
  }
}
