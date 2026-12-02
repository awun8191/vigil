import 'dart:convert';

import 'package:flutter/material.dart';

import '../../core/theme/kite_tokens.dart';
import 'json_pointer.dart';

/// A2UI v0.9 recursive widget renderer.
///
/// Renders the flat adjacency list from the backend catalog
/// (`urn:vigil:a2ui:catalog:panels:v1`): a `components` map keyed by id with a
/// `root` entry, each component declaring a `type`, child `children` ids, and
/// optional value bindings resolved against `data_model` via RFC 6901
/// pointers. Structure vs. state separation means live updates arrive as
/// `data_model` patches only — this renderer never mutates layout.
class A2UiRenderer extends StatelessWidget {
  const A2UiRenderer({
    super.key,
    required this.components,
    required this.dataModel,
    this.rootId = 'root',
    this.onAction,
  });

  /// Flat component adjacency list: `{"<id>": {"type": ..., "children": [...]}}`.
  final Map<String, dynamic> components;

  /// The isolated data object bound by `{"path": "/..."}` references.
  final Map<String, dynamic> dataModel;

  final String rootId;

  /// Fired when a Button component is tapped: `(componentId, action)`.
  final void Function(String componentId, Map<String, dynamic> action)?
  onAction;

  @override
  Widget build(BuildContext context) {
    final root = components[rootId];
    if (root is! Map<String, dynamic>) {
      return const SizedBox.shrink();
    }
    return _buildNode(context, rootId, root, const <String>{});
  }

