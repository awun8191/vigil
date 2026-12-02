import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../core/theme/kite_theme.dart';
import '../../core/theme/kite_tokens.dart';

/// Functional status dot: emerald ok/completed, amber running/degraded,
/// vermilion failed/blocked, muted idle (design.md §5.8 / §11).
class StatusDot extends StatefulWidget {
  const StatusDot({super.key, required this.status, this.size = 6});

  final String status;
  final double size;

  @override
  State<StatusDot> createState() => _StatusDotState();
}

class _StatusDotState extends State<StatusDot>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1100),
  );

  bool get _active =>
      widget.status == 'in_progress' ||
      widget.status == 'running' ||
      widget.status == 'awaiting_approval';

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduce = MediaQuery.of(context).disableAnimations;
    if (_active && !reduce) {
      if (!_pulse.isAnimating) _pulse.repeat(reverse: true);
    } else {
      _pulse.stop();
      _pulse.value = 0;
    }

    final color = ContextStatusColor.of(context, widget.status);
    final dot = Container(
      width: widget.size,
      height: widget.size,
      decoration: BoxDecoration(color: color, shape: BoxShape.circle),
    );

    if (!_active || reduce) return dot;
    return AnimatedBuilder(
      animation: _pulse,
      builder: (context, child) => Opacity(
        opacity: 0.45 + 0.55 * (1 - _pulse.value),
        child: child,
      ),
      child: dot,
    );
  }
}

/// Resolves the functional colour for a status string.
class ContextStatusColor {
  const ContextStatusColor._();

  static Color of(BuildContext context, String status) {
    final p = context.kite;
    return switch (status) {
      'completed' || 'done' || 'healthy' || 'ok' || 'connected' =>
        p.signalEmerald,
      'running' || 'in_progress' || 'degraded' || 'awaiting_approval' =>
        p.signalAmber,
      'failed' || 'blocked' || 'error' => p.signalVermilion,
      _ => p.textMuted,
    };
  }
}

/// Round monochrome source badge — encodes source, never status
/// (web `SourceAvatar`).
class SourceAvatar extends StatelessWidget {
  const SourceAvatar({super.key, required this.type, this.size = 32});

  final String type;
  final double size;

  IconData get _icon => switch (type) {
    'email' => Icons.mail_outline,
    'calendar' => Icons.event_outlined,
    'chat' => Icons.chat_bubble_outline,
    'alert' => Icons.shield_outlined,
    _ => Icons.notifications_none,
  };

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: p.text.withValues(alpha: 0.10),
        border: Border.all(color: p.text.withValues(alpha: 0.14)),
      ),
      child: Icon(_icon, size: size * 0.5, color: p.text),
    );
  }
}

/// 6px rounded progress with an optional threshold tick.
class KiteProgressBar extends StatelessWidget {
  const KiteProgressBar({
    super.key,
    required this.value,
    this.color,
    this.threshold,
    this.height = 6,
  });

  final double value;
  final Color? color;
  final double? threshold;
  final double height;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final ratio = value.clamp(0.0, 1.0);
    final fill = color ?? p.text;

    return LayoutBuilder(
      builder: (context, constraints) {
        final w = constraints.maxWidth;
        return SizedBox(
          height: height,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              Container(
                height: height,
                decoration: BoxDecoration(
                  color: p.text.withValues(alpha: 0.10),
                  borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                ),
              ),
              Container(
                height: height,
                width: w * ratio,
                decoration: BoxDecoration(
                  color: fill,
                  borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                ),
              ),
              if (threshold != null)
                Positioned(
                  left: (w * threshold!.clamp(0.0, 1.0)) - 1,
                  top: 0,
                  child: Container(
                    width: 2,
                    height: height,
                    color: p.text.withValues(alpha: 0.45),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}

enum KiteTagTone { urgent, neutral, proactive }

class KiteTag extends StatelessWidget {
  const KiteTag({super.key, required this.label, this.tone = KiteTagTone.neutral});

  final String label;
  final KiteTagTone tone;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final (bg, border, fg) = switch (tone) {
      KiteTagTone.urgent => (p.tagUrgentBg, p.tagUrgentBorder, p.tagUrgentText),
      KiteTagTone.proactive => (
        p.tagProactiveBg,
        p.tagProactiveBorder,
        p.tagProactiveText,
      ),
      KiteTagTone.neutral => (
        p.tagNeutralBg,
        p.tagNeutralBorder,
        p.textSecondary,
      ),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
        border: Border.all(color: border),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontFamily: KiteType.sansFamily,
          fontSize: 10.5,
          height: 1.2,
          letterSpacing: 0.06 * 10.5,
          fontWeight: FontWeight.w600,
          color: fg,
        ),
      ),
    );
  }
}

/// Uppercase tracked kicker/eyebrow.
class Eyebrow extends StatelessWidget {
  const Eyebrow(this.label, {super.key, this.color});

  final String label;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final style = context.kiteType.eyebrow;
    return Text(
      label.toUpperCase(),
      style: color == null ? style : style.copyWith(color: color),
    );
  }
}

/// Serif section heading with an optional trailing action.
class SectionHeading extends StatelessWidget {
  const SectionHeading({
    super.key,
    required this.title,
    this.trailing,
    this.large = false,
  });

  final String title;
  final Widget? trailing;
  final bool large;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final style = large ? t.serifSection : t.title;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Expanded(
          child: Text(
            title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: style,
          ),
        ),
        if (trailing != null) ...[const SizedBox(width: 12), trailing!],
      ],
    );
  }
}

/// Three staggered thinking dots (web `.thinking-dots`).
class ThinkingDots extends StatefulWidget {
  const ThinkingDots({super.key, this.color, this.size = 4, this.gap = 3});

  final Color? color;
  final double size;
  final double gap;

  @override
  State<ThinkingDots> createState() => _ThinkingDotsState();
}

class _ThinkingDotsState extends State<ThinkingDots>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1200),
  );

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduce = MediaQuery.of(context).disableAnimations;
    if (!reduce) {
      if (!_c.isAnimating) _c.repeat();
    } else {
      _c.stop();
    }
    final color = widget.color ?? context.kite.textMuted;

    Widget dot(int i) {
      final phase = reduce ? 0.0 : (_c.value + i * 0.16) % 1.0;
      final wave = 0.5 + 0.5 * math.sin(2 * math.pi * phase);
      return Transform.translate(
        offset: Offset(0, -2 * wave),
        child: Opacity(
          opacity: 0.35 + 0.65 * wave,
          child: Container(
            width: widget.size,
            height: widget.size,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
        ),
      );
    }

    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < 3; i++) ...[
            if (i > 0) SizedBox(width: widget.gap),
            dot(i),
          ],
        ],
      ),
    );
  }
}
