import type { WasmComputeResponse } from '../types';
import type { WorkerInMessage, WorkerOutMessage } from './messages';

/**
 * Go Wasm (public/pi.wasm) を Web Worker スレッド内で実行するためのブリッジ。
 * UIスレッド(60fps Canvas)を一切ブロックせずに本物のCPU計算を実行する。
 */

declare global {
  // public/wasm_exec.js が定義する Go ランタイムクラス
  class Go {
    importObject: WebAssembly.Imports;
    run(instance: WebAssembly.Instance): Promise<void>;
  }
  function __ultimedesCompute(reqJson: string): string;
  var __ultimedesReady: boolean | undefined;
}

let wasmLoaded = false;
async function initWasm(baseUrl: string): Promise<void> {
  if (wasmLoaded) return;

  const wasmExecUrl = new URL('wasm_exec.js', baseUrl).href;
  const wasmBinaryUrl = new URL('pi.wasm', baseUrl).href;

  // Go ランタイムは globalThis にクラスを登録する。
  await import(/* @vite-ignore */ wasmExecUrl);

  const go = new Go();
  const wasmResponse = await fetch(wasmBinaryUrl);
  if (!wasmResponse.ok) {
    throw new Error(`Failed to load pi.wasm (${wasmResponse.status})`);
  }

  let instance: WebAssembly.Instance;
  if ('instantiateStreaming' in WebAssembly) {
    try {
      const instantiated = await WebAssembly.instantiateStreaming(wasmResponse.clone(), go.importObject);
      instance = instantiated.instance;
    } catch {
      const buf = await wasmResponse.arrayBuffer();
      const instantiated = await WebAssembly.instantiate(buf, go.importObject);
      instance = instantiated.instance;
    }
  } else {
    const buf = await wasmResponse.arrayBuffer();
    const instantiated = await WebAssembly.instantiate(buf, go.importObject);
    instance = instantiated.instance;
  }

  // Go の main() は select {} で常駐するため await しない
  void go.run(instance);

  // __ultimedesReady が立つまで短時間待機
  const started = performance.now();
  while (!globalThis.__ultimedesReady) {
    if (performance.now() - started > 5000) {
      throw new Error('Go Wasm runtime initialization timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  wasmLoaded = true;
}

self.onmessage = async (event: MessageEvent<WorkerInMessage>) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') {
      await initWasm(msg.baseUrl);
      const out: WorkerOutMessage = { id: msg.id, type: 'ready' };
      self.postMessage(out);
      return;
    }

    if (msg.type === 'compute') {
      if (!wasmLoaded) throw new Error('Go Wasm が初期化されていません');
      const raw = globalThis.__ultimedesCompute(JSON.stringify(msg.payload));
      const parsed = JSON.parse(raw) as WasmComputeResponse;
      const out: WorkerOutMessage = { id: msg.id, type: 'result', payload: parsed };
      self.postMessage(out);
    }
  } catch (err) {
    const out: WorkerOutMessage = {
      id: msg.id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(out);
  }
};
