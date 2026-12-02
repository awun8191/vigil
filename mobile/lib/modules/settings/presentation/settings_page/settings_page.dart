import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/theme/kite_theme.dart';
import '../../../../core/theme/kite_tokens.dart';
import '../../../../core/theme/theme_cubit.dart';
import '../../../../core/utils/format.dart';
import '../../../auth/bloc/auth_bloc.dart';
import 'widgets/settings_detail_page.dart';
import 'widgets/settings_group.dart';
import 'widgets/settings_sections.dart';

/// Settings & Profile hub matching `web/src/components/settings/SettingsPage.tsx`
/// (`MobileShell`):
/// - Root view: sticky `X` close pill, large 56px avatar + Newsreader serif
///   display name, 3 grouped glass cards, and live Dark Appearance toggle.
/// - Sub-pages: sticky `Back` + centered title + `Close` pills with live API
///   configuration sections.
class SettingsPage extends StatelessWidget {
  const SettingsPage({super.key, this.initialSection});

  final String? initialSection;

  void _closeSettings(BuildContext context) {
    final router = GoRouter.maybeOf(context);
    if (router != null) {
      if (router.canPop()) {
        router.pop();
      } else {
        router.go('/');
      }
    } else {
      Navigator.of(context).maybePop();
    }
  }

  void _open(BuildContext context, String title, Widget body) {
    Navigator.of(context, rootNavigator: true).push(
      MaterialPageRoute<void>(
        builder: (_) => SettingsDetailPage(
          title: title,
          onClose: () => _closeSettings(context),
          child: body,
        ),
      ),
    );
  }

  (String, Widget)? _resolveSection(String? section) {
    return switch (section) {
      'appearance' => (
        'System Preferences',
        const SystemPreferencesSection(),
      ),
      'usage' => ('Usage & Runtime', const UsageRuntimeSection()),
      'agents' => ('Agents', const AgentsSection()),
      'memory' => ('Memory & Identity', const MemoryIdentitySection()),
      'connectors' => ('Connectors & MCP', const ConnectorsMcpSection()),
      'skills' => ('Skills', const SkillsSection()),
      'security' => (
        'Approvals & Sandbox',
        const SecuritySandboxSection(),
      ),
      _ => null,
    };
  }

  @override
  Widget build(BuildContext context) {
    final deep = _resolveSection(initialSection);
    if (deep != null) {
      return SettingsMobileShell(
        title: deep.$1,
        onBack: () => GoRouter.maybeOf(context)?.go('/settings'),
        onClose: () => _closeSettings(context),
        child: deep.$2,
      );
    }

    final t = context.kiteType;
    final p = context.kite;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final topInset = MediaQuery.paddingOf(context).top + 68;

    return SettingsMobileShell(
      onClose: () => _closeSettings(context),
      child: ListView(
        padding: EdgeInsets.fromLTRB(16, topInset, 16, 36),
        children: [
          const _ProfileHeader(),
          const SizedBox(height: 22),
          SettingsGroup(
            children: [
              SettingsRow(
                icon: Icons.tune_rounded,
                label: 'System Preferences',
                onTap: () => _open(
                  context,
                  'System Preferences',
                  const SystemPreferencesSection(),
                ),
              ),
              SettingsRow(
                icon: Icons.insights_outlined,
                label: 'Usage & Runtime',
                onTap: () => _open(
                  context,
                  'Usage & Runtime',
                  const UsageRuntimeSection(),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          SettingsGroup(
            children: [
              SettingsRow(
                icon: Icons.smart_toy_outlined,
                label: 'Agents',
                onTap: () => _open(
                  context,
                  'Agents',
                  const AgentsSection(),
                ),
              ),
              SettingsRow(
                icon: Icons.psychology_outlined,
                label: 'Memory & Identity',
                onTap: () => _open(
                  context,
                  'Memory & Identity',
                  const MemoryIdentitySection(),
                ),
              ),
              SettingsRow(
                icon: Icons.hub_outlined,
                label: 'Connectors & MCP',
                onTap: () => _open(
                  context,
                  'Connectors & MCP',
                  const ConnectorsMcpSection(),
                ),
              ),
              SettingsRow(
                icon: Icons.auto_awesome_outlined,
                label: 'Skills',
                onTap: () => _open(
                  context,
                  'Skills',
                  const SkillsSection(),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          SettingsGroup(
            children: [
              SettingsRow(
                icon: Icons.shield_outlined,
                label: 'Approvals & Sandbox',
                onTap: () => _open(
                  context,
                  'Approvals & Sandbox',
                  const SecuritySandboxSection(),
                ),
              ),
              SettingsToggleRow(
                icon: Icons.dark_mode_outlined,
                label: 'Dark Appearance',
                value: isDark,
                onChanged: (value) => context.read<ThemeCubit>().setMode(
                  value ? ThemeMode.dark : ThemeMode.light,
                ),
              ),
            ],
          ),
          const SizedBox(height: 24),
          Text(
            'Vigil · Self-hosted',
            textAlign: TextAlign.center,
            style: t.bodySmall.copyWith(color: p.textMuted),
          ),
        ],
      ),
    );
  }
}

class _ProfileHeader extends StatelessWidget {
  const _ProfileHeader();

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;

    return BlocBuilder<AuthBloc, AuthState>(
      builder: (context, authState) {
        final name = authState is AuthPaired && authState.displayName.isNotEmpty
            ? authState.displayName
            : 'Paired user';
        final initials = initialsFor(name);

        return Row(
          children: [
            Container(
              width: 56,
              height: 56,
              alignment: Alignment.center,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                color: KiteTokens.avatarBg,
              ),
              child: initials.isEmpty
                  ? const Icon(
                      Icons.person_outline,
                      color: KiteTokens.avatarFg,
                      size: 24,
                    )
                  : Text(
                      initials,
                      style: t.cardTitle.copyWith(
                        fontSize: 16,
                        color: KiteTokens.avatarFg,
                      ),
                    ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: t.nameSerif,
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'This device · Self-hosted',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: t.bodySmall.copyWith(color: p.textMuted),
                  ),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}
