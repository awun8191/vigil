import 'package:get_it/get_it.dart';

import '../../core/network/api_client.dart';
import 'data/widgets_repository.dart';

/// A2UI dashboard panel rail dependencies (widgets module).
void registerWidgetsDependencies(GetIt sl) {
  sl.registerLazySingleton<WidgetsRepository>(
    () => WidgetsRepository(sl<ApiClient>()),
  );
}
