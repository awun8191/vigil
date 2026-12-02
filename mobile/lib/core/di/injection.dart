import 'package:get_it/get_it.dart';

import '../network/api_client.dart';
import '../network/sse_client.dart';
import '../network/token_store.dart';
import '../router/chat_intent.dart';
import '../../modules/auth/di.dart';
import '../../modules/cards/di.dart';
import '../../modules/chat/di.dart';
import '../../modules/settings/di.dart';
import '../../modules/tasks/di.dart';
import '../../modules/voice/di.dart';
import '../../modules/widgets/di.dart';

/// Root get_it container.
///
/// Core registers the infrastructure every module shares (HTTP, SSE,
/// storage); then each module's `di.dart` registers its own repository and
/// bloc factories. Modules never reach into each other's registrations —
/// cross-module needs go through `core` abstractions.
final GetIt sl = GetIt.instance;

/// Boots the container. Idempotent: safe to call again after [reset].
Future<void> configureDependencies({bool useInMemoryTokenStore = false}) async {
  if (sl.isRegistered<TokenStore>()) return;

  // --- Core infrastructure ---
  sl.registerSingleton<TokenStore>(
    useInMemoryTokenStore ? InMemoryTokenStore() : SecureTokenStore(),
  );
  sl.registerLazySingleton<ApiClient>(
    () => ApiClient(tokenStore: sl<TokenStore>()),
  );
  sl.registerLazySingleton<SseClient>(() => SseClient(sl<ApiClient>().dio));
  sl.registerLazySingleton<AppChromeCoordinator>(() => AppChromeCoordinator());

  // --- Modules (alphabetical; mirrors backend/src/modules) ---
  registerAuthDependencies(sl);
  registerCardsDependencies(sl);
  registerChatDependencies(sl);
  registerSettingsDependencies(sl);
  registerTasksDependencies(sl);
  registerVoiceDependencies(sl);
  registerWidgetsDependencies(sl);
}

/// Tears the container down (tests).
Future<void> resetDependencies() async {
  await sl.reset();
}
