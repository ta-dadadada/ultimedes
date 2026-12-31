// Package engine は円周率計算の多倍長エンジン。
//
// どのアルゴリズムも、打ち切り誤差の理論上界と丸め誤差の上界から
// π を必ず挟む下限・上限を作り、その共通部分だけを確定桁とする。
// 既知の π の値とは照合しない。
package engine

import (
	"fmt"
	"strconv"
	"time"
)

// Request は計算エンジンへの入力パラメータ。
type Request struct {
	Algorithm    string
	MulMethod    string
	Step         int
	TargetDigits int
	BatchSize    int
}

// OpBreakdown は1ステップ内の多倍長演算の回数。
type OpBreakdown struct {
	AddSub int64
	Mul    int64
	Div    int64
	Sqrt   int64
}

// Result は計算エンジンからの出力結果。
type Result struct {
	Err            string
	PolygonSides   string
	LowerBound     string
	UpperBound     string
	Estimate       string
	VerifiedPrefix string
	VerifiedDigits int
	ErrorExponent  float64
	OpsUsed        float64
	Breakdown      OpBreakdown
	VisualSamples  []float64
	// ReplayTime は途中状態の復元にかかった時間。OpsUsed に含まれない仕事なので、
	// 実測 Ops/s を正しく出すには計算時間から差し引く。
	ReplayTime time.Duration
}

const defaultDigits = 16

// 作業桁数の上限。高速アルゴリズムは人為的上限を設けず NTT の厳密限界（5,000万桁）まで開放する。
var digitCaps = map[string]int{
	"archimedes":     1000,
	"leibniz":        1000,
	"euler_series":   5000,
	"machin":         50000000,
	"chudnovsky":     50000000,
	"gauss_legendre": 50000000,
}

// Compute は指定アルゴリズムで1ステップ分の実計算を実行する。
//
// OpsUsed の範囲はアルゴリズムの性質で異なる。
//   - archimedes / leibniz / euler_series: 直前のステップからの増分だけ
//   - machin / chudnovsky / gauss_legendre: 最初からの計算全体
func Compute(req Request) (res Result) {
	defer func() {
		if r := recover(); r != nil {
			archCache, seriesCache = [2]*archState{}, [2]*seriesState{}
			res = Result{Err: fmt.Sprintf("internal error: %v", r)}
		}
	}()

	if req.Algorithm == "" {
		req.Algorithm = "archimedes"
	}
	switch req.MulMethod {
	case "":
		req.MulMethod = methodSchool
	case methodSchool, methodKaratsub, methodFFT:
	default:
		return Result{Err: "unknown mulMethod: " + req.MulMethod}
	}
	digitCap, ok := digitCaps[req.Algorithm]
	if !ok {
		return Result{Err: "unknown algorithm: " + req.Algorithm}
	}
	if req.TargetDigits <= 0 {
		req.TargetDigits = defaultDigits
	}
	req.TargetDigits = min(req.TargetDigits, digitCap)
	req.Step = max(req.Step, 0)

	switch req.Algorithm {
	case "archimedes":
		return computeArchimedes(req)
	case "leibniz", "euler_series":
		return computeSeries(req)
	case "machin":
		return computeMachin(req)
	case "chudnovsky":
		return computeChudnovsky(req)
	default:
		return computeGaussLegendre(req)
	}
}

// totalTerms は累計項数 step × batch を [1, limit] に収めて返す。
func totalTerms(req Request, limit int) (n, batch int) {
	batch = min(max(req.BatchSize, 1), limit)
	step := min(max(req.Step, 1), limit)
	return int(min(int64(step)*int64(batch), int64(limit))), batch
}

// enclose は est ± margin を返す。margin は誤差の上界であること。
func enclose(est, margin num) (lo, hi num) {
	var free arith
	return free.sub(est, margin, 0), free.add(est, margin, 0)
}

// finish は厳密な上下限から文字列・確定桁・誤差指数を組み立てる。
func finish(lo, hi, est num, target int, k cost) Result {
	var free arith
	loStr, hiFloor := lo.fixed(target, false), hi.fixed(target, false)
	prefix, digits := commonDecimalPrefix(loStr, hiFloor)
	return Result{
		LowerBound:     loStr,
		UpperBound:     hi.fixed(target, true),
		Estimate:       est.fixed(target, false),
		VerifiedPrefix: prefix,
		VerifiedDigits: digits,
		ErrorExponent:  free.sub(hi, lo, 0).log10(),
		OpsUsed:        float64(k.ops),
		Breakdown:      k.breakdown(),
	}
}

// commonDecimalPrefix は下限と上限の先頭一致部分と小数点以下の確定桁数を返す。
func commonDecimalPrefix(a, b string) (string, int) {
	n := min(len(a), len(b))
	i := 0
	for i < n && a[i] == b[i] {
		i++
	}
	prefix := a[:i]
	if i > 0 && prefix[i-1] == '.' {
		prefix = prefix[:i-1]
	}
	digits := 0
	if len(prefix) >= 2 && prefix[1] == '.' {
		digits = len(prefix) - 2
	}
	return prefix, digits
}

// polygonSides は辺数 6·2^k の表示用文字列を返す。
func polygonSides(k int) string {
	if k <= 40 {
		return strconv.FormatInt(6<<k, 10)
	}
	return fmt.Sprintf("2^%d * 6", k)
}
