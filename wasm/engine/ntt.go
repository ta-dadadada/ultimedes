package engine

import (
	"math/bits"
	"sync"
)

// 数論変換 (NTT)：整数だけで行う FFT。丸め誤差がないので積は常に厳密。
// 法は p = 2^64 - 2^32 + 1。剰余還元がシフトと加減算だけで済む。
const (
	nttP   = 0xFFFFFFFF00000001
	nttEps = 0xFFFFFFFF // 2^64 mod p
)

func modAdd(a, b uint64) uint64 {
	s, carry := bits.Add64(a, b, 0)
	if carry != 0 || s >= nttP {
		s -= nttP
	}
	return s
}

func modSub(a, b uint64) uint64 {
	if a >= b {
		return a - b
	}
	return a - b + nttP
}

func modMul(a, b uint64) uint64 {
	// 32ビット×4回の積。Wasm では bits.Mul64 も同じ分解になるため直接書く
	a0, a1 := a&nttEps, a>>32
	b0, b1 := b&nttEps, b>>32
	p00 := a0 * b0
	p01 := a0 * b1
	p10 := a1 * b0
	mid := p10 + p00>>32
	mid2 := p01 + mid&nttEps
	hi := a1*b1 + mid>>32 + mid2>>32
	lo := mid2<<32 | p00&nttEps

	// 2^64 ≡ 2^32-1, 2^96 ≡ -1 (mod p)
	hh := hi >> 32
	t := lo - hh
	if lo < hh {
		t -= nttEps
	}
	u := (hi & nttEps) * nttEps
	r := t + u
	if r < u {
		r += nttEps
	}
	if r >= nttP {
		r -= nttP
	}
	return r
}

func modPow(b, e uint64) uint64 {
	r := uint64(1)
	for ; e > 0; e >>= 1 {
		if e&1 == 1 {
			r = modMul(r, b)
		}
		b = modMul(b, b)
	}
	return r
}

// nttPlan は長さ N = m または 3m（m は2冪）の変換用の回転因子表。
type nttPlan struct {
	n, m int
	// fwd[h+j] = w_{2h}^j。段ごとに連続配置してキャッシュ効率を保つ
	fwd, inv []uint64
	// 基数3の段（n = 3m のときだけ使う）
	tw1, tw2, itw1, itw2 []uint64
	w3, w3sq             uint64
	scale                uint64
}

var (
	nttPlans   = map[int]*nttPlan{}
	nttPlansMu sync.Mutex
)

func rootOfUnity(n int) uint64 { return modPow(7, (nttP-1)/uint64(n)) }

func powers(dst []uint64, w uint64) {
	v := uint64(1)
	for i := range dst {
		dst[i] = v
		v = modMul(v, w)
	}
}

func getPlan(n int) *nttPlan {
	nttPlansMu.Lock()
	defer nttPlansMu.Unlock()
	if p, ok := nttPlans[n]; ok {
		return p
	}
	p := &nttPlan{n: n, m: n, scale: modPow(uint64(n), nttP-2)}
	if n%3 == 0 {
		p.m = n / 3
	}
	p.fwd, p.inv = make([]uint64, p.m), make([]uint64, p.m)
	for h := 1; h < p.m; h *= 2 {
		w := rootOfUnity(2 * h)
		powers(p.fwd[h:2*h], w)
		powers(p.inv[h:2*h], modPow(w, nttP-2))
	}
	if n != p.m {
		w := rootOfUnity(n)
		iw := modPow(w, nttP-2)
		p.tw1, p.tw2 = make([]uint64, p.m), make([]uint64, p.m)
		p.itw1, p.itw2 = make([]uint64, p.m), make([]uint64, p.m)
		powers(p.tw1, w)
		powers(p.tw2, modMul(w, w))
		powers(p.itw1, iw)
		powers(p.itw2, modMul(iw, iw))
		p.w3 = rootOfUnity(3)
		p.w3sq = modMul(p.w3, p.w3)
	}
	nttPlans[n] = p
	return p
}

// forward は周波数間引き。出力はビット反転順のまま各点積に渡す。
func (p *nttPlan) forward(x []uint64) {
	m := p.m
	if p.n != m {
		x0, x1, x2 := x[:m], x[m:2*m], x[2*m:3*m]
		for i := range x0 {
			a, b, c := x0[i], x1[i], x2[i]
			x0[i] = modAdd(a, modAdd(b, c))
			x1[i] = modMul(modAdd(a, modAdd(modMul(b, p.w3), modMul(c, p.w3sq))), p.tw1[i])
			x2[i] = modMul(modAdd(a, modAdd(modMul(b, p.w3sq), modMul(c, p.w3))), p.tw2[i])
		}
	}
	for off := 0; off < p.n; off += m {
		y := x[off : off+m]
		for h := m / 2; h >= 1; h /= 2 {
			tw := p.fwd[h : 2*h]
			for s := 0; s < m; s += 2 * h {
				lo, hi := y[s:s+h], y[s+h:s+2*h]
				u, v := lo[0], hi[0]
				lo[0], hi[0] = modAdd(u, v), modSub(u, v)
				for j := 1; j < h; j++ {
					u, v := lo[j], hi[j]
					lo[j] = modAdd(u, v)
					hi[j] = modMul(modSub(u, v), tw[j])
				}
			}
		}
	}
}

