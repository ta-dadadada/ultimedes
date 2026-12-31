package main

// ComputeRequest は JS(Worker) から Go Wasm へ渡す1ステップ計算リクエストの契約。
// src/types.ts の WasmComputeRequest とフィールド名を完全一致させること。
type ComputeRequest struct {
	// Algorithm は実行する円周率計算アルゴリズム識別子
	// "archimedes" | "leibniz" | "euler_series" | "machin" | "chudnovsky" | "gauss_legendre"
	Algorithm string `json:"algorithm"`

	// MulMethod は多倍長乗算の方式
	// "schoolbook" | "karatsuba" | "fft"
	MulMethod string `json:"mulMethod"`

	// Step は現在要求するステップ番号（アルゴリズムごとに意味が異なる）
	// archimedes: 分割回数 k (辺数 n = 6 * 2^k)
	// series系: 累計項数またはバッチ番号
	// gauss_legendre: 反復回数 (1, 2, 3, ...)
	Step int `json:"step"`

	// TargetDigits は内部計算に使用する作業精度（十進桁数）
	TargetDigits int `json:"targetDigits"`

	// BatchSize は級数系で1リクエストあたりに進める項数（省略時は1）
	BatchSize int `json:"batchSize,omitempty"`
}

// OpBreakdown は1ステップ内で消費した基本演算の内訳（UIの黒板表示用）。
type OpBreakdown struct {
	AddSub int64 `json:"addSub"`
	Mul    int64 `json:"mul"`
	Div    int64 `json:"div"`
	Sqrt   int64 `json:"sqrt"`
}

// ComputeResponse は Go Wasm から JS(Worker) へ返す計算結果の契約。
// src/types.ts の WasmComputeResponse とフィールド名を完全一致させること。
type ComputeResponse struct {
	OK             bool        `json:"ok"`
	Error          string      `json:"error,omitempty"`
	Algorithm      string      `json:"algorithm"`
	MulMethod      string      `json:"mulMethod"`
	Step           int         `json:"step"`
	PolygonSides   string      `json:"polygonSides,omitempty"` // 例: "196608" や "2^62 * 6"
	LowerBound     string      `json:"lowerBound"`             // 例: "3.14103195..."
	UpperBound     string      `json:"upperBound"`             // 例: "3.14187304..."
	Estimate       string      `json:"estimate"`               // 代表推定値
	VerifiedPrefix string      `json:"verifiedPrefix"`         // 確定した文字列 例: "3.14159"
	VerifiedDigits int         `json:"verifiedDigits"`         // 小数点以下の確定桁数
	ErrorExponent  float64     `json:"errorExponent"`          // log10(誤差) 例: -5.4
	OpsUsed        float64     `json:"opsUsed"`                // 1桁加減算換算の基本演算総数
	Breakdown      OpBreakdown `json:"breakdown"`              // 演算種別ごとの回数
	ComputeTimeMs  float64     `json:"computeTimeMs"`          // Wasm側の実CPU計算時間(ms)
	// ビジュアル演出用の補助値（級数の振動履歴やAGMのa_n, b_nなど）
	VisualSamples []float64 `json:"visualSamples,omitempty"`
}
