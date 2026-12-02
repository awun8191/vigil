import 'package:get_it/get_it.dart';

import '../../core/network/api_client.dart';
import 'bloc/cards_bloc.dart';
import 'data/repositories/cards_repository_impl.dart';
import 'data/sources/cards_remote_source.dart';
import 'repository/cards_repository.dart';

/// Registers cards (Home feed) dependencies into the root container.
void registerCardsDependencies(GetIt sl) {
  sl
    ..registerLazySingleton<CardsRemoteSource>(
      () => CardsRemoteSource(sl<ApiClient>()),
    )
    ..registerLazySingleton<CardsRepository>(
      () => CardsRepositoryImpl(sl<CardsRemoteSource>()),
    )
    ..registerFactory<CardsBloc>(
      () => CardsBloc(repository: sl<CardsRepository>()),
    );
}
