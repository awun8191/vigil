import 'package:get_it/get_it.dart';

import '../../core/network/api_client.dart';
import '../../core/network/token_store.dart';
import 'bloc/auth_bloc.dart';
import 'data/sources/auth_remote_source.dart';
import 'repository/auth_repository.dart';

/// Registers auth module dependencies into the root container.
void registerAuthDependencies(GetIt sl) {
  sl
    ..registerLazySingleton<AuthRemoteSource>(
      () => AuthRemoteSource(sl<ApiClient>()),
    )
    ..registerLazySingleton<AuthRepository>(
      () => AuthRepositoryImpl(
        remote: sl<AuthRemoteSource>(),
        tokenStore: sl<TokenStore>(),
      ),
    )
    ..registerLazySingleton<AuthBloc>(
      () => AuthBloc(repository: sl<AuthRepository>()),
    );
}
