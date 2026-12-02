import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vigil/core/theme/app_theme.dart';
import 'package:vigil/modules/auth/presentation/pair_page/widgets/pairing_code_field.dart';

void main() {
  testWidgets('accepts the current 20-character pairing code', (tester) async {
    final controller = TextEditingController();
    final formKey = GlobalKey<FormState>();
    const code = 'VIG-EF93A32B593DFFFE';

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.dark,
        home: Scaffold(
          body: Form(
            key: formKey,
            child: PairingCodeField(controller: controller),
          ),
        ),
      ),
    );

    await tester.enterText(find.byType(TextFormField), code);

    expect(controller.text, code);
    expect(formKey.currentState!.validate(), isTrue);

    controller.dispose();
  });
}
