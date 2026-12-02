import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../../core/di/injection.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/document_modal.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/markdown_content.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../data/artifact_cache.dart';
import '../../../data/models/chat_models.dart';
import '../../../data/sources/chat_remote_source.dart';

enum DeliverableFormat { markdown, pdf, docx, xlsx, csv, image, html, text }

class DeliverableItem {
  const DeliverableItem({
    required this.id,
    this.artifactId,
    required this.name,
    required this.path,
    required this.sizeBytes,
    this.preview,
    required this.format,
    this.localBytes,
  });

  final String id;
  final String? artifactId;
  final String name;
  final String path;
  final int sizeBytes;
  final String? preview;
  final DeliverableFormat format;
  final Uint8List? localBytes;
}

DeliverableFormat detectDeliverableFormat(String name, [String? rawFormat]) {
  final ext = name.contains('.') ? name.split('.').last.toLowerCase() : '';
  final fmt = (rawFormat ?? '').toLowerCase();
  if (ext == 'md' || ext == 'markdown' || fmt == 'markdown') {
    return DeliverableFormat.markdown;
  }
  if (ext == 'pdf' || fmt == 'pdf') return DeliverableFormat.pdf;
  if (ext == 'docx' || fmt == 'docx') return DeliverableFormat.docx;
  if (ext == 'xlsx' || ext == 'xlsm' || fmt == 'xlsx') {
    return DeliverableFormat.xlsx;
  }
  if (ext == 'csv' || fmt == 'csv') return DeliverableFormat.csv;
  if (const [
        'png',
        'jpg',
        'jpeg',
        'gif',
        'webp',
        'bmp',
        'svg',
        'ico',
      ].contains(ext) ||
      fmt == 'image' ||
      fmt == 'screenshot') {
    return DeliverableFormat.image;
  }
  if (ext == 'html' || ext == 'htm' || fmt == 'html' || fmt == 'micro_app') {
    return DeliverableFormat.html;
  }
  return DeliverableFormat.text;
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

/// Combines registered artifacts with `generate_document` / `deliver_file`
/// step metadata (`web/src/components/chat/ArtifactCard.tsx`).
List<DeliverableItem> buildDeliverables(
  List<ArtifactDto> artifacts,
  List<RunStepDto> steps,
) {
  final browserScreenshotPaths = <String>{};
  final stepMetaByPath =
      <
        String,
        ({
          String? name,
          int? sizeBytes,
          String? format,
          String? preview,
          String? artifactId,
        })
      >{};

  for (final step in steps) {
    if (step.eventType != 'tool_result') continue;
    final toolName = step.payload['tool_name'] as String? ?? '';
    final res = step.payload['result'];
    if (res is! Map<String, dynamic>) continue;
    final content = res['content'] is Map<String, dynamic>
        ? res['content'] as Map<String, dynamic>
        : const <String, dynamic>{};
    final path =
        (content['path'] as String?) ?? (res['artifact_ref'] as String?) ?? '';

    if (_browserTools.contains(toolName)) {
      if (path.isNotEmpty) browserScreenshotPaths.add(path);
      continue;
    }

    if (toolName != 'generate_document' && toolName != 'deliver_file') continue;
    if (res['ok'] != true || path.isEmpty) continue;

    stepMetaByPath[path] = (
      name: content['filename'] as String? ?? path.split('/').last,
      sizeBytes: (content['size_bytes'] as num?)?.toInt(),
      format: content['format'] as String?,
      preview: content['preview'] as String?,
      artifactId:
          (res['artifact_id'] as String?) ??
          (content['artifact_id'] as String?),
    );
  }

  final seen = <String>{};
  final items = <DeliverableItem>[];

  for (final art in artifacts) {
    if (browserScreenshotPaths.contains(art.path)) continue;
    if (art.kind == 'screenshot') continue;
    seen.add(art.path);
    final meta = stepMetaByPath[art.path];
    final name = meta?.name ?? art.path.split('/').last;
    items.add(
      DeliverableItem(
        id: art.id,
        artifactId: art.id,
        name: name.isEmpty ? 'Document' : name,
        path: art.path,
        sizeBytes: meta?.sizeBytes ?? art.sizeBytes,
        preview: meta?.preview ?? art.preview,
        format: detectDeliverableFormat(name, meta?.format ?? art.kind),
      ),
    );
  }

  for (final entry in stepMetaByPath.entries) {
    if (seen.contains(entry.key)) continue;
    final meta = entry.value;
    final name = meta.name ?? entry.key.split('/').last;
    items.add(
      DeliverableItem(
        id: meta.artifactId ?? entry.key,
        artifactId: meta.artifactId,
        name: name.isEmpty ? 'Document' : name,
        path: entry.key,
        sizeBytes: meta.sizeBytes ?? 0,
        preview: meta.preview,
        format: detectDeliverableFormat(name, meta.format),
      ),
    );
  }

  return items;
}

/// Artifact rows store a short snippet. This reads the file so the card and
/// the preview can show the document, caching hits and missing/404 responses.
Future<String?> readDeliverableText(String artifactId) async {
  if (!sl.isRegistered<ChatRemoteSource>()) return null;
  final entry = await ArtifactCache.loadText(artifactId, () async {
    final txt = await sl<ChatRemoteSource>().readArtifactText(artifactId);
    return txt.isEmpty ? null : txt;
  });
  return entry.isReady ? entry.value : null;
}

String _formatBytes(int bytes) {
  if (bytes <= 0) return '';
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
  return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}

IconData _iconForFormat(DeliverableFormat format) => switch (format) {
  DeliverableFormat.image => Icons.image_outlined,
  DeliverableFormat.xlsx || DeliverableFormat.csv => Icons.table_chart_outlined,
  DeliverableFormat.html => Icons.code_rounded,
  DeliverableFormat.pdf ||
  DeliverableFormat.docx ||
  DeliverableFormat.markdown ||
  DeliverableFormat.text => Icons.description_outlined,
};

/// Deliverable & file preview card (`web/src/components/chat/ArtifactCard.tsx`)
/// with inline preview and full-screen `DocumentModal` lightbox.
class ArtifactCard extends StatefulWidget {
  const ArtifactCard({super.key, required this.item});

  final DeliverableItem item;

  @override
  State<ArtifactCard> createState() => _ArtifactCardState();
}

class _ArtifactCardState extends State<ArtifactCard> {
  Uint8List? _bytes;
  String? _fullText;
  String? _attemptedBytesId;
  String? _attemptedTextId;
  bool _loading = false;
  int _activeSheet = 0;
  ValueNotifier<Uint8List?>? _openImageNotifier;
  ValueNotifier<String>? _openTextNotifier;

  bool get _canReadText =>
      widget.item.artifactId != null &&
      widget.item.format != DeliverableFormat.image;

  @override
  void initState() {
    super.initState();
    _syncFromItem();
    if (_bytes == null &&
        widget.item.artifactId != null &&
        widget.item.format == DeliverableFormat.image) {
      _loadBytes();
    }
    _loadTextIfNeeded();
  }

  @override
  void didUpdateWidget(ArtifactCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.item.artifactId == widget.item.artifactId &&
        oldWidget.item.localBytes == widget.item.localBytes) {
      return;
    }
    _syncFromItem();
    _loadTextIfNeeded();
    if (_bytes == null &&
        widget.item.artifactId != null &&
        widget.item.format == DeliverableFormat.image) {
      _loadBytes();
    }
  }

  void _syncFromItem() {
    final id = widget.item.artifactId;
    final cachedBytes = id != null ? ArtifactCache.peekBytes(id) : null;
    final cachedText = id != null ? ArtifactCache.peekText(id) : null;
    _bytes = widget.item.localBytes ?? cachedBytes?.value;
    _fullText = cachedText?.value;
    _attemptedBytesId = cachedBytes != null && cachedBytes.isUnavailable
        ? id
        : null;
    _attemptedTextId = cachedText != null && cachedText.isUnavailable
        ? id
        : null;
  }

  Future<void> _loadBytes() async {
    final id = widget.item.artifactId;
    if (id == null || !sl.isRegistered<ChatRemoteSource>()) return;
    final cached = ArtifactCache.peekBytes(id);
    if (cached != null && cached.isReady) {
      if (mounted) {
        setState(() {
          _bytes = cached.value;
          _loading = false;
        });
        _openImageNotifier?.value = cached.value;
      }
      return;
    }
    if ((cached != null && cached.isUnavailable) || _attemptedBytesId == id) {
      return;
    }
    _attemptedBytesId = id;
    setState(() => _loading = true);
    final entry = await ArtifactCache.loadBytes(id, () async {
      final raw = await sl<ChatRemoteSource>().downloadArtifactBytes(id);
      return raw.isEmpty ? null : Uint8List.fromList(raw);
    });
    if (!mounted || widget.item.artifactId != id) return;
    setState(() {
      if (entry.isReady) _bytes = entry.value;
      _loading = false;
    });
    if (entry.isReady) _openImageNotifier?.value = entry.value;
  }

  Future<void> _loadTextIfNeeded() async {
    final id = widget.item.artifactId;
    if (_fullText != null || id == null || !_canReadText) return;
    final cached = ArtifactCache.peekText(id);
    if (cached != null && cached.isReady) {
      if (mounted) {
        setState(() => _fullText = cached.value);
        if (cached.value != null && cached.value!.isNotEmpty) {
          _openTextNotifier?.value = cached.value!;
        }
      }
      return;
    }
    if ((cached != null && cached.isUnavailable) || _attemptedTextId == id) {
      return;
    }
    _attemptedTextId = id;
    final txt = await readDeliverableText(id);
    if (mounted && widget.item.artifactId == id && txt != null && txt.isNotEmpty) {
      setState(() => _fullText = txt);
      _openTextNotifier?.value = txt;
    }
  }

  void _openModal() {
    _loadTextIfNeeded();
    if (_bytes == null &&
        widget.item.artifactId != null &&
        widget.item.format == DeliverableFormat.image) {
      _loadBytes();
    }

    final text = ValueNotifier<String>(_fullText ?? widget.item.preview ?? '');
    final imageBytes = ValueNotifier<Uint8List?>(_bytes);
    _openTextNotifier = text;
    _openImageNotifier = imageBytes;
    DocumentModal.show(
      context,
      title: widget.item.name,
      action: ValueListenableBuilder<String>(
        valueListenable: text,
        builder: (context, value, _) {
          if (value.isEmpty) return const SizedBox(width: 44, height: 44);
          return DocumentModalActionPill(
            label: 'Copy',
            icon: Icons.copy_rounded,
            onTap: () {
              Clipboard.setData(ClipboardData(text: value));
              Navigator.of(context).pop();
            },
          );
        },
      ),
      child: _ModalViewerBody(
        item: widget.item,
        bytes: imageBytes,
        text: text,
      ),
    ).whenComplete(() {
      if (identical(_openTextNotifier, text)) _openTextNotifier = null;
      if (identical(_openImageNotifier, imageBytes)) _openImageNotifier = null;
      text.dispose();
      imageBytes.dispose();
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final item = widget.item;
    final sizeText = _formatBytes(item.sizeBytes);
    final sheets =
        (item.format == DeliverableFormat.csv ||
            item.format == DeliverableFormat.xlsx)
        ? _parseSheets(
            _fullText ?? item.preview ?? '',
            item.format == DeliverableFormat.xlsx,
          )
        : const <_ParsedSheet>[];

    return KiteCard(
      radius: 22,
      padding: const EdgeInsets.all(14),
      onTap: _openModal,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: p.panelInsetStrong,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(
                  _iconForFormat(item.format),
                  size: 17,
                  color: p.text,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: t.title.copyWith(fontSize: 13.5),
                    ),
                    Text(
                      [
                        item.format.name.toUpperCase(),
                        if (sizeText.isNotEmpty) sizeText,
                      ].join(' · '),
                      style: t.meta,
                    ),
                  ],
                ),
              ),
              Container(
                height: 30,
                padding: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(
                  color: p.panelInsetStrong,
                  borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.open_in_full_rounded, size: 12, color: p.text),
                    const SizedBox(width: 4),
                    Text(
                      'Preview',
                      style: t.chip.copyWith(fontSize: 11.5, color: p.text),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (item.format == DeliverableFormat.image) ...[
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: Container(
                width: double.infinity,
                constraints: const BoxConstraints(maxHeight: 200),
                color: p.panelInsetStrong,
                child: _bytes != null
                    ? Image.memory(_bytes!, fit: BoxFit.contain)
                    : SizedBox(
                        height: 110,
                        child: Center(
                          child: Text(
                            _loading
                                ? 'Loading image preview...'
                                : 'Tap to preview image',
                            style: t.bodySmall,
                          ),
                        ),
                      ),
              ),
            ),
          ] else if (sheets.isNotEmpty) ...[
            const SizedBox(height: 10),
            _SheetPreview(
              sheets: sheets,
              activeIndex: _activeSheet,
              onSelectSheet: (idx) => setState(() => _activeSheet = idx),
              maxRows: 8,
            ),
          ] else if ((_fullText ?? item.preview)?.trim().isNotEmpty ??
              false) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: p.panelInsetStrong,
                borderRadius: BorderRadius.circular(12),
              ),
              child: item.format == DeliverableFormat.markdown
                  ? MarkdownContent(
                      data: _fullText ?? item.preview!,
                      selectable: false,
                    )
                  : Text(
                      _fullText ?? item.preview!,
                      style: t.mono.copyWith(fontSize: 11.5, height: 1.45),
                    ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ModalViewerBody extends StatefulWidget {
  const _ModalViewerBody({
    required this.item,
    required this.bytes,
    required this.text,
  });

  final DeliverableItem item;
  final ValueListenable<Uint8List?> bytes;
  final ValueNotifier<String> text;

  @override
  State<_ModalViewerBody> createState() => _ModalViewerBodyState();
}

class _ModalViewerBodyState extends State<_ModalViewerBody> {
  int _activeSheet = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final id = widget.item.artifactId;
    if (id == null || widget.item.format == DeliverableFormat.image) return;
    if (ArtifactCache.peekText(id) != null) return;
    final txt = await readDeliverableText(id);
    if (!mounted || txt == null || txt.isEmpty) return;
    widget.text.value = txt;
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    if (widget.item.format == DeliverableFormat.image) {
      return ValueListenableBuilder<Uint8List?>(
        valueListenable: widget.bytes,
        builder: (context, bytes, _) {
          if (bytes != null && bytes.isNotEmpty) {
            return Center(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(22),
                child: InteractiveViewer(
                  minScale: 0.8,
                  maxScale: 4.0,
                  child: Image.memory(bytes, fit: BoxFit.contain),
                ),
              ),
            );
          }
          return Center(
            child: Text(
              'Image preview unavailable.',
              style: t.body.copyWith(color: Colors.white70),
            ),
          );
        },
      );
    }

    return ValueListenableBuilder<String>(
      valueListenable: widget.text,
      builder: (context, text, _) {
        final sheets =
            (widget.item.format == DeliverableFormat.csv ||
                widget.item.format == DeliverableFormat.xlsx)
            ? _parseSheets(text, widget.item.format == DeliverableFormat.xlsx)
            : const <_ParsedSheet>[];

        final body = sheets.isNotEmpty
            ? _SheetPreview(
                sheets: sheets,
                activeIndex: _activeSheet,
                onSelectSheet: (i) => setState(() => _activeSheet = i),
                maxRows: null,
                expanded: true,
              )
            : widget.item.format == DeliverableFormat.markdown
            ? MarkdownContent(
                data: text.isNotEmpty ? text : '*Document ready.*',
                selectable: true,
              )
            : SelectableText(
                text.isNotEmpty
                    ? text
                    : 'Document ready (${widget.item.path}).',
                style: t.mono.copyWith(fontSize: 12.5, color: p.text),
              );

        return LayoutBuilder(
          builder: (context, constraints) {
            final card = KiteCard(
              radius: 24,
              color: p.surfaceSolid,
              padding: const EdgeInsets.all(16),
              child: body,
            );
            if (!constraints.maxHeight.isFinite) return card;
            if (sheets.isNotEmpty) {
              return SizedBox(height: constraints.maxHeight, child: card);
            }
            return SizedBox(
              height: constraints.maxHeight,
              child: SingleChildScrollView(child: card),
            );
          },
        );
      },
    );
  }
}

/// Chip displayed above `InputPill` for staged user attachments.
class PendingAttachmentChip extends StatelessWidget {
  const PendingAttachmentChip({
    super.key,
    required this.name,
    required this.bytes,
    required this.mimeType,
    required this.onRemove,
  });

  final String name;
  final List<int> bytes;
  final String mimeType;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final fmt = detectDeliverableFormat(name, mimeType);
    final raw = Uint8List.fromList(bytes);

    void preview() {
      String decoded = '';
      if (fmt != DeliverableFormat.image) {
        decoded = utf8.decode(bytes, allowMalformed: true);
      }
      final text = ValueNotifier<String>(decoded);
      final imageBytes = ValueNotifier<Uint8List?>(
        fmt == DeliverableFormat.image ? raw : null,
      );
      DocumentModal.show(
        context,
        title: name,
        child: _ModalViewerBody(
          item: DeliverableItem(
            id: name,
            name: name,
            path: name,
            sizeBytes: bytes.length,
            preview: decoded,
            format: fmt,
            localBytes: fmt == DeliverableFormat.image ? raw : null,
          ),
          bytes: imageBytes,
          text: text,
        ),
      ).whenComplete(() {
        text.dispose();
        imageBytes.dispose();
      });
    }

    return KiteCard(
      radius: 18,
      padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
      onTap: preview,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(_iconForFormat(fmt), size: 15, color: p.textMuted),
          const SizedBox(width: 8),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 160),
            child: Text(
              name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: t.bodyCompact.copyWith(fontWeight: FontWeight.w500),
            ),
          ),
          const SizedBox(width: 6),
          Pressable(
            onTap: onRemove,
            semanticsLabel: 'Remove $name',
            child: Container(
              width: 22,
              height: 22,
              decoration: BoxDecoration(
                color: p.panelInsetStrong,
                shape: BoxShape.circle,
              ),
              child: Icon(Icons.close_rounded, size: 13, color: p.text),
            ),
          ),
        ],
      ),
    );
  }
}

