//go:build js && wasm

package main

import (
	"encoding/json"
	"syscall/js"
	"time"

	"github.com/ta-dadadada/ultimedes/wasm/engine"
)

func computeBridge(_ js.Value, args []js.Value) any {
	if len(args) < 1 {
		out, _ := json.Marshal(ComputeResponse{
			OK:    false,
			Error: "missing request JSON argument",
		})
		return string(out)
	}

	var req ComputeRequest
	if err := json.Unmarshal([]byte(args[0].String()), &req); err != nil {
		out, _ := json.Marshal(ComputeResponse{
			OK:    false,
			Error: "invalid request JSON: " + err.Error(),
		})
		return string(out)
	}

	start := time.Now()
	res := engine.Compute(engine.Request{
		Algorithm:    req.Algorithm,
		MulMethod:    req.MulMethod,
		Step:         req.Step,
		TargetDigits: req.TargetDigits,
		BatchSize:    req.BatchSize,
	})
	// 途中状態の復元は OpsUsed に含まれないので、実測 Ops/s が狂わないよう時間からも除く
	elapsedMs := float64((time.Since(start) - res.ReplayTime).Nanoseconds()) / 1e6

	resp := ComputeResponse{
		OK:             res.Err == "",
		Error:          res.Err,
		Algorithm:      req.Algorithm,
		MulMethod:      req.MulMethod,
		Step:           req.Step,
		PolygonSides:   res.PolygonSides,
		LowerBound:     res.LowerBound,
		UpperBound:     res.UpperBound,
		Estimate:       res.Estimate,
		VerifiedPrefix: res.VerifiedPrefix,
		VerifiedDigits: res.VerifiedDigits,
		ErrorExponent:  res.ErrorExponent,
		OpsUsed:        res.OpsUsed,
		Breakdown: OpBreakdown{
			AddSub: res.Breakdown.AddSub,
			Mul:    res.Breakdown.Mul,
			Div:    res.Breakdown.Div,
			Sqrt:   res.Breakdown.Sqrt,
		},
		ComputeTimeMs: elapsedMs,
		VisualSamples: res.VisualSamples,
	}

	out, err := json.Marshal(resp)
	if err != nil {
		fallback, _ := json.Marshal(ComputeResponse{
			OK:    false,
			Error: "failed to marshal response: " + err.Error(),
		})
		return string(fallback)
	}
	return string(out)
}

func main() {
	// Worker のグローバル空間に計算エントリポイントを公開して常駐する
	js.Global().Set("__ultimedesCompute", js.FuncOf(computeBridge))
	js.Global().Set("__ultimedesReady", js.ValueOf(true))

	// プロセスを終了させずに待機
	select {}
}
