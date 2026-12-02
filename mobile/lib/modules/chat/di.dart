import 'package:get_it/get_it.dart';

import '../../core/network/api_client.dart';
import '../../core/network/sse_client.dart';
import 'bloc/chat_bloc.dart';
import 'data/repositories/chat_repository_impl.dart';
import 'data/sources/chat_remote_source.dart';
import 'repository/chat_repository.dart';

/// Registers chat module dependencies into the root container.
void registerChatDependencies(GetIt sl) {
  sl
    ..registerLazySingleton<ChatRemoteSource>(
      // SseClient is core infrastructure registered by the root injector.
      () => ChatRemoteSource(sl<ApiClient>(), sl<SseClient>()),
    )
    ..registerLazySingleton<ChatRepository>(
      () => ChatRepositoryImpl(remote: sl<ChatRemoteSource>()),
    )
    // Factory: a fresh state machine per screen mount keeps run streams
    // scoped to the visible chat.
    ..registerFactory<ChatBloc>(
      () => ChatBloc(repository: sl<ChatRepository>()),
    );
}
