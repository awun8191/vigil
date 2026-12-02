import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/utils/format.dart';
import '../../../../../shared/widgets/kite_indicators.dart';
import '../../../../auth/bloc/auth_bloc.dart';

/// Greeting header matching `DesktopHomeView.tsx`: date kicker + serif
/// time-of-day greeting without redundant card-count copy.
class HomeHeader extends StatelessWidget {
  const HomeHeader({super.key, required this.cardCount});

  final int cardCount;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final name = context.select<AuthBloc, String>((bloc) {
      final s = bloc.state;
      return s is AuthPaired ? s.displayName : '';
    });
    final trimmed = name.trim();
    final first = (trimmed.isEmpty ||
            trimmed == 'Paired user' ||
            trimmed == 'Simulation')
        ? ''
        : trimmed.split(RegExp(r'\s+')).first;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Eyebrow(dateKicker()),
        const SizedBox(height: 8),
        Text(
          first.isEmpty
              ? timeOfDayGreeting()
              : '${timeOfDayGreeting()}, $first',
          style: t.serifGreeting,
        ),
      ],
    );
  }
}