// inverse は forward の逆順をたどる時間間引き。1/N 倍は各点積側で済ませる。
func (p *nttPlan) inverse(x []uint64) {
	m := p.m
	for off := 0; off < p.n; off += m {
		y := x[off : off+m]
		for h := 1; h < m; h *= 2 {
			tw := p.inv[h : 2*h]
			for s := 0; s < m; s += 2 * h {
				lo, hi := y[s:s+h], y[s+h:s+2*h]
				u, v := lo[0], hi[0]
				lo[0], hi[0] = modAdd(u, v), modSub(u, v)
				for j := 1; j < h; j++ {
					u, v := lo[j], modMul(hi[j], tw[j])
					lo[j] = modAdd(u, v)
					hi[j] = modSub(u, v)
				}
			}
		}
	}
	if p.n != m {
		x0, x1, x2 := x[:m], x[m:2*m], x[2*m:3*m]
		for i := range x0 {
			a, b, c := x0[i], modMul(x1[i], p.itw1[i]), modMul(x2[i], p.itw2[i])
			x0[i] = modAdd(a, modAdd(b, c))
			x1[i] = modAdd(a, modAdd(modMul(b, p.w3sq), modMul(c, p.w3)))
			x2[i] = modAdd(a, modAdd(modMul(b, p.w3), modMul(c, p.w3sq)))
		}
	}
}

// transformCost は変換1回の Ops（上のループの演算回数と一致する）。
func transformCost(n int) int64 {
	m, blocks := n, 1
	var ops int64
	if n%3 == 0 {
		m, blocks = n/3, 3
		ops = int64(m) * (6*opsPerModMul + 6*opsPerModAdd)
	}
	for h := 1; h < m; h *= 2 {
		groups := int64(blocks * (m / (2 * h)))
		ops += groups * (int64(h-1)*opsPerModMul + int64(h)*2*opsPerModAdd)
	}
	return ops
}

// nttSize は need 以上で最小の 2^k または 3·2^k を返す。
func nttSize(need int) int {
	n := 4
	for n < need {
		n *= 2
	}
	if q := n / 4 * 3; q >= need && q >= 12 {
		return q
	}
	return n
}

// nttWidth は1係数に詰める十進桁数。畳み込みの和が p を超えない最大を選ぶ。
// 8桁: ~1.4万桁まで, 7桁: ~120万桁まで, 6桁: ~9,000万桁まで厳密に収まる。
func nttWidth(shorter int) int {
	if shorter <= 1800 {
		return 8
	}
	if shorter <= 150000 {
		return 7
	}
	return 6
}

// nttFits は6桁詰めでも和が p 未満に収まる長さかを返す。
func nttFits(shorter int) bool { return shorter*limbDigits/6+1 <= 15000000 }

func coefCount(limbs, width int) int { return (limbs*limbDigits + width - 1) / width }

func nttCost(na, nb int, square bool) int64 {
	w := nttWidth(nb)
	n := nttSize(coefCount(na, w) + coefCount(nb, w))
	transforms := int64(3)
	if square {
		transforms = 2
	}
	return transforms*transformCost(n) + 2*int64(n)*opsPerModMul
}

// nttMul は dst = a×b（len(a) >= len(b)、dst の長さは両者の和）。
func (c *arith) nttMul(dst, a, b []uint32) {
	square := sameNat(a, b)
	w := nttWidth(len(b))
	n := nttSize(coefCount(len(a), w) + coefCount(len(b), w))
	plan := getPlan(n)

	fa := make([]uint64, n)
	splitDigits(fa, a, w)
	plan.forward(fa)
	fb := fa
	if !square {
		fb = make([]uint64, n)
		splitDigits(fb, b, w)
		plan.forward(fb)
	}
	for i := range fa {
		fa[i] = modMul(modMul(fa[i], fb[i]), plan.scale)
	}
	plan.inverse(fa)
	joinDigits(dst, fa, w)
	c.ops += nttCost(len(a), len(b), square)
}

// splitDigits はリム列を width 桁ごとの係数列に詰め替える。
func splitDigits(dst []uint64, a []uint32, width int) {
	base := uint64(pow10[width])
	var acc uint64
	scale := uint64(1)
	k := 0
	for _, v := range a {
		acc += uint64(v) * scale
		scale *= limbBase
		for scale >= base {
			dst[k] = acc % base
			acc /= base
			scale /= base
			k++
		}
	}
	if acc > 0 {
		dst[k] = acc
	}
}

// joinDigits は係数列の桁上げを処理してリム列に戻す。
func joinDigits(dst []uint32, coef []uint64, width int) {
	base := uint64(pow10[width])
	var carry, acc uint64
	scale := uint64(1)
	k := 0
	for _, v := range coef {
		t := v + carry
		carry = t / base
		acc += (t - carry*base) * scale
		scale *= base
		if scale >= limbBase {
			if k == len(dst) {
				return
			}
			dst[k] = uint32(acc % limbBase)
			acc /= limbBase
			scale /= limbBase
			k++
		}
	}
	for ; k < len(dst); k++ {
		acc += carry * scale
		carry = 0
		dst[k] = uint32(acc % limbBase)
		acc /= limbBase
	}
}
