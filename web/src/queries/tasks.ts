import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { messagesKey, PRIMARY_SESSION_KEY } from '@/queries/chat';
import { releaseIdempotencyKey } from '@/lib/idempotency';
import type {
  AcceptRecommendationRequest,
  TaskAssignee,
  TaskCreateRequest,
  TaskItem,
  TaskRecommendation,
  TaskUpdateRequest,
  TodayResponse,
} from '@/types';

export const TASKS_KEY = ['tasks'] as const;
export const TODAY_KEY = ['tasks', 'today'] as const;
export const TASK_RECS_KEY = ['tasks', 'recommendations'] as const;

export function useTasks(params?: { assignee?: TaskAssignee; status?: string }) {
  return useQuery<TaskItem[]>({
    queryKey: [...TASKS_KEY, params?.assignee ?? 'all', params?.status ?? 'all'],
    queryFn: () => api.listTasks(params),
    refetchInterval: (query) => {
      const data = query.state.data ?? [];
      const hasActive = data.some(
        (t) => t.status === 'in_progress' || t.status === 'awaiting_approval',
      );
      return hasActive ? 2_000 : false;
    },
  });
}

export function useToday() {
  return useQuery<TodayResponse>({
    queryKey: TODAY_KEY,
    queryFn: () => api.getToday(),
    refetchInterval: (query) => {
      const items = query.state.data?.for_vigil?.items ?? [];
      const hasRunning = items.some(
        (it) => it.status === 'in_progress' || it.status === 'awaiting_approval',
      );
      return hasRunning ? 5_000 : false;
    },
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

export function useSendTaskToChat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, scope }: { taskId: string; scope: string }) =>
      api.sendTaskToChat(taskId, scope),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: PRIMARY_SESSION_KEY });
      void queryClient.invalidateQueries({ queryKey: messagesKey(res.session_id) });
      void queryClient.refetchQueries({ queryKey: messagesKey(res.session_id) });
    },
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
    },
  });
}

export function useTaskRecommendations(status: 'pending' | 'accepted' | 'dismissed' = 'pending') {
  return useQuery<TaskRecommendation[]>({
    queryKey: [...TASK_RECS_KEY, status],
    queryFn: () => api.listTaskRecommendations({ status }),
  });
}

export function useRunTaskRecommender() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (force: boolean = false) => api.runTaskRecommender(force),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: TASK_RECS_KEY });
      void queryClient.invalidateQueries({ queryKey: TODAY_KEY });
    },
  });
}

export function useAcceptTaskRecommendation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      recId,
      scope,
      body,
    }: {
      recId: string;
      scope: string;
      body?: AcceptRecommendationRequest;
    }) => api.acceptTaskRecommendation(recId, scope, body),
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
      void queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      void queryClient.invalidateQueries({ queryKey: TASK_RECS_KEY });
      void queryClient.invalidateQueries({ queryKey: TODAY_KEY });
    },
  });
}

export function useDismissTaskRecommendation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ recId, scope }: { recId: string; scope: string }) =>
      api.dismissTaskRecommendation(recId, scope),
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
      void queryClient.invalidateQueries({ queryKey: TASK_RECS_KEY });
      void queryClient.invalidateQueries({ queryKey: TODAY_KEY });
    },
  });
}
