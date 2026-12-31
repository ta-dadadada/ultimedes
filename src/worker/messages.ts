import type { WasmComputeRequest, WasmComputeResponse } from '../types';

export type WorkerInMessage =
  | { id: number; type: 'init'; baseUrl: string }
  | { id: number; type: 'compute'; payload: WasmComputeRequest };

export type WorkerOutMessage =
  | { id: number; type: 'ready' }
  | { id: number; type: 'result'; payload: WasmComputeResponse }
  | { id: number; type: 'error'; error: string };
