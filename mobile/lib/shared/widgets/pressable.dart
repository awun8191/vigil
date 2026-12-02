import 'package:flutter/material.dart';

/// Spring curve mirroring CSS `--ease-spring` for snappy tactile motion.
const Curve kiteSpringCurve = Cubic(0.22, 1.0, 0.36, 1.0);

/// Universal press feedback: a spring-eased scale on tap, disabled when the
/// platform asks for reduced motion.
class Pressable extends StatefulWidget {
  const Pressable({
    super.key,
    required this.child,
    this.onTap,
    this.onLongPress,
    this.scale = 0.96,
    this.semanticsLabel,
    this.behavior = HitTestBehavior.opaque,
  });

  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final double scale;
  final String? semanticsLabel;
  final HitTestBehavior behavior;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> {
  bool _down = false;

  bool get _enabled => widget.onTap != null || widget.onLongPress != null;

  @override
  Widget build(BuildContext context) {
    final reduce = MediaQuery.of(context).disableAnimations;
    final duration = reduce
        ? Duration.zero
        : const Duration(milliseconds: 140);

    return Semantics(
      button: _enabled,
      label: widget.semanticsLabel,
      child: GestureDetector(
        behavior: widget.behavior,
        onTap: widget.onTap,
        onLongPress: widget.onLongPress,
        onTapDown: _enabled ? (_) => setState(() => _down = true) : null,
        onTapUp: _enabled ? (_) => setState(() => _down = false) : null,
        onTapCancel: _enabled ? () => setState(() => _down = false) : null,
        child: AnimatedScale(
          scale: _down ? widget.scale : 1,
          duration: duration,
          curve: kiteSpringCurve,
          child: widget.child,
        ),
      ),
    );
  }
}
