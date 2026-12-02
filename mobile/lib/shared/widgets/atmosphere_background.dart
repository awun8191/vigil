import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../core/theme/kite_theme.dart';

/// The living atmospheric backdrop (`tokens.css` `body` + `AmbientBackground.tsx`).
///
/// Rendered once inside a [RepaintBoundary] without an idle frame ticker so
/// scrolling, typing, and transitions stay locked at native 60/120fps without
/// forcing per-frame sky/blur re-rasterization.
class AtmosphereBackground extends StatelessWidget {
  const AtmosphereBackground({super.key});

  @override
  Widget build(BuildContext context) {
    final p = context.kite;

    return ExcludeSemantics(
      child: IgnorePointer(
        child: RepaintBoundary(
          child: LayoutBuilder(
            builder: (context, constraints) {
              final w = constraints.maxWidth;
              final h = constraints.maxHeight;
              return Stack(
                fit: StackFit.expand,
                children: [
                  // 1. Base vertical sky gradient.
                  DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        stops: const [0, 0.36, 0.76, 1],
                        colors: [p.bgFrom, p.bgMid, p.bgTo, p.bgTo],
                      ),
                    ),
                  ),

                  // 2. Canonical CSS `body` radial light sources.
                  CustomPaint(
                    isComplex: true,
                    willChange: false,
                    painter: _CanvasLightsPainter(
                      bgFrom: p.bgFrom,
                      bgTo: p.bgTo,
                      cloud1: p.cloud1,
                      cloud2: p.cloud2,
                    ),
                  ),

                  // 3. Static soft atmospheric cloud blooms.
                  _Cloud(
                    rect: Rect.fromLTWH(
                      -0.25 * w,
                      -0.30 * h,
                      1.10 * w,
                      0.95 * h,
                    ),
                    color: p.cloud1,
                  ),
                  _Cloud(
                    rect: Rect.fromLTWH(
                      0.05 * w,
                      0.08 * h,
                      1.05 * w,
                      0.90 * h,
                    ),
                    color: p.cloud2,
                  ),
                  _Cloud(
                    rect: Rect.fromLTWH(
                      0.05 * w,
                      0.32 * h,
                      1.10 * w,
                      0.90 * h,
                    ),
                    color: p.cloud3,
                  ),

                  // 4. Atmospheric depth overlay (opacity 0.40, matching CSS).
                  Opacity(
                    opacity: 0.40,
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: RadialGradient(
                          radius: 0.90,
                          colors: [Colors.transparent, p.horizon],
                          stops: const [0.40, 1.0],
                        ),
                      ),
                    ),
                  ),

                  // 5. Cached photographic grain.
                  CustomPaint(
                    isComplex: true,
                    willChange: false,
                    painter: _GrainPainter(
                      opacity: p.grainOpacity,
                      light: !p.isDark,
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

/// Paints the three radial light sources from `tokens.css` `body`.
class _CanvasLightsPainter extends CustomPainter {
  const _CanvasLightsPainter({
    required this.bgFrom,
    required this.bgTo,
    required this.cloud1,
    required this.cloud2,
  });

  final Color bgFrom;
  final Color bgTo;
  final Color cloud1;
  final Color cloud2;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;

    void drawEllipseLight({
      required Offset center,
      required double rx,
      required double ry,
      required List<Color> colors,
      required List<double> stops,
    }) {
      canvas.save();
      canvas.translate(center.dx, center.dy);
      canvas.scale(rx, ry);
      final paint = Paint()
        ..shader = ui.Gradient.radial(
          Offset.zero,
          1.0,
          colors,
          stops,
        );
      canvas.drawCircle(Offset.zero, 1.0, paint);
      canvas.restore();
    }

    drawEllipseLight(
      center: Offset(size.width * 0.18, size.height * 0.08),
      rx: size.width * 0.72,
      ry: size.height * 0.40,
      colors: [bgFrom, bgFrom.withValues(alpha: 0)],
      stops: const [0.0, 0.70],
    );

    drawEllipseLight(
      center: Offset(size.width * 0.82, size.height * 0.62),
      rx: size.width * 0.75,
      ry: size.height * 0.48,
      colors: [cloud1, cloud2, cloud2.withValues(alpha: 0)],
      stops: const [0.0, 0.48, 0.78],
    );

    drawEllipseLight(
      center: Offset(size.width * 0.24, size.height * 0.88),
      rx: size.width * 0.72,
      ry: size.height * 0.42,
      colors: [bgTo.withValues(alpha: 0.65), bgTo.withValues(alpha: 0)],
      stops: const [0.0, 0.70],
    );
  }

  @override
  bool shouldRepaint(_CanvasLightsPainter oldDelegate) =>
      oldDelegate.bgFrom != bgFrom ||
      oldDelegate.bgTo != bgTo ||
      oldDelegate.cloud1 != cloud1 ||
      oldDelegate.cloud2 != cloud2;
}

class _Cloud extends StatelessWidget {
  const _Cloud({required this.rect, required this.color});

  final Rect rect;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final alpha = color.a;
    return Positioned.fromRect(
      rect: rect,
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: RadialGradient(
            radius: 0.5,
            colors: [
              color,
              color.withValues(alpha: alpha * 0.62),
              color.withValues(alpha: alpha * 0.22),
              color.withValues(alpha: 0),
            ],
            stops: const [0.0, 0.35, 0.68, 1.0],
          ),
        ),
      ),
    );
  }
}

/// Top gradient scrim (`.top-fade`) keeping floating top chrome legible
/// while scrollable content glides underneath.
class TopFadeScrim extends StatelessWidget {
  const TopFadeScrim({super.key, this.height = 112});

  final double height;

  @override
  Widget build(BuildContext context) {
    final bgFrom = context.kite.bgFrom;
    return IgnorePointer(
      child: SizedBox(
        height: height,
        width: double.infinity,
        child: DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              stops: const [0.0, 0.34, 0.64, 1.0],
              colors: [
                bgFrom,
                bgFrom,
                bgFrom.withValues(alpha: 0.58),
                bgFrom.withValues(alpha: 0),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Static seeded grain cached in a [ui.Picture] per size/palette so repaints
/// cost a single picture replay rather than thousands of `drawRect` calls.
class _GrainPainter extends CustomPainter {
  _GrainPainter({required this.opacity, required this.light});

  final double opacity;
  final bool light;

  ui.Picture? _cachedPicture;
  Size? _cachedSize;
  double? _cachedOpacity;
  bool? _cachedLight;

  ui.Picture _record(Size size) {
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    final random = math.Random(4207);
    final paint = Paint()
      ..color = (light ? Colors.black : Colors.white).withValues(
        alpha: opacity,
      )
      ..blendMode = BlendMode.overlay;
    final count = (size.width * size.height / 1100).clamp(500, 1400).toInt();
    for (var i = 0; i < count; i++) {
      final dx = random.nextDouble() * size.width;
      final dy = random.nextDouble() * size.height;
      canvas.drawRect(Rect.fromLTWH(dx, dy, 1, 1), paint);
    }
    return recorder.endRecording();
  }

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    if (_cachedPicture == null ||
        _cachedSize != size ||
        _cachedOpacity != opacity ||
        _cachedLight != light) {
      _cachedPicture?.dispose();
      _cachedPicture = _record(size);
      _cachedSize = size;
      _cachedOpacity = opacity;
      _cachedLight = light;
    }
    canvas.drawPicture(_cachedPicture!);
  }

  @override
  bool shouldRepaint(_GrainPainter oldDelegate) =>
      oldDelegate.opacity != opacity || oldDelegate.light != light;
}
