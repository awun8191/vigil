import 'package:get_it/get_it.dart';

import '../../core/network/api_client.dart';
import 'data/settings_repository.dart';

/// Settings module dependencies (memory, connectors, usage, skills, security).
void registerSettingsDependencies(GetIt sl) {
  sl.registerLazySingleton<SettingsRepository>(
    () => SettingsRepository(sl<ApiClient>()),
  );
}
