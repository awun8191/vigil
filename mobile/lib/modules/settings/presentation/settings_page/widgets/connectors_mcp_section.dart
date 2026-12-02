import 'package:flutter/material.dart';

import '../../../../../core/di/injection.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../data/models/settings_models.dart';
import '../../../data/settings_repository.dart';
import 'settings_primitives.dart';

/// Matches `ConnectorsSection` (`web/src/components/settings/sections.tsx:937-1583`):
/// - `SearchPill` + `SegmentedTabs` (`All | MCP | OAuth | Services`)
/// - OAuth Connectors (`Connect Gmail`, linked accounts `Refresh` & `Disconnect`)
/// - 1-Click MCP Preset Gallery (`Playwright CUA`, `Firecrawl`, `GitHub`, `Filesystem`, `Linear`)
/// - Expandable `Custom MCP Server Studio` (`stdio` / `sse`)
/// - `Connected MCP Servers` with expandable discovered tools & `Auto (Local)` / `Approve (External)` toggle
/// - `Service Connectors` (PostgreSQL Required + Groq + Linode backed by [CredentialDialog])
/// - `Default Browser & CUA Driver` selector + enabled drivers checkboxes.
class ConnectorsMcpSection extends StatefulWidget {
  const ConnectorsMcpSection({super.key});

  @override
  State<ConnectorsMcpSection> createState() => _ConnectorsMcpSectionState();
}

enum _ConnectorFilter { all, mcp, oauth, vault }

class _McpPreset {
  const _McpPreset({
    required this.id,
    required this.name,
    required this.description,
    required this.transport,
    required this.command,
    required this.icon,
    this.requiredKey,
  });

  final String id;
  final String name;
  final String description;
  final String transport;
  final String command;
  final IconData icon;
  final String? requiredKey;
}

class _VaultConnectorSpec {
  const _VaultConnectorSpec({
    required this.id,
    required this.name,
    required this.keyName,
    required this.description,
    required this.hint,
    required this.icon,
  });

  final String id;
  final String name;
  final String keyName;
  final String description;
  final String hint;
  final IconData icon;
}

class _ConnectorsMcpSectionState extends State<ConnectorsMcpSection> {
  static const _presets = [
    _McpPreset(
      id: 'playwright',
      name: 'Playwright CUA',
      description:
          'Interactive Chromium browser automation and DOM/coordinate CUA driver over MCP.',
      transport: 'stdio',
      command: 'npx -y @playwright/mcp@latest --headless',
      icon: Icons.terminal_rounded,
    ),
    _McpPreset(
      id: 'firecrawl',
      name: 'Firecrawl',
      description:
          'Cloud browser web scraper, dynamic JS rendering, and screenshots.',
      transport: 'stdio',
      command: 'npx -y @firecrawl/mcp-server',
      requiredKey: 'FIRECRAWL_API_KEY',
      icon: Icons.public_rounded,
    ),
    _McpPreset(
      id: 'github',
      name: 'GitHub',
      description:
          'Repository inspection, issue backlog, pull requests, and commit logs.',
      transport: 'stdio',
      command: 'npx -y @modelcontextprotocol/server-github',
      requiredKey: 'GITHUB_PERSONAL_ACCESS_TOKEN',
      icon: Icons.account_tree_outlined,
    ),
    _McpPreset(
      id: 'filesystem',
      name: 'Filesystem',
      description:
          'Secure workspace filesystem read and write access for local runs.',
      transport: 'stdio',
      command: 'npx -y @modelcontextprotocol/server-filesystem /workspace',
      icon: Icons.folder_open_rounded,
    ),
    _McpPreset(
      id: 'linear',
      name: 'Linear',
      description:
          'Issue tracker, project roadmap, cycles, and team backlog management.',
      transport: 'stdio',
      command: 'npx -y @linear/mcp-server',
      requiredKey: 'LINEAR_API_KEY',
      icon: Icons.view_kanban_outlined,
    ),
  ];

