package engine

import "math"

// 二分割法と AGM で使う保護桁。各演算の相対誤差は 10^(1-prec) の数倍で、
// 二分割の深さ（20段未満）や AGM の反復回数を掛けても 10^-(target+roundingGuard) に届かない。
const (
	fastGuard     = 14
	roundingGuard = 8
)

// upperPow10 は 10^x 以上の num を返す（x が float64 の指数範囲外でもよい）。
func upperPow10(x float64) num {
	e := math.Floor(x)
	m := math.Ceil(math.Pow(10, x-e)*1000) + 1 // 仮数を千分率で切り上げる
	var free arith
	return free.mul(fromUint(uint64(m)), pow10Num(int(e)-3), 0)
}

// atanNode は Σ (-1)^k / ((2k+1) x^(2(k-a))) = t / (b·q) の部分和。
type atanNode struct{ t, b, q num }

func (c *arith) atanSplit(lo, hi int, x2 uint32, p int) atanNode {
	if hi-lo == 1 {
		q := fromUint(uint64(x2))
		t := q
		if lo%2 == 1 {
			t = t.negate()
		}
		return atanNode{t, fromUint(uint64(2*lo + 1)), q}
	}
	mid := (lo + hi) / 2
	l := c.atanSplit(lo, mid, x2, p)
	r := c.atanSplit(mid, hi, x2, p)
	return atanNode{
		t: c.add(c.mul(c.mul(l.t, r.b, p), r.q, p), c.mul(l.b, r.t, p), p),
		b: c.mul(l.b, r.b, p),
		q: c.mul(l.q, r.q, p),
	}
}

// atanInv は arctan(1/x) の先頭 n 項の和に scale を掛けた値を返す。
func (c *arith) atanInv(x uint32, n int, scale uint32, p int) num {
	s := c.atanSplit(0, n, x*x, p)
	return c.div(c.mulSmall(s.t, scale, p), c.mulSmall(c.mul(s.b, s.q, p), x, p), p)
}

// computeMachin はマチンの公式 π = 16·arctan(1/5) - 4·arctan(1/239) を計算する。
// 項を二分割法でまとめ、大きな数どうしの乗算に帰着させる。
func computeMachin(req Request) Result {
	target := req.TargetDigits
	p := target + fastGuard
	perTerm5, perTerm239 := math.Log10(25), math.Log10(239*239)
	need := int(float64(target+roundingGuard)/perTerm5) + 2
	n, _ := totalTerms(req, need)
	m := int(float64(n)*perTerm5/perTerm239) + 2 // 239側は同じ精度に達する項数だけ

	c := &arith{method: req.MulMethod}
	a := c.atanInv(5, n, 16, p)
	b := c.atanInv(239, m, 4, p)
	est := c.sub(a, b, p)
	k := c.cost()

	// 交代級数の打ち切り誤差は、足さなかった最初の項より小さい
	var free arith
	tail5 := upperPow10(math.Log10(16/float64(2*n+1)) - float64(2*n+1)*math.Log10(5))
	tail239 := upperPow10(math.Log10(4/float64(2*m+1)) - float64(2*m+1)*math.Log10(239))
	margin := free.add(free.add(tail5, tail239, 0), pow10Num(-target-roundingGuard), 0)
	lo, hi := enclose(est, margin)
	res := finish(lo, hi, est, target, k)
	res.VisualSamples = machinSamples(n)
	return res
}

// machinSamples は描画用の部分和（float64 の精度で差が見える範囲だけ）。
func machinSamples(n int) []float64 {
	var out []float64
	a, b := 0.0, 0.0
	pa, pb := 16.0/5, 4.0/239
	for k := range min(n, 16) {
		a += pa / float64(2*k+1)
		b += pb / float64(2*k+1)
		pa /= -25
		pb /= -239 * 239
		out = append(out, a-b)
	}
	return out
}

// chudNode はチュドノフスキー級数の二分割 (P, Q, T)。
type chudNode struct{ p, q, t num }