class _ParsedSheet {
  const _ParsedSheet(this.name, this.rows);
  final String name;
  final List<List<String>> rows;
}

List<_ParsedSheet> _parseSheets(String raw, bool isXlsx) {
  final trimmed = raw.trim();
  if (trimmed.isEmpty) return const [];
  if (isXlsx && trimmed.contains('[sheet:')) {
    final blocks = trimmed.split(RegExp(r'(?=\[sheet:\s*[^\]]+\])'));
    final sheets = <_ParsedSheet>[];
    for (final block in blocks) {
      final lines = block.trim().split(RegExp(r'\r?\n'));
      if (lines.isEmpty) continue;
      final match = RegExp(r'^\[sheet:\s*([^\]]+)\]$').firstMatch(lines[0]);
      final name = match?.group(1)?.trim() ?? 'Sheet1';
      final body = match != null ? lines.sublist(1) : lines;
      final rows = body
          .where((l) => l.trim().isNotEmpty && !l.startsWith('... [truncated'))
          .map((l) => l.contains('\t') ? l.split('\t') : _csvLine(l))
          .toList(growable: false);
      if (rows.isNotEmpty) sheets.add(_ParsedSheet(name, rows));
    }
    if (sheets.isNotEmpty) return sheets;
  }

  final lines = trimmed
      .split(RegExp(r'\r?\n'))
      .where((l) => l.trim().isNotEmpty)
      .toList(growable: false);
  if (lines.isEmpty) return const [];
  final isTab = lines.first.contains('\t');
  final rows = lines
      .map((l) => isTab ? l.split('\t') : _csvLine(l))
      .toList(growable: false);
  return [_ParsedSheet('Sheet1', rows)];
}