  static const _vaultConnectors = [
    _VaultConnectorSpec(
      id: 'groq',
      name: 'Groq',
      keyName: 'GROQ_API_KEY',
      description: 'Fast inference powering voice transcription.',
      hint: 'Create a key at console.groq.com/keys',
      icon: Icons.graphic_eq_rounded,
    ),
    _VaultConnectorSpec(
      id: 'linode',
      name: 'Linode',
      keyName: 'LINODE_API_TOKEN',
      description: 'Cloud compute and infrastructure access for deployments.',
      hint: 'Personal access token from cloud.linode.com/profile/tokens',
      icon: Icons.storage_rounded,
    ),
  ];

  SettingsRepository? get _repo =>
      sl.isRegistered<SettingsRepository>() ? sl<SettingsRepository>() : null;

  bool _loading = true;
  String _search = '';
  _ConnectorFilter _filter = _ConnectorFilter.all;
  List<ConnectorAccountDto> _accounts = const [];
  List<McpServerDto> _mcpServers = const [];
  List<VaultSecretDto> _vaultSecrets = const [];
  UserSettingsDto _settings = const UserSettingsDto();
  String? _feedback;
  bool _studioOpen = false;
  String _customTransport = 'stdio';
  final _customNameCtrl = TextEditingController();
  final _customTargetCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _customNameCtrl.dispose();
    _customTargetCtrl.dispose();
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
        repo.getConnectors().catchError((Object _) => const <ConnectorAccountDto>[]),
        repo.getMcpServers().catchError((Object _) => const <McpServerDto>[]),
        repo.listVaultSecrets().catchError((Object _) => const <VaultSecretDto>[]),
        repo.getUserSettings().catchError((Object _) => const UserSettingsDto()),
      ]);
      if (!mounted) return;
      setState(() {
        _accounts = results[0] as List<ConnectorAccountDto>;
        _mcpServers = results[1] as List<McpServerDto>;
        _vaultSecrets = results[2] as List<VaultSecretDto>;
        _settings = results[3] as UserSettingsDto;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _connectGmail() async {
    final repo = _repo;
    if (repo == null) return;
    try {
      final url = await repo.authorizeGoogleConnector(connectorId: 'gmail');
      if (!mounted) return;
      setState(() {
        _feedback = url.isEmpty || url == '#mock-google-oauth'
            ? 'Simulation mode: Google OAuth redirect skipped.'
            : 'Open OAuth authorization URL in browser: $url';
      });
    } catch (e) {
      if (mounted) setState(() => _feedback = '$e');
    }
  }

  Future<void> _openCred(VaultCredTarget target) async {
    final repo = _repo;
    if (repo == null) return;
    final saved = _vaultSecrets
        .where((s) => s.keyName == target.keyName)
        .firstOrNull;
    final changed = await CredentialDialog.show(
      context,
      repo: repo,
      target: target,
      saved: saved,
    );
    if (changed) await _load();
  }

  Future<void> _registerCustomMcp() async {
    final repo = _repo;
    final name = _customNameCtrl.text.trim();
    final target = _customTargetCtrl.text.trim();
    if (repo == null || name.isEmpty || target.isEmpty) return;
    try {
      await repo.registerMcpServer(
        name: name,
        transport: _customTransport,
        command: _customTransport == 'stdio' ? target : null,
        url: _customTransport == 'sse' ? target : null,
      );
      _customNameCtrl.clear();
      _customTargetCtrl.clear();
      if (mounted) {
        setState(() {
          _studioOpen = false;
          _feedback = 'Registered MCP server "$name". Discovery started.';
        });
      }
      await _load();
    } catch (e) {
      if (mounted) setState(() => _feedback = '$e');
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

    final q = _search.trim().toLowerCase();
    final showOauth =
        _filter == _ConnectorFilter.all || _filter == _ConnectorFilter.oauth;
    final showMcp =
        _filter == _ConnectorFilter.all || _filter == _ConnectorFilter.mcp;
    final showVault =
        _filter == _ConnectorFilter.all || _filter == _ConnectorFilter.vault;

    final filteredPresets = _presets
        .where(
          (pr) =>
              q.isEmpty ||
              pr.name.toLowerCase().contains(q) ||
              pr.description.toLowerCase().contains(q) ||
              pr.id.toLowerCase().contains(q),
        )
        .toList(growable: false);

    final filteredVault = _vaultConnectors
        .where(
          (c) =>
              q.isEmpty ||
              c.name.toLowerCase().contains(q) ||
              c.description.toLowerCase().contains(q) ||
              c.keyName.toLowerCase().contains(q),
        )
        .toList(growable: false);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SettingsSearchPill(
          value: _search,
          onChanged: (v) => setState(() => _search = v),
          placeholder: 'Search connectors',
        ),
        const SizedBox(height: 12),
        SettingsSegmentedTabs<_ConnectorFilter>(
          value: _filter,
          onChanged: (v) => setState(() => _filter = v),
          options: const [
            (_ConnectorFilter.all, 'All'),
            (_ConnectorFilter.mcp, 'MCP'),
            (_ConnectorFilter.oauth, 'OAuth'),
            (_ConnectorFilter.vault, 'Services'),
          ],
        ),
        if (_feedback != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: BoxDecoration(
              color: p.panelInsetStrong,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: p.border),
            ),
            child: Text(_feedback!, style: t.bodySmall),
          ),
        ],

        // 1. Linked Connectors / OAuth
        if (showOauth) ...[
          const SizedBox(height: 16),
          KiteCard(
            radius: 24,
            padding: const EdgeInsets.all(18),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Connectors', style: t.cardTitle.copyWith(fontSize: 15)),
                      const SizedBox(height: 2),
                      Text(
                        'Linked accounts feed Vigil the signals it watches over.',
                        style: t.bodySmall.copyWith(fontSize: 12.5),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 10),
                Pressable(
                  onTap: _connectGmail,
                  scale: 0.96,
                  child: Container(
                    height: 36,
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    decoration: BoxDecoration(
                      color: p.btnPrimaryBg,
                      borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.add_rounded, size: 15, color: p.btnPrimaryInk),
                        const SizedBox(width: 4),
                        Text(
                          'Connect Gmail',
                          style: t.chip.copyWith(
                            fontSize: 12.5,
                            color: p.btnPrimaryInk,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          if (_accounts.isEmpty)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
              decoration: BoxDecoration(
                color: p.panelInsetStrong,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Text(
                'No connectors linked yet.',
                style: t.bodySmall.copyWith(fontSize: 13),
              ),
            )
          else
            for (final acc in _accounts) ...[
              KiteCard(
                radius: 22,
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 12,
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            acc.accountEmail.isNotEmpty
                                ? acc.accountEmail
                                : acc.provider,
                            style: t.bodyCompact.copyWith(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          Text(
                            '${acc.provider} · ${acc.status.replaceAll('_', ' ')}',
                            style: t.bodySmall.copyWith(fontSize: 12),
                          ),
                        ],
                      ),
                    ),
                    Pressable(
                      onTap: () => _repo?.syncConnector(acc.id).then((_) => _load()),
                      child: Container(
                        height: 32,
                        padding: const EdgeInsets.symmetric(horizontal: 11),
                        decoration: BoxDecoration(
                          color: p.panelInsetStrong,
                          borderRadius: BorderRadius.circular(
                            KiteTokens.radiusFull,
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.refresh_rounded,
                              size: 13,
                              color: p.textMuted,
                            ),
                            const SizedBox(width: 4),
                            Text('Refresh', style: t.chip.copyWith(fontSize: 11.5)),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 6),
                    Pressable(
                      onTap: () => _repo
                          ?.deleteConnectorAccount(acc.id)
                          .then((_) => _load()),
                      child: Icon(
                        Icons.delete_outline_rounded,
                        size: 16,
                        color: p.textMuted,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
            ],
        ],

        // 2. 1-Click MCP Preset Gallery & Studio & Connected Servers
        if (showMcp) ...[
          const SizedBox(height: 18),
          Text('1-Click MCP Preset Gallery', style: t.cardTitle),
          const SizedBox(height: 4),
          const SettingsBlurb(
            'Standard Model Context Protocol servers configured with optimal transports and vault environment variable injection.',
          ),
          for (final preset in filteredPresets) ...[
            _McpPresetCard(
              preset: preset,
              isRegistered: _mcpServers.any(
                (s) => s.name == preset.id || s.name == preset.name,
              ),
              keyConfigured:
                  preset.requiredKey == null ||
                  _vaultSecrets.any((k) => k.keyName == preset.requiredKey),
              onConnect: () {
                if (preset.requiredKey != null &&
                    !_vaultSecrets.any((k) => k.keyName == preset.requiredKey)) {
                  _openCred(
                    VaultCredTarget(
                      name: preset.name,
                      keyName: preset.requiredKey!,
                    ),
                  );
                } else {
                  _repo
                      ?.registerMcpServer(
                        name: preset.id,
                        transport: preset.transport,
                        command: preset.command,
                      )
                      .then((_) => _load());
                }
              },
              onConfigureKey: preset.requiredKey == null
                  ? null
                  : () => _openCred(
                      VaultCredTarget(
                        name: preset.name,
                        keyName: preset.requiredKey!,
                      ),
                    ),
            ),
            const SizedBox(height: 10),
          ],

          // Custom MCP Server Studio
          KiteCard(
            radius: 24,
            padding: EdgeInsets.zero,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Pressable(
                  onTap: () => setState(() => _studioOpen = !_studioOpen),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 18,
                      vertical: 15,
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.terminal_rounded,
                          size: 16,
                          color: p.textMuted,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            'Custom MCP Server Studio',
                            style: t.bodyCompact.copyWith(
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 11,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: p.panelInsetStrong,
                            borderRadius: BorderRadius.circular(
                              KiteTokens.radiusFull,
                            ),
                          ),
                          child: Text(
                            _studioOpen ? 'Close' : '+ Add',
                            style: t.chip.copyWith(fontSize: 11.5),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                if (_studioOpen) ...[
                  Divider(color: p.border, height: 1),
                  Padding(
                    padding: const EdgeInsets.all(18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          'Register a bespoke Model Context Protocol server over stdio command execution or remote HTTP Server-Sent Events (SSE).',
                          style: t.bodySmall.copyWith(fontSize: 12.5),
                        ),
                        const SizedBox(height: 12),
                        Text('Server Name', style: t.meta),
                        const SizedBox(height: 4),
                        TextField(
                          controller: _customNameCtrl,
                          style: t.bodyCompact,
                          decoration: InputDecoration(
                            isDense: true,
                            hintText: 'e.g. internal-docs-mcp',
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
                        const SizedBox(height: 10),
                        Text('Transport', style: t.meta),
                        const SizedBox(height: 4),
                        SettingsSegmentedTabs<String>(
                          options: const [('stdio', 'stdio'), ('sse', 'sse')],
                          value: _customTransport,
                          onChanged: (v) => setState(() => _customTransport = v),
                        ),
                        const SizedBox(height: 10),
                        Text(
                          _customTransport == 'stdio'
                              ? 'Command'
                              : 'Endpoint URL',
                          style: t.meta,
                        ),
                        const SizedBox(height: 4),
                        TextField(
                          controller: _customTargetCtrl,
                          style: t.bodyCompact,
                          decoration: InputDecoration(
                            isDense: true,
                            hintText: _customTransport == 'stdio'
                                ? 'e.g. npx -y @modelcontextprotocol/server-fetch'
                                : 'e.g. https://mcp.internal.acme.com/sse',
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
                        const SizedBox(height: 14),
                        Align(
                          alignment: Alignment.centerLeft,
                          child: Pressable(
                            onTap: _registerCustomMcp,
                            scale: 0.96,
                            child: Container(
                              height: 38,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                              ),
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
                                    Icons.add_rounded,
                                    size: 15,
                                    color: p.btnPrimaryInk,
                                  ),
                                  const SizedBox(width: 5),
                                  Text(
                                    'Register Server',
                                    style: t.chip.copyWith(
                                      fontSize: 12.5,
                                      color: p.btnPrimaryInk,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),

          if (_mcpServers.isNotEmpty) ...[
            const SizedBox(height: 16),
            Text(
              'CONNECTED MCP SERVERS (${_mcpServers.length})',
              style: t.eyebrow,
            ),
            const SizedBox(height: 8),
            for (final srv in _mcpServers) ...[
              _ConnectedMcpServerTile(
                server: srv,
                repo: _repo,
                onChanged: _load,
              ),
              const SizedBox(height: 8),
            ],
          ],
        ],

        // 3. Service Connectors (PostgreSQL + Key Vault)
        if (showVault) ...[
          const SizedBox(height: 18),
          Text('Service Connectors', style: t.cardTitle),
          const SizedBox(height: 4),
          const SettingsBlurb(
            'Tap a card to add or update its credentials. Keys are stored encrypted and never shown again.',
          ),
          if (q.isEmpty || 'postgresql core database pgvector'.contains(q)) ...[
            KiteCard(
              radius: 24,
              padding: const EdgeInsets.all(18),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 36,
                    height: 36,
                    decoration: BoxDecoration(
                      color: p.panelInsetStrong,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Icon(
                      Icons.dns_outlined,
                      size: 17,
                      color: p.text,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Text(
                              'PostgreSQL',
                              style: t.cardTitle.copyWith(fontSize: 14),
                            ),
                            const Spacer(),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 4,
                              ),
                              decoration: BoxDecoration(
                                color: p.panelInsetStrong,
                                borderRadius: BorderRadius.circular(
                                  KiteTokens.radiusFull,
                                ),
                              ),
                              child: Text(
                                'Required',
                                style: t.chip.copyWith(
                                  fontSize: 11.5,
                                  color: p.textMuted,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Text(
                          "Vigil's core database (with pgvector). It stores runs, memory and settings, and is not an MCP server.",
                          style: t.bodySmall.copyWith(fontSize: 12.5),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
          ],
          for (final spec in filteredVault) ...[
            Pressable(
              onTap: () => _openCred(
                VaultCredTarget(
                  name: spec.name,
                  keyName: spec.keyName,
                  hint: spec.hint,
                ),
              ),
              scale: 0.985,
              child: KiteCard(
                radius: 24,
                padding: const EdgeInsets.all(18),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 36,
                          height: 36,
                          decoration: BoxDecoration(
                            color: p.panelInsetStrong,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Icon(spec.icon, size: 17, color: p.text),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            spec.name,
                            style: t.cardTitle.copyWith(fontSize: 14),
                          ),
                        ),
                        Builder(
                          builder: (context) {
                            final saved = _vaultSecrets.any(
                              (k) => k.keyName == spec.keyName,
                            );
                            return Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 11,
                                vertical: 5,
                              ),
                              decoration: BoxDecoration(
                                color: saved
                                    ? p.panelInsetStrong
                                    : p.btnPrimaryBg,
                                borderRadius: BorderRadius.circular(
                                  KiteTokens.radiusFull,
                                ),
                              ),
                              child: Text(
                                saved ? 'Connected' : 'Connect',
                                style: t.chip.copyWith(
                                  fontSize: 11.5,
                                  color: saved ? p.textMuted : p.btnPrimaryInk,
                                ),
                              ),
                            );
                          },
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      spec.description,
                      style: t.bodySmall.copyWith(fontSize: 12.5),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
        ],

        // 4. Default Browser & CUA Driver
        if (_filter == _ConnectorFilter.all) ...[
          const SizedBox(height: 14),
          KiteCard(
            radius: 26,
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Default Browser & CUA Driver',
                  style: t.cardTitle.copyWith(fontSize: 15.5),
                ),
                const SizedBox(height: 4),
                Text(
                  'Choose which browser backend the agent uses by default for built-in browser_* tools.',
                  style: t.bodySmall.copyWith(fontSize: 12.5),
                ),
                const SizedBox(height: 14),
                Text('Default browser driver', style: t.meta),
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  decoration: BoxDecoration(
                    color: p.panelInsetStrong,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: p.border),
                  ),
                  child: DropdownButtonHideUnderline(
                    child: DropdownButton<String>(
                      isExpanded: true,
                      dropdownColor: p.surfaceSolid,
                      value: _settings.defaultBrowserDriver,
                      style: t.bodyCompact.copyWith(fontSize: 13),
                      items: const [
                        DropdownMenuItem(
                          value: 'auto',
                          child: Text('Auto (Firecrawl -> Local CUA/CDP -> MCP)'),
                        ),
                        DropdownMenuItem(
                          value: 'cdp',
                          child: Text('Local Chromium CUA / CDP'),
                        ),
                        DropdownMenuItem(
                          value: 'firecrawl',
                          child: Text('Firecrawl Cloud Browser (/v2/interact)'),
                        ),
                        DropdownMenuItem(
                          value: 'mcp',
                          child: Text('MCP Browser Bridge (Playwright MCP)'),
                        ),
                        DropdownMenuItem(
                          value: 'disabled',
                          child: Text('Disabled (turn off browser_* tools)'),
                        ),
                      ],
                      onChanged: (next) async {
                        if (next == null || _repo == null) return;
                        final updated = await _repo!.updateUserSettings({
                          'default_browser_driver': next,
                        });
                        if (mounted) setState(() => _settings = updated);
                      },
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                Divider(color: p.border, height: 1),
                const SizedBox(height: 12),
                Text('Enabled browser drivers', style: t.meta),
                const SizedBox(height: 8),
                for (final drv in const [
                  ('cdp', 'Local CUA / CDP', 'Built-in Chromium interactive driver'),
                  ('firecrawl', 'Firecrawl Browser', 'Cloud CUA via FIRECRAWL_API_KEY'),
                  ('mcp', 'MCP Browser Bridge', 'Route browser_* to connected MCP'),
                ]) ...[
                  Builder(
                    builder: (context) {
                      final enabled = !_settings.disabledBrowserDrivers.contains(
                        drv.$1,
                      );
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                          decoration: BoxDecoration(
                            color: p.panelInsetStrong,
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      drv.$2,
                                      style: t.bodyCompact.copyWith(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      drv.$3,
                                      style: t.bodySmall.copyWith(fontSize: 11.5),
                                    ),
                                  ],
                                ),
                              ),
                              SettingsToggleSwitch(
                                checked: enabled,
                                onToggle: () async {
                                  if (_repo == null) return;
                                  final list = [..._settings.disabledBrowserDrivers];
                                  if (enabled) {
                                    list.add(drv.$1);
                                  } else {
                                    list.remove(drv.$1);
                                  }
                                  final updated = await _repo!.updateUserSettings({
                                    'disabled_browser_drivers': list,
                                  });
                                  if (mounted) {
                                    setState(() => _settings = updated);
                                  }
                                },
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _McpPresetCard extends StatelessWidget {
  const _McpPresetCard({
    required this.preset,
    required this.isRegistered,
    required this.keyConfigured,
    required this.onConnect,
    this.onConfigureKey,
  });

  final _McpPreset preset;
  final bool isRegistered;
  final bool keyConfigured;
  final VoidCallback onConnect;
  final VoidCallback? onConfigureKey;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return KiteCard(
      radius: 24,
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: p.panelInsetStrong,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(preset.icon, size: 17, color: p.text),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(preset.name, style: t.cardTitle.copyWith(fontSize: 14)),
                    Text(
                      preset.transport.toUpperCase(),
                      style: t.meta.copyWith(fontSize: 10.5, letterSpacing: 0.7),
                    ),
                  ],
                ),
              ),
              Pressable(
                onTap: isRegistered ? null : onConnect,
                scale: 0.96,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 13,
                    vertical: 7,
                  ),
                  decoration: BoxDecoration(
                    color: isRegistered ? p.panelInsetStrong : p.btnPrimaryBg,
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                  ),
                  child: Text(
                    isRegistered ? 'Connected' : 'Connect',
                    style: t.chip.copyWith(
                      fontSize: 12,
                      color: isRegistered ? p.textMuted : p.btnPrimaryInk,
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(preset.description, style: t.bodySmall.copyWith(fontSize: 12.5)),
          const SizedBox(height: 10),
          Divider(color: p.border, height: 1),
          const SizedBox(height: 8),
          Row(
            children: [
              Text('Requires', style: t.meta.copyWith(fontSize: 11)),
              const Spacer(),
              if (preset.requiredKey != null)
                Pressable(
                  onTap: onConfigureKey,
                  child: Text(
                    '${preset.requiredKey} ${keyConfigured ? '✓' : '(add)'}',
                    style: t.mono.copyWith(
                      fontSize: 11,
                      color: keyConfigured ? p.text : p.textMuted,
                    ),
                  ),
                )
              else
                Text('None', style: t.meta.copyWith(fontSize: 11)),
            ],
          ),
        ],
      ),
    );
  }
}

class _ConnectedMcpServerTile extends StatefulWidget {
  const _ConnectedMcpServerTile({
    required this.server,
    required this.repo,
    required this.onChanged,
  });

  final McpServerDto server;
  final SettingsRepository? repo;
  final VoidCallback onChanged;

  @override
  State<_ConnectedMcpServerTile> createState() =>
      _ConnectedMcpServerTileState();
}

class _ConnectedMcpServerTileState extends State<_ConnectedMcpServerTile> {
  bool _expanded = false;
  bool _loadingTools = false;
  List<McpToolDto> _tools = const [];

  Future<void> _loadTools() async {
    final repo = widget.repo;
    if (repo == null) return;
    setState(() => _loadingTools = true);
    try {
      final list = await repo.listMcpServerTools(widget.server.name);
      if (mounted) {
        setState(() {
          _tools = list;
          _loadingTools = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loadingTools = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: p.panelInsetStrong,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: Pressable(
                  onTap: () {
                    final next = !_expanded;
                    setState(() => _expanded = next);
                    if (next && _tools.isEmpty) _loadTools();
                  },
                  child: Row(
                    children: [
                      Icon(
                        _expanded
                            ? Icons.keyboard_arrow_down_rounded
                            : Icons.chevron_right_rounded,
                        size: 16,
                        color: p.textMuted,
                      ),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          widget.server.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.mono.copyWith(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        '${widget.server.transport} · ${widget.server.enabled ? 'Enabled' : 'Discovered'}',
                        style: t.meta.copyWith(
                          fontSize: 10.5,
                          color: p.textMuted,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              Pressable(
                onTap: () => widget.repo
                    ?.refreshMcpServer(widget.server.name)
                    .then((_) => _loadTools()),
                child: Padding(
                  padding: const EdgeInsets.all(6),
                  child: Icon(
                    Icons.refresh_rounded,
                    size: 14,
                    color: p.textMuted,
                  ),
                ),
              ),
              Pressable(
                onTap: () => widget.repo
                    ?.unregisterMcpServer(widget.server.name)
                    .then((_) => widget.onChanged()),
                child: Padding(
                  padding: const EdgeInsets.all(6),
                  child: Icon(
                    Icons.delete_outline_rounded,
                    size: 15,
                    color: p.textMuted,
                  ),
                ),
              ),
            ],
          ),
          if (_expanded) ...[
            const SizedBox(height: 10),
            Divider(color: p.border, height: 1),
            const SizedBox(height: 10),
            if (_loadingTools)
              Align(
                alignment: Alignment.centerLeft,
                child: Text('Loading discovered tools...', style: t.bodySmall),
              )
            else if (_tools.isEmpty)
              Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  'No tools discovered yet. Tap refresh to re-run discovery.',
                  style: t.bodySmall,
                ),
              )
            else
              for (final tool in _tools) ...[
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              tool.name,
                              style: t.mono.copyWith(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            if (tool.description.isNotEmpty)
                              Text(
                                tool.description,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: t.bodySmall.copyWith(fontSize: 10.5),
                              ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 8),
                      Pressable(
                        onTap: () async {
                          final next = tool.isLocal ? 'external' : 'local';
                          await widget.repo?.updateMcpToolLevel(
                            serverName: widget.server.name,
                            toolName: tool.name,
                            level: next,
                          );
                          await _loadTools();
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: tool.isLocal
                                ? p.btnPrimaryBg
                                : p.surfaceSolid,
                            borderRadius: BorderRadius.circular(
                              KiteTokens.radiusFull,
                            ),
                          ),
                          child: Text(
                            tool.isLocal
                                ? 'Auto (Local)'
                                : 'Approve (External)',
                            style: t.chip.copyWith(
                              fontSize: 10.5,
                              color: tool.isLocal
                                  ? p.btnPrimaryInk
                                  : p.textMuted,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
          ],
        ],
      ),
    );
  }
}
