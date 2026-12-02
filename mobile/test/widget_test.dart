import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:vigil/core/di/injection.dart';
import 'package:vigil/core/theme/app_theme.dart';
import 'package:vigil/modules/auth/bloc/auth_bloc.dart';
import 'package:vigil/modules/auth/presentation/pair_page/pair_page.dart';

/// Pumps the Pair surface directly with a real (unpaired) AuthBloc so the
/// test is independent of router preview-mode redirects.
Widget _harness({required AuthBloc authBloc}) {
  return BlocProvider<AuthBloc>.value(
    value: authBloc,
    child: MaterialApp(
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      home: const Scaffold(
        backgroundColor: Colors.transparent,
        body: PairPage(),
      ),
    ),
  );
}

void main() {
  setUpAll(() async {
    await configureDependencies(useInMemoryTokenStore: true);
  });

  tearDownAll(() async {
    await resetDependencies();
  });

  testWidgets('renders the Pair screen', (tester) async {
    final authBloc = sl<AuthBloc>();

    await tester.pumpWidget(_harness(authBloc: authBloc));
    await tester.pumpAndSettle();

    expect(find.text('Pair this device'), findsOneWidget);
    expect(find.text('Pair device'), findsOneWidget);
  });

  testWidgets('pairing code field validates short input', (tester) async {
    final authBloc = sl<AuthBloc>();

    await tester.pumpWidget(_harness(authBloc: authBloc));
    await tester.pumpAndSettle();

    // Type a too-short code and submit.
    await tester.enterText(find.byType(TextFormField).first, 'VIG-12');
    await tester.tap(find.text('Pair device'));
    await tester.pumpAndSettle();

    expect(
      find.text('Enter the full 20-character pairing code'),
      findsOneWidget,
    );
  });
}
