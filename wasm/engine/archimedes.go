package engine

import "time"

// archState は正 6·2^k 角形の状態。円の直径を 1 とした周長そのものを持つ。
type archState struct {
	method string
	prec   int
	k      int
	outer  num // 外接多角形の周長（上限側）
	inner  num // 内接多角形の周長（下限側）
	step   cost
}

// archCache は直近の状態と、その1ステップ前。同じステップを再要求されたときも
// 1ステップぶんを実際に計算し直せるよう、2世代を残す。
var archCache [2]*archState

// computeArchimedes は辺数を倍々にして π を挟み撃ちにする。
//
//	外接 a' = 2ab/(a+b)（調和平均）, 内接 b' = √(a'·b)（幾何平均）
//
// 引き算がないので桁落ちせず、相対誤差は1ステップにつき高々 4u（u = 10^(1-prec)）
// しか増えない（調和平均も幾何平均も、入力の相対誤差を拡大しない）。
func computeArchimedes(req Request) Result {
	target := req.TargetDigits
	// 1ステップで約 0.6 桁進むので、これ以降は作業精度で頭打ちになる
	k := min(req.Step, target*5/3+10)
	prec := target + 4 + limbLen(uint32(k+2))
	c := &arith{method: req.MulMethod}

	start := time.Now()
	var before, s *archState
	for _, cand := range archCache {
		if cand != nil && cand.method == c.method && cand.prec == prec && cand.k < k && (s == nil || cand.k > s.k) {
			s = cand
		}
	}
	if s == nil {
		r3 := c.sqrt(fromUint(3), prec)
		s = &archState{
			method: c.method, prec: prec,
			outer: c.mulSmall(r3, 2, prec),
			inner: fromUint(3),
		}
		s.step = c.cost()
	}
	var replay time.Duration
	for s.k < k {
		if s.k == k-1 {
			replay = time.Since(start)
		}
		c.reset()
		before, s = s, s.next(c)
	}
	archCache = [2]*archState{before, s}

	u := pow10Num(1 - prec)
	var free arith
	// 周長は 3.4642 未満なので、絶対誤差は 3.4642 × (4k+2)u を超えない
	margin := free.mul(fromUint(uint64(14*(k+2))), u, 0)
	lo := s.inner // 正六角形の内接周長は厳密に 3
	if k > 0 {
		lo = free.sub(lo, margin, 0)
	}
	hi := free.add(s.outer, margin, 0)
	res := finish(lo, hi, free.half(free.add(s.inner, s.outer, 0)), target, s.step)
	res.PolygonSides = polygonSides(k)
	res.ReplayTime = replay
	return res
}

func (s *archState) next(c *arith) *archState {
	p := s.prec
	prod := c.mul(s.outer, s.inner, p)
	outer := c.div(c.add(prod, prod, 0), c.add(s.outer, s.inner, p), p)
	inner := c.sqrt(c.mul(outer, s.inner, p), p)
	return &archState{s.method, p, s.k + 1, outer, inner, c.cost()}
}