func (c *arith) chudSplit(lo, hi, p int, needP bool) chudNode {
	if hi-lo == 1 {
		if lo == 0 {
			one := fromUint(1)
			return chudNode{one, one, fromUint(13591409)}
		}
		k := uint64(lo)
		pk := c.mul(fromUint((6*k-5)*(2*k-1)), fromUint(6*k-1), 0).negate()
		qk := c.mul(fromUint(k*k*k), fromUint(10939058860032000), 0) // 640320^3 / 24
		return chudNode{pk, qk, c.mul(pk, fromUint(13591409+545140134*k), 0)}
	}
	mid := (lo + hi) / 2
	l := c.chudSplit(lo, mid, p, true)
	r := c.chudSplit(mid, hi, p, needP)
	n := chudNode{
		q: c.mul(l.q, r.q, p),
		t: c.add(c.mul(l.t, r.q, p), c.mul(l.p, r.t, p), p),
	}
	if needP {
		n.p = c.mul(l.p, r.p, p)
	}
	return n
}

// computeChudnovsky は1項ごとに約14.18桁進むチュドノフスキー級数を計算する。
func computeChudnovsky(req Request) Result {
	target := req.TargetDigits
	p := target + fastGuard
	perTerm := math.Log10(151931373056000) // 640320^3 / 1728
	need := int(float64(target+roundingGuard)/perTerm) + 2
	n, _ := totalTerms(req, need)

	c := &arith{method: req.MulMethod}
	s := c.chudSplit(0, n, p, false)
	root := c.sqrt(fromUint(10005), p)
	est := c.div(c.mul(c.mulSmall(s.q, 426880, p), root, p), s.t, p)
	k := c.cost()

	// 初項に対する第 n 項の比は (1 + 40.2n)·10^(-perTerm·n) 未満。
	// 交代級数なので、これに π の上界を掛けた 4 倍が打ち切り誤差の上界になる
	var free arith
	tail := upperPow10(math.Log10(4*(1+40.2*float64(n))) - perTerm*float64(n))
	margin := free.add(tail, pow10Num(-target-roundingGuard), 0)
	lo, hi := enclose(est, margin)
	return finish(lo, hi, est, target, k)
}

// computeGaussLegendre は算術幾何平均 (AGM) による二次収束の計算。
// AGM は途中の誤差を自己修正しないため、最初から全精度で反復する。
func computeGaussLegendre(req Request) Result {
	target := req.TargetDigits
	p := target + fastGuard
	need := 1
	for gaussTailLog10(need) > float64(-target-roundingGuard) {
		need++
	}
	n := min(max(req.Step, 1), need)

	c := &arith{method: req.MulMethod}
	a := fromUint(1)
	b := c.sqrt(num{mant: []uint32{limbBase / 2}, exp: -1}, p)
	t := num{mant: []uint32{limbBase / 4}, exp: -1}
	samples := []float64{a.float(), b.float()}
	for i := range n {
		next := c.half(c.add(a, b, p)).round(p)
		b = c.sqrt(c.mul(a, b, p), p)
		d := c.sub(a, next, p)
		t = c.sub(t, c.mulSmall(c.mul(d, d, p), 1<<i, p), p)
		a = next
		samples = append(samples, a.float(), b.float())
	}
	sum := c.add(a, b, p)
	est := c.div(c.mul(sum, sum, p), c.mulSmall(t, 4, p), p)
	k := c.cost()

	// (a+b)^2/4t は下から π に近づき、誤差は π^2·2^(n+4)·exp(-π·2^(n+1)) 未満
	var free arith
	rounding := pow10Num(-target - roundingGuard)
	lo := free.sub(est, rounding, 0)
	hi := free.add(free.add(est, rounding, 0), upperPow10(gaussTailLog10(n)), 0)
	res := finish(lo, hi, est, target, k)

	// a0, b0, a1, b1, … の順。共通の極限値で割り、1 に収束する形へ正規化する
	for i := range samples {
		samples[i] /= agmLimit
	}
	res.VisualSamples = samples
	return res
}

// agmLimit は AGM(1, 1/√2)。描画用標本の正規化にだけ使い、π の計算には使わない。
const agmLimit = 0.8472130847939790866

func gaussTailLog10(n int) float64 {
	return math.Log10(9.87) + float64(n+4)*math.Log10(2) - math.Pi*math.Exp2(float64(n+1))*math.Log10E
}
