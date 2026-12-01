import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { releaseIdempotencyKey } from '@/lib/idempotency';
import type { ErrataCreateRequest, ErrataEntry } from '@/types';

export const ERRATA_KEY = ['errata'] as const;

export function useErrataList(params?: { unresolved_only?: boolean; days?: number }) {
  return useQuery<ErrataEntry[]>({
    queryKey: [...ERRATA_KEY, params?.unresolved_only ?? false, params?.days ?? 'all'],
    queryFn: () => api.listErrata(params),
  });
}

export function useCreateErrata() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, scope }: { body: ErrataCreateRequest; scope: string }) =>
      api.createErrata(body, scope),
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
      void queryClient.invalidateQueries({ queryKey: ERRATA_KEY });
    },
  });
}

export function useResolveErrata() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ errataId, scope }: { errataId: string; scope: string }) =>
      api.resolveErrata(errataId, scope),
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
      void queryClient.invalidateQueries({ queryKey: ERRATA_KEY });
    },
  });
}
