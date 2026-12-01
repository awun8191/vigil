import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { releaseIdempotencyKey } from '@/lib/idempotency';
import type {
  TaskAssignee,
  TaskCreateRequest,
  TaskItem,
  TaskUpdateRequest,
  TodayResponse,
} from '@/types';

export const TASKS_KEY = ['tasks'] as const;
export const TODAY_KEY = ['tasks', 'today'] as const;

export function useTasks(params?: { assignee?: TaskAssignee; status?: string }) {
  return useQuery<TaskItem[]>({
    queryKey: [...TASKS_KEY, params?.assignee ?? 'all', params?.status ?? 'all'],
    queryFn: () => api.listTasks(params),
  });
}

export function useToday() {
  return useQuery<TodayResponse>({
    queryKey: TODAY_KEY,
    queryFn: () => api.getToday(),
    refetchInterval: 30_000,
  });
}

export function useCreateTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, scope }: { body: TaskCreateRequest; scope: string }) =>
      api.createTask(body, scope),
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
      void queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      void queryClient.invalidateQueries({ queryKey: TODAY_KEY });
    },
  });
}

export function useUpdateTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      taskId,
      body,
      scope,
    }: {
      taskId: string;
      body: TaskUpdateRequest;
      scope: string;
    }) => api.updateTask(taskId, body, scope),
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
      void queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      void queryClient.invalidateQueries({ queryKey: TODAY_KEY });
    },
  });
}

export function useDeleteTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, scope }: { taskId: string; scope: string }) =>
      api.deleteTask(taskId, scope),
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
      void queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      void queryClient.invalidateQueries({ queryKey: TODAY_KEY });
    },
  });
}

export function useRunTaskNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, scope }: { taskId: string; scope: string }) =>
      api.runTaskNow(taskId, scope),
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
      void queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      void queryClient.invalidateQueries({ queryKey: TODAY_KEY });
    },
  });
}