  Widget _buildNode(
    BuildContext context,
    String id,
    Map<String, dynamic> node,
    Set<String> visiting,
  ) {
    // Cycle guard: a malformed payload must not recurse forever.
    if (visiting.contains(id)) return const SizedBox.shrink();
    final nextVisiting = {...visiting, id};

    final type = node['type'] as String? ?? 'Text';
    switch (type) {
      case 'Column':
        return Column(
          crossAxisAlignment: _crossAxis(node['align']),
          mainAxisSize: MainAxisSize.min,
          children: _children(context, node, nextVisiting),
        );
      case 'Row':
        return Row(
          mainAxisAlignment: _mainAxis(node['justify']),
          crossAxisAlignment: _crossAxis(node['align']),
          mainAxisSize: MainAxisSize.min,
          children: _children(context, node, nextVisiting),
        );
      case 'Divider':
        return Padding(
          padding: const EdgeInsets.symmetric(
            vertical: KiteTokens.radiusInner / 2,
          ),
          child: const Divider(height: 1),
        );
      case 'Text':
        final text = _string(context, node['value']) ?? '';
        final styleName = node['style'] as String?;
        return Text(
          text,
          style: switch (styleName) {
            'heading' => Theme.of(context).textTheme.titleLarge,
            'caption' => Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: _muted(context)),
            'mono' => Theme.of(context).textTheme.bodyMedium?.copyWith(
              fontFamily: 'Inter',
              fontFeatures: const [],
            ),
            _ => Theme.of(context).textTheme.bodyMedium,
          },
        );
      case 'Metric':
        final label = _string(context, node['label']) ?? '';
        final value = _string(context, node['value']) ?? '—';
        final delta = node['delta'];
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (label.isNotEmpty)
                Text(
                  label,
                  style: Theme.of(context).textTheme.labelMedium
                      ?.copyWith(color: _muted(context)),
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(value, style: Theme.of(context).textTheme.headlineSmall),
                  if (delta is String && delta.isNotEmpty) ...[
                    const SizedBox(width: 6),
                    Padding(
                      padding: const EdgeInsets.only(bottom: 3),
                      child: Text(
                        delta,
                        style: Theme.of(context).textTheme.labelSmall
                            ?.copyWith(color: _muted(context)),
                      ),
                    ),
                  ],
                ],
              ),
            ],
          ),
        );
      case 'ProgressBar':
        final raw = _num(context, node['value']) ?? 0;
        final max = _num(context, node['max']) ?? 1;
        final progress = max == 0 ? 0.0 : (raw / max).clamp(0.0, 1.0);
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
            child: LinearProgressIndicator(
              value: progress,
              minHeight: 6,
              backgroundColor: _inset(context),
            ),
          ),
        );
      case 'Badge':
        final text = _string(context, node['value']) ?? '';
        final tone = node['tone'] as String?;
        final (bg, fg) = switch (tone) {
          'urgent' => (_tone(context, true), KiteDark.tagUrgentText),
          _ => (_inset(context), _muted(context)),
        };
        return Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
            border: Border.all(color: fg.withValues(alpha: 0.3)),
          ),
          child: Text(
            text,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(color: fg),
          ),
        );
      case 'KeyValueList':
        final entries = node['entries'];
        if (entries is! List) return const SizedBox.shrink();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final entry in entries)
              if (entry is Map)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 3),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Flexible(
                        child: Text(
                          '${entry['key'] ?? ''}',
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(color: _muted(context)),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Flexible(
                        child: Text(
                          '${entry['value'] ?? '—'}',
                          textAlign: TextAlign.end,
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ),
                    ],
                  ),
                ),
          ],
        );
      case 'CheckList':
        final items = node['items'];
        if (items is! List) return const SizedBox.shrink();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final item in items)
              if (item is Map)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2),
                  child: Row(
                    children: [
                      Icon(
                        item['done'] == true
                            ? Icons.check_circle
                            : Icons.radio_button_unchecked,
                        size: 16,
                        color: item['done'] == true
                            ? Theme.of(context).colorScheme.primary
                            : _muted(context),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '${item['label'] ?? ''}',
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ),
                    ],
                  ),
                ),
          ],
        );
      case 'DataTable':
        return _dataTable(context, node, nextVisiting);
      case 'Sparkline':
        return _sparkline(context, node);
      case 'Button':
        final label =
            _string(context, node['label']) ??
            _string(context, node['value']) ??
            '';
        final variant = node['variant'] as String?;
        final action = node['action'];
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: SizedBox(
            width: double.infinity,
            child: variant == 'secondary'
                ? OutlinedButton(
                    onPressed: action is Map<String, dynamic>
                        ? () => onAction?.call(id, action)
                        : null,
                    child: Text(label),
                  )
                : ElevatedButton(
                    onPressed: action is Map<String, dynamic>
                        ? () => onAction?.call(id, action)
                        : null,
                    child: Text(label),
                  ),
          ),
        );
      default:
        // Unknown component: render children if any, else nothing. Forward
        // compatibility matters — newer catalogs must not crash old clients.
        final kids = _children(context, node, nextVisiting);
        if (kids.isEmpty) return const SizedBox.shrink();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: kids,
        );
    }
  }

  List<Widget> _children(
    BuildContext context,
    Map<String, dynamic> node,
    Set<String> visiting,
  ) {
    final ids = node['children'];
    if (ids is! List) return const [];
    final out = <Widget>[];
    for (final childId in ids) {
      if (childId is! String) continue;
      final child = components[childId];
      if (child is! Map<String, dynamic>) continue;
      out.add(_buildNode(context, childId, child, visiting));
    }
    return out;
  }

  Widget _dataTable(
    BuildContext context,
    Map<String, dynamic> node,
    Set<String> visiting,
  ) {
    final columns = node['columns'];
    final rows = node['rows'];
    if (columns is! List || rows is! List) return const SizedBox.shrink();
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: DataTable(
        columns: [
          for (final col in columns)
            DataColumn(
              label: Text(
                '$col',
                style: Theme.of(context).textTheme.labelMedium,
              ),
            ),
        ],
        rows: [
          for (final row in rows)
            if (row is List)
              DataRow(
                cells: [
                  for (final cell in row)
                    DataCell(
                      Text(
                        '$cell',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                ],
              ),
        ],
      ),
    );
  }

  Widget _sparkline(BuildContext context, Map<String, dynamic> node) {
    final values = node['values'];
    if (values is! List || values.length < 2) {
      return const SizedBox(height: 32);
    }
    final points = values
        .whereType<num>()
        .map((v) => v.toDouble())
        .toList(growable: false);
    if (points.length < 2) return const SizedBox(height: 32);
    return SizedBox(
      height: 32,
      width: double.infinity,
      child: CustomPaint(
        painter: _SparklinePainter(
          points,
          color: Theme.of(context).colorScheme.primary,
        ),
      ),
    );
  }

  // --- Binding helpers ----------------------------------------------------

  Object? _bound(Object? value) {
    if (value is Map<String, dynamic> && value.containsKey('path')) {
      final path = value['path'];
      if (path is String) return resolveValue(path);
    }
    return value;
  }

  /// Public for tests and panel shells that resolve a binding directly.
  Object? resolveValue(String pointer) =>
      JsonPointer.resolve(dataModel, pointer);

  String? _string(BuildContext context, Object? value) {
    final bound = _bound(value);
    if (bound == null) return null;
    if (bound is String) return bound;
    if (bound is num || bound is bool) return '$bound';
    return jsonish(bound);
  }

  double? _num(BuildContext context, Object? value) {
    final bound = _bound(value);
    if (bound is num) return bound.toDouble();
    if (bound is String) return double.tryParse(bound);
    return null;
  }

  static String jsonish(Object value) {
    if (value is String) return value;
    try {
      return const JsonEncoder.withIndent('  ').convert(value);
    } catch (_) {
      return '$value';
    }
  }

  static CrossAxisAlignment _crossAxis(Object? align) => switch (align) {
    'center' => CrossAxisAlignment.center,
    'end' => CrossAxisAlignment.end,
    'stretch' => CrossAxisAlignment.stretch,
    _ => CrossAxisAlignment.start,
  };

  static MainAxisAlignment _mainAxis(Object? justify) => switch (justify) {
    'center' => MainAxisAlignment.center,
    'end' => MainAxisAlignment.end,
    'spaceBetween' => MainAxisAlignment.spaceBetween,
    'spaceAround' => MainAxisAlignment.spaceAround,
    'spaceEvenly' => MainAxisAlignment.spaceEvenly,
    _ => MainAxisAlignment.start,
  };

  Color _muted(BuildContext context) =>
      Theme.of(context).textTheme.bodySmall?.color ??
      Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.6);

  Color _inset(BuildContext context) =>
      Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.08);

  Color _tone(BuildContext context, bool urgent) => urgent
      ? KiteTokens.signalVermilion
      : Theme.of(context).colorScheme.primary;
}

class _SparklinePainter extends CustomPainter {
  _SparklinePainter(this.points, {required this.color});

  final List<double> points;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final minV = points.reduce((a, b) => a < b ? a : b);
    final maxV = points.reduce((a, b) => a > b ? a : b);
    final span = (maxV - minV) == 0 ? 1.0 : (maxV - minV);
    final step = size.width / (points.length - 1);

    final path = Path();
    for (var i = 0; i < points.length; i++) {
      final x = i * step;
      final y = size.height - ((points[i] - minV) / span) * size.height;
      if (i == 0) {
        path.moveTo(x, y);
      } else {
        path.lineTo(x, y);
      }
    }

    canvas.drawPath(
      path,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );
  }

  @override
  bool shouldRepaint(_SparklinePainter oldDelegate) =>
      oldDelegate.points != points || oldDelegate.color != color;
}
