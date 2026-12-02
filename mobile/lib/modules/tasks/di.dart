import 'package:get_it/get_it.dart';

import '../../core/network/api_client.dart';
import 'bloc/tasks_bloc.dart';
import 'bloc/today_bloc.dart';
import 'data/repositories/tasks_repository_impl.dart';
import 'data/sources/tasks_remote_source.dart';
import 'repository/tasks_repository.dart';

/// Registers tasks workspace dependencies into the root container.
void registerTasksDependencies(GetIt sl) {
  sl
    ..registerLazySingleton<TasksRemoteSource>(
      () => TasksRemoteSource(sl<ApiClient>()),
    )
    ..registerLazySingleton<TasksRepository>(
      () => TasksRepositoryImpl(sl<TasksRemoteSource>()),
    )
    ..registerFactory<TasksBloc>(
      () => TasksBloc(repository: sl<TasksRepository>()),
    )
    ..registerFactory<TodayBloc>(
      () => TodayBloc(repository: sl<TasksRepository>()),
    );
}