List<String> _csvLine(String line) {
  final cells = <String>[];
  final current = StringBuffer();
  var inQuotes = false;
  for (var i = 0; i < line.length; i++) {
    final ch = line[i];
    if (ch == '"') {
      if (inQuotes && i + 1 < line.length && line[i + 1] == '"') {
        current.write('"');
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch == ',' && !inQuotes) {
      cells.add(current.toString().trim());
      current.clear();
    } else {
      current.write(ch);
    }
  }
  cells.add(current.toString().trim());
  return cells;
}

class _SheetPreview extends StatelessWidget {
  const _SheetPreview({
    required this.sheets,
    required this.activeIndex,
    required this.onSelectSheet,
    required this.maxRows,
    this.expanded = false,
  });

  final List<_ParsedSheet> sheets;
  final int activeIndex;
  final ValueChanged<int> onSelectSheet;
  final int? maxRows;
  final bool expanded;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final sheet = sheets[activeIndex.clamp(0, sheets.length - 1)];
    final headers = sheet.rows.isNotEmpty ? sheet.rows.first : const <String>[];
    final body = sheet.rows.length > 1
        ? sheet.rows
              .skip(1)
              .take(maxRows ?? sheet.rows.length)
              .toList(growable: false)
        : const <List<String>>[];

    final table = SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: DataTable(
        headingRowHeight: 34,
        dataRowMinHeight: 30,
        dataRowMaxHeight: 36,
        horizontalMargin: 12,
        columnSpacing: 18,
        border: TableBorder.all(color: p.border, width: 0.75),
        columns: [
          for (var i = 0; i < headers.length; i++)
            DataColumn(
              label: Text(
                headers[i].isEmpty ? 'Col ${i + 1}' : headers[i],
                style: t.mono.copyWith(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: p.text,
                ),
              ),
            ),
        ],
        rows: [
          for (final row in body)
            DataRow(
              cells: [
                for (var c = 0; c < headers.length; c++)
                  DataCell(
                    Text(
                      c < row.length ? row[c] : '',
                      style: t.mono.copyWith(fontSize: 11.5),
                    ),
                  ),
              ],
            ),
        ],
      ),
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (sheets.length > 1) ...[
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (var i = 0; i < sheets.length; i++) ...[
                  if (i > 0) const SizedBox(width: 6),
                  Pressable(
                    onTap: () => onSelectSheet(i),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: i == activeIndex
                            ? p.btnPrimaryBg
                            : p.panelInsetStrong,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        sheets[i].name,
                        style: t.mono.copyWith(
                          fontSize: 11,
                          color: i == activeIndex ? p.btnPrimaryInk : p.text,
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 8),
        ],
        if (expanded)
          Expanded(child: SingleChildScrollView(child: table))
        else
          Container(
            constraints: const BoxConstraints(maxHeight: 200),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: p.border),
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: SingleChildScrollView(child: table),
            ),
          ),
      ],
    );
  }
}
