package engine

import "time"

const (
	leibnizMaxTerms = 1000000
	maxSamples      = 48
	seriesGuard     = 8
)

// seriesState は項を順に足していく級数の途中状態。
type seriesState struct {
	alg    string
	method string
	prec   int
	n      int // 足し終えた項数
	sum    num
	prev   num // 1項前の部分和
	term   num // 最後に足した項
	hist   []float64
}

// seriesCache は直近のバッチの開始時点と終了時点。
var seriesCache [2]*seriesState

// computeSeries はライプニッツ級数とそのオイラー変換を計算する。
//
//	leibniz      : π = Σ (-1)^k 4/(2k+1)
//	euler_series : π = Σ t_k,  t_0 = 2,  t_k = t_(k-1)·k/(2k+1)
//
// 項ごとに小さな整数の乗除しか現れないため、乗算方式を変えても Ops は変わらない。
func computeSeries(req Request) Result {
	target := req.TargetDigits
	prec := target + seriesGuard
	limit := leibnizMaxTerms
	if req.Algorithm == "euler_series" {
		limit = prec*10/3 + 10 // 1項で約 0.301 桁進む
	}
	n, batch := totalTerms(req, limit)
	c := &arith{method: req.MulMethod}

	start := time.Now()
	from := max(0, n-batch) // 今回のバッチの開始位置
	begin := seriesState{alg: req.Algorithm, method: c.method, prec: prec}
	for _, cand := range seriesCache {
		if cand != nil && cand.alg == begin.alg && cand.method == begin.method &&
			cand.prec == prec && cand.n <= from && cand.n >= begin.n {
			begin = *cand
		}
	}
	begin.advance(c, from)
	replay := time.Since(start)
	c.reset()
	s := begin
	s.advance(c, n)
	seriesCache = [2]*seriesState{&begin, &s}

	// 丸め誤差は1項につき高々 4u × 4。部分和が必ず π を挟むことを使う
	var free arith
	margin := free.mul(fromUint(uint64(16*(n+1))), pow10Num(1-prec), 0)
	lo, hi := s.sum, s.sum
	if s.alg == "leibniz" {
		// 交代級数：隣り合う部分和が π を挟む
		if cmpAbs(s.prev, s.sum) < 0 {
			lo = s.prev
		} else {
			hi = s.prev
		}
	} else {
		// 正項級数で公比が 1/2 未満：残りの総和は最後の項より小さい
		hi = free.add(s.sum, s.term, 0)
	}
	lo, hi = free.sub(lo, margin, 0), free.add(hi, margin, 0)
	res := finish(lo, hi, free.half(free.add(lo, hi, 0)), target, c.cost())
	res.VisualSamples = pickSamples(s.hist)
	res.ReplayTime = replay
	return res
}

func (s *seriesState) advance(c *arith, n int) {
	p := s.prec
	for ; s.n < n; s.n++ {
		k := uint32(s.n)
		s.prev = s.sum
		switch {
		case s.alg == "leibniz":
			s.term = c.divSmall(fromUint(4), 2*k+1, p)
			if k%2 == 1 {
				s.term = s.term.negate()
			}
		case k == 0:
			s.term = fromUint(2)
		default:
			s.term = c.divSmall(c.mulSmall(s.term, k, p), 2*k+1, p)
		}
		s.sum = c.add(s.sum, s.term, p)
		s.hist = append(s.hist, s.sum.float())
	}
}

// pickSamples は部分和の履歴を描画用に間引く。
// 先頭16点は連続、以降は奇数間隔で広げる。奇数間隔なら π の上下が必ず入れ替わり、
// 振動と、振幅が狭まっていく様子の両方が残る。
func pickSamples(hist []float64) []float64 {
	var out []float64
	gap := 1.0
	for i := 0; i < len(hist) && len(out) < maxSamples; {
		out = append(out, hist[i])
		if len(out) >= 16 {
			gap *= 1.45
		}
		i += int(gap) | 1
	}
	return out
}
