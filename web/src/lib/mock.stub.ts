import type { VigilApi } from './contract';

/**
 * Minimal build-time stub substituted for `src/lib/mock.ts` via Vite's resolve alias
 * whenever `VITE_VIGIL_MOCK` is not `'1'`, ensuring simulation fixtures are never bundled
 * into production builds.
 */
export const mockApi = null as unknown as VigilApi;
