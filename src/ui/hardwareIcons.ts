/**
 * ULTIMEDES — 全ハードウェア世代の黒板・精密製図風カスタム SVG アイコン
 * 24×24 の幾何学線画（currentColor）で、古代の手計算から現代の全コア並列までを表現する。
 */

const HARDWARE_ICON_PATHS: Record<string, string> = {
  // 古代・手計算：コンパスと定規の弧
  hand: `
    <circle cx="12" cy="5" r="1.7"/>
    <path d="M11 6.5 5.5 20M13 6.5 18.5 20"/>
    <path d="M7.5 15a8 8 0 0 0 9 0" stroke-dasharray="2 1.5"/>
  `,

  // 古代・そろばん：外枠＋梁＋珠
  abacus: `
    <rect x="3" y="4.5" width="18" height="15" rx="1.5"/>
    <line x1="3" y1="9.5" x2="21" y2="9.5"/>
    <line x1="8" y1="4.5" x2="8" y2="19.5"/>
    <line x1="12" y1="4.5" x2="12" y2="19.5"/>
    <line x1="16" y1="4.5" x2="16" y2="19.5"/>
    <circle cx="8" cy="7" r="1.3" fill="currentColor"/>
    <circle cx="12" cy="12.5" r="1.3" fill="currentColor"/>
    <circle cx="16" cy="16" r="1.3" fill="currentColor"/>
    <circle cx="8" cy="15.5" r="1.3" fill="currentColor"/>
  `,

  // 17世紀・助手と対数表：開いた数表の本
  log_tables: `
    <path d="M3.5 6a3 3 0 0 1 3-1h5.5v14.5H6.5a3 3 0 0 0-3 1z"/>
    <path d="M20.5 6a3 3 0 0 0-3-1H12v14.5h5.5a3 3 0 0 1 3 1z"/>
    <line x1="6" y1="9" x2="10" y2="9"/>
    <line x1="6" y1="12.5" x2="10" y2="12.5"/>
    <line x1="14" y1="9" x2="18" y2="9"/>
    <line x1="14" y1="12.5" x2="18" y2="12.5"/>
    <line x1="14" y1="16" x2="17" y2="16"/>
  `,

  // 1642年・パスカリーヌ：噛み合う歯車
  pascaline: `
    <circle cx="10" cy="12" r="4.2"/>
    <circle cx="10" cy="12" r="1.4" fill="currentColor"/>
    <path d="M10 5.8v1.6M10 16.6v1.6M3.8 12h1.6M14.6 12h1.6M5.6 7.6l1.1 1.1M13.3 15.3l1.1 1.1M14.4 7.6l-1.1 1.1M6.7 15.3l-1.1 1.1"/>
    <circle cx="17.8" cy="16.5" r="2.6"/>
    <path d="M17.8 12.8v1M17.8 19.2v1M14.1 16.5h1M20.5 16.5h1"/>
  `,

  // 19世紀・階差機関：縦に連なる多段カム＆円筒歯車柱
  difference_engine: `
    <line x1="7.5" y1="3.5" x2="7.5" y2="20.5"/>
    <line x1="16.5" y1="3.5" x2="16.5" y2="20.5"/>
    <rect x="4.5" y="5.5" width="6" height="3" rx="0.8"/>
    <rect x="4.5" y="10.5" width="6" height="3" rx="0.8"/>
    <rect x="4.5" y="15.5" width="6" height="3" rx="0.8"/>
    <rect x="13.5" y="8" width="6" height="3" rx="0.8"/>
    <rect x="13.5" y="13" width="6" height="3" rx="0.8"/>
    <line x1="10.5" y1="12" x2="13.5" y2="9.5"/>
    <line x1="10.5" y1="17" x2="13.5" y2="14.5"/>
  `,

  // 1940年代・リレー式計算機：電磁コイルと開閉接点
  relay: `
    <rect x="3.5" y="5" width="17" height="14" rx="1.5"/>
    <path d="M6.5 15.5c0-1.4 1.6-1.4 1.6 0s1.6 1.4 1.6 0 1.6-1.4 1.6 0"/>
    <circle cx="8" cy="9" r="1.2" fill="currentColor"/>
    <circle cx="16.5" cy="9" r="1.2" fill="currentColor"/>
    <path d="M9.2 9 15.5 6.8"/>
    <line x1="16.5" y1="10.2" x2="16.5" y2="15.5"/>
  `,

  // 1946年・ENIAC：ガラス管とフィラメントの真空管
  eniac: `
    <path d="M8 14.5V8.5a4 4 0 0 1 8 0v6z"/>
    <rect x="7" y="14.5" width="10" height="3" rx="0.8"/>
    <path d="M10.2 14.5V10.5l1.8-1.5 1.8 1.5v4"/>
    <line x1="9" y1="17.5" x2="9" y2="20.5"/>
    <line x1="12" y1="17.5" x2="12" y2="20.5"/>
    <line x1="15" y1="17.5" x2="15" y2="20.5"/>
  `,

  // 1960年・IBM 7090：メインフレームの2連磁気テープ装置
  ibm_7090: `
    <rect x="4" y="3.5" width="16" height="17" rx="1.5"/>
    <circle cx="9" cy="9.5" r="2.6"/>
    <circle cx="15" cy="9.5" r="2.6"/>
    <circle cx="9" cy="9.5" r="0.8" fill="currentColor"/>
    <circle cx="15" cy="9.5" r="0.8" fill="currentColor"/>
    <line x1="6.5" y1="14.5" x2="17.5" y2="14.5"/>
    <line x1="7.5" y1="17.2" x2="11.5" y2="17.2"/>
    <circle cx="15.8" cy="17.2" r="0.9" fill="currentColor"/>
  `,

  // 1980年代・初期パソコン：CRTモニタ＋キーボード
  early_pc: `
    <rect x="4" y="4" width="16" height="11" rx="1.5"/>
    <rect x="6.2" y="6.2" width="11.6" height="6.6" rx="0.6"/>
    <path d="M9.5 15v2.2M14.5 15v2.2"/>
    <rect x="3.5" y="17.2" width="17" height="3" rx="0.8"/>
  `,

  // 1990年代・ワークステーション：モニタ＋タワー＋高速バス
  workstation_90s: `
    <rect x="3" y="4.5" width="12" height="9.5" rx="1.2"/>
    <path d="M6.5 14v2.5M11.5 14v2.5M5 16.5h8"/>
    <rect x="16.5" y="4.5" width="4.5" height="15" rx="1"/>
    <line x1="18" y1="8" x2="19.5" y2="8"/>
    <line x1="18" y1="11" x2="19.5" y2="11"/>
    <circle cx="18.75" cy="16.2" r="0.7" fill="currentColor"/>
  `,

  // 2000年代・マルチコア PC：ピン付き CPU ダイ（2×2コア）
  multicore_2000s: `
    <rect x="6" y="6" width="12" height="12" rx="1.5"/>
    <rect x="8.5" y="8.5" width="3" height="3" rx="0.4"/>
    <rect x="12.5" y="8.5" width="3" height="3" rx="0.4"/>
    <rect x="8.5" y="12.5" width="3" height="3" rx="0.4"/>
    <rect x="12.5" y="12.5" width="3" height="3" rx="0.4"/>
    <path d="M9 3.5V6M12 3.5V6M15 3.5V6M9 18v2.5M12 18v2.5M15 18v2.5M3.5 9H6M3.5 12H6M3.5 15H6M18 9h2.5M18 12h2.5M18 15h2.5"/>
  `,

  // 2026年ラップトップ（UNLEASH）：スリムラップトップ＋稲妻
  laptop_2026: `
    <rect x="4.5" y="5" width="15" height="10.5" rx="1.4"/>
    <path d="M2.5 18.2h19l-1.5-2.7H4z"/>
    <path d="M12.6 7.4 10 10.7h2.2l-.8 2.7 2.8-3.4H12z" fill="currentColor" stroke="none"/>
  `,

  // 並列 Wasm（2コア）：並列2ノード＋双方向バス
  dual_worker: `
    <rect x="3.5" y="6.5" width="7" height="11" rx="1.4"/>
    <rect x="13.5" y="6.5" width="7" height="11" rx="1.4"/>
    <circle cx="7" cy="12" r="1.4" fill="currentColor"/>
    <circle cx="17" cy="12" r="1.4" fill="currentColor"/>
    <path d="M10.5 10h3M10.5 14h3"/>
  `,

  // クアッド並列（4コア）：4コアグリッド＋中央クロスコネクト
  quad_worker: `
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.2"/>
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.2"/>
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/>
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.2"/>
    <path d="M10.5 7h3M10.5 17h3M7 10.5v3M17 10.5v3"/>
  `,

  // 全コア上限解放（FULL CORES）：多重リング＋全コアマトリクス
  full_cores: `
    <circle cx="12" cy="12" r="8.8" stroke-dasharray="3 2"/>
    <rect x="7" y="7" width="10" height="10" rx="1.5"/>
    <circle cx="9.8" cy="9.8" r="1" fill="currentColor"/>
    <circle cx="14.2" cy="9.8" r="1" fill="currentColor"/>
    <circle cx="9.8" cy="14.2" r="1" fill="currentColor"/>
    <circle cx="14.2" cy="14.2" r="1" fill="currentColor"/>
    <path d="M12 2.2v2.3M12 19.5v2.3M2.2 12h2.3M19.5 12h2.3"/>
  `,
};

/** 指定されたハードウェア ID に対応する精密線画 SVG マークアップを返す */
export function renderHardwareIcon(id: string, className = 'hw-icon'): string {
  const body = HARDWARE_ICON_PATHS[id] ?? HARDWARE_ICON_PATHS.hand;
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
