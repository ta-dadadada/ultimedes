package engine

import (
	"math"
	"strings"
)

// num は十進浮動多倍長数。値 = ±mant × (10^8)^exp。
// mant の両端にゼロリムを持たない（ゼロは mant が空）。生成後は変更しない。
type num struct {
	neg  bool
	mant []uint32
	exp  int
}

func normalize(neg bool, m []uint32, exp int) num {
	m = trim(m)
	for len(m) > 0 && m[0] == 0 {
		m = m[1:]
		exp++
	}
	if len(m) == 0 {
		return num{}
	}
	return num{neg, m, exp}
}

func fromUint(v uint64) num {
	var m []uint32
	for ; v > 0; v /= limbBase {
		m = append(m, uint32(v%limbBase))
	}
	return normalize(false, m, 0)
}

// pow10Num は 10^e を返す（e は負でもよい）。
func pow10Num(e int) num {
	q := e / limbDigits
	r := e % limbDigits
	if r < 0 {
		r += limbDigits
		q--
	}
	return num{mant: []uint32{pow10[r]}, exp: q}
}

func (x num) isZero() bool { return len(x.mant) == 0 }

func (x num) negate() num {
	if !x.isZero() {
		x.neg = !x.neg
	}
	return x
}

func (x num) digits() int { return sigDigits(x.mant) }

// round は有効 p 桁へ切り捨てる（相対誤差 10^(1-p) 未満）。p <= 0 なら厳密値のまま。
func (x num) round(p int) num {
	if p <= 0 || x.isZero() {
		return x
	}
	total := (len(x.mant)-1)*limbDigits + limbLen(x.mant[len(x.mant)-1])
	drop := total - p
	if drop <= 0 {
		return x
	}
	limbs, rest := drop/limbDigits, drop%limbDigits
	m := x.mant[limbs:]
	if rest > 0 && m[0]%pow10[rest] != 0 {
		m = append([]uint32(nil), m...)
		m[0] -= m[0] % pow10[rest]
	}
	return normalize(x.neg, m, x.exp+limbs)
}

// cmpAbs は |x| と |y| を比較する。
func cmpAbs(x, y num) int {
	if x.isZero() || y.isZero() {
		return len(x.mant) - len(y.mant)
	}
	if tx, ty := x.exp+len(x.mant), y.exp+len(y.mant); tx != ty {
		return tx - ty
	}
	i, j := len(x.mant)-1, len(y.mant)-1
	for ; i >= 0 && j >= 0; i, j = i-1, j-1 {
		if x.mant[i] != y.mant[j] {
			return int(x.mant[i]) - int(y.mant[j])
		}
	}
	return i - j
}

// add は x+y を有効 p 桁で返す。
func (c *arith) add(x, y num, p int) num {
	c.tick(kindAdd)
	if x.isZero() {
		return y.round(p)
	}
	if y.isZero() {
		return x.round(p)
	}
	c.ops += int64(max(x.digits(), y.digits()))
	if cmpAbs(x, y) < 0 {
		x, y = y, x
	}
	exp := min(x.exp, y.exp)
	m := make([]uint32, x.exp+len(x.mant)-exp+1)
	copy(m[x.exp-exp:], x.mant)
	if x.neg == y.neg {
		addTo(m[y.exp-exp:], y.mant)
	} else {
		subFrom(m[y.exp-exp:], y.mant)
	}
	return normalize(x.neg, m, exp).round(p)
}

func (c *arith) sub(x, y num, p int) num { return c.add(x, y.negate(), p) }

// mul は x×y を有効 p 桁で返す。
func (c *arith) mul(x, y num, p int) num {
	c.tick(kindMul)
	if x.isZero() || y.isZero() {
		return num{}
	}
	return normalize(x.neg != y.neg, c.mulNat(x.mant, y.mant), x.exp+y.exp).round(p)
}

// mulSmall は小さな整数 v (< 10^8) との積。桁数に比例する時間で済む。
func (c *arith) mulSmall(x num, v uint32, p int) num {
	c.tick(kindMul)
	if x.isZero() || v == 0 {
		return num{}
	}
	c.ops += int64(x.digits()) * int64(limbLen(v))
	m := make([]uint32, len(x.mant)+1)
	var carry uint64
	for i, a := range x.mant {
		t := uint64(a)*uint64(v) + carry
		carry = t / limbBase
		m[i] = uint32(t - carry*limbBase)
	}
	m[len(x.mant)] = uint32(carry)
	return normalize(x.neg, m, x.exp).round(p)
}

// divSmall は小さな整数 v (< 10^8) による短除法。
func (c *arith) divSmall(x num, v uint32, p int) num {
	c.tick(kindDiv)
	if x.isZero() {
		return x
	}
	c.ops += int64(p) * int64(limbLen(v))
	n := p/limbDigits + 3
	src := x.mant
	exp := x.exp + len(src) - n
	m := make([]uint32, n)
	var rem uint64
	for i := range n {
		cur := rem * limbBase
		if j := len(src) - 1 - i; j >= 0 {
			cur += uint64(src[j])
		}
		q := cur / uint64(v)
		rem = cur - q*uint64(v)
		m[n-1-i] = uint32(q)
	}
	return normalize(x.neg, m, exp).round(p)
}

// leading は |x| = f × (10^8)^e, 1 <= f < 10^8 となる f と e を返す。
func (x num) leading() (float64, int) {
	f, scale := 0.0, 1.0
	n := len(x.mant)
	for i := n - 1; i >= 0 && i >= n-3; i-- {
		f += float64(x.mant[i]) * scale
		scale /= limbBase
	}
	return f, x.exp + n - 1
}

// fromLeading は f × (10^8)^e を num に直す（有効桁は float64 の約16桁）。
func fromLeading(f float64, e int) num {
	for f < 1 {
		f *= limbBase
		e--
	}
	for f >= limbBase {
		f /= limbBase
		e++
	}
	m := make([]uint32, 4)
	for i := 3; i >= 0; i-- {
		d := math.Floor(f)
		m[i] = uint32(d)
		f = (f - d) * limbBase
	}
	return normalize(false, m, e-3)
}

func (x num) float() float64 {
	if x.isZero() {
		return 0
	}
	f, e := x.leading()
	f *= math.Pow(limbBase, float64(e))
	if x.neg {
		return -f
	}
	return f
}

// log10 は |x| の常用対数。float64 の範囲外の微小値でも有限値になる。
func (x num) log10() float64 {
	f, e := x.leading()
	return math.Log10(f) + float64(e*limbDigits)
}

// newtonSchedule は初期値の精度から p 桁へ至る各反復の目標精度を返す。
func newtonSchedule(p int) []int {
	var s []int
	for ; p > seedMaxDigits; p = p/2 + 2 {
		s = append(s, p)
	}
	for i, j := 0, len(s)-1; i < j; i, j = i+1, j-1 {
		s[i], s[j] = s[j], s[i]
	}
	return s
}

// chargeSeed は初期値を筆算（長除法・開平法）で求めた場合の n^2 Ops を計上する。
func (c *arith) chargeSeed(p int) {
	n := int64(min(p, seedMaxDigits))
	c.ops += n * n
}

// recip は 1/d を約 p 桁で求める。r ← r + r(1 - d·r)
func (c *arith) recip(d num, p int) num {
	c.chargeSeed(p)
	f, e := d.leading()
	r := fromLeading(1/f, -e).round(16)
	one := fromUint(1)
	for _, q := range newtonSchedule(p) {
		resid := c.sub(one, c.mul(d.round(q+2), r, q+4), q/2+4)
		r = c.add(r, c.mul(r, resid, q/2+4), q+2)
	}
	r.neg = d.neg
	return r
}

// div は x/d を有効 p 桁で返す（相対誤差 2×10^(1-p) 未満）。d は非ゼロ。
func (c *arith) div(x, d num, p int) num {
	c.tick(kindDiv)
	if x.isZero() {
		return x
	}
	c.nested++
	defer func() { c.nested-- }()

	neg := x.neg != d.neg
	x.neg, d.neg = false, false
	var q num
	if p <= seedMaxDigits {
		c.chargeSeed(p)
		fx, ex := x.leading()
		fd, ed := d.leading()
		q = fromLeading(fx/fd, ex-ed)
	} else {
		// 商の上位半分を逆数から求め、残り半分を剰余で補正する
		h := p/2 + 4
		r := c.recip(d, h)
		x, d = x.round(p+3), d.round(p+3)
		q = c.mul(x.round(h+2), r, h)
		rem := c.sub(x, c.mul(q, d, 0), h)
		q = c.add(q, c.mul(rem, r, h), p+2)
	}
	q = q.round(p)
	q.neg = neg
	return q
}

// sqrt は √x を有効 p 桁で返す（相対誤差 2×10^(1-p) 未満）。x は正。
func (c *arith) sqrt(x num, p int) num {
	c.tick(kindSqrt)
	if x.isZero() {
		return x
	}
	c.nested++
	defer func() { c.nested-- }()

	c.chargeSeed(p)
	f, e := x.leading()
	if e%2 != 0 {
		f *= limbBase
		e--
	}
	root := math.Sqrt(f)
	if p <= seedMaxDigits {
		return fromLeading(root, e/2).round(p)
	}
	// 逆平方根 y ← y + y(1 - x·y^2)/2 を半分の精度まで求める
	h := p/2 + 4
	y := fromLeading(1/root, -e/2).round(16)
	one := fromUint(1)
	for _, q := range newtonSchedule(h) {
		y2 := c.mul(y, y, q+4)
		resid := c.sub(one, c.mul(x.round(q+2), y2, q+4), q/2+4)
		y = c.add(y, c.half(c.mul(y, resid, q/2+4)), q+2)
	}
	// s = x·y を s + y(x - s^2)/2 で全精度へ補正する
	x = x.round(p + 3)
	s := c.mul(x.round(h+2), y, h)
	rem := c.sub(x, c.mul(s, s, 0), h)
	return c.add(s, c.half(c.mul(rem, y, h)), p+2).round(p)
}

// half は x/2。5倍して1桁ずらすだけなので誤差は出ない。
func (c *arith) half(x num) num {
	c.nested++
	defer func() { c.nested-- }()
	return c.mul(x, num{mant: []uint32{limbBase / 2}, exp: -1}, 0)
}

// fixed は非負の x を小数点以下 d 桁の文字列にする。up なら切り上げ、偽なら切り捨て。
func (x num) fixed(d int, up bool) string {
	if x.isZero() || x.neg {
		x = num{}
	}
	limbAt := func(pos int) uint32 { // 重み (10^8)^pos のリム
		if i := pos - x.exp; i >= 0 && i < len(x.mant) {
			return x.mant[i]
		}
		return 0
	}
	buf := make([]byte, 0, d+4*limbDigits)
	for pos := max(0, x.exp+len(x.mant)-1); pos >= 0; pos-- {
		buf = appendLimb(buf, limbAt(pos))
	}
	intLen := len(buf)
	fracLimbs := (d + limbDigits - 1) / limbDigits
	for i := 1; i <= fracLimbs; i++ {
		buf = appendLimb(buf, limbAt(-i))
	}
	tail := x.exp < -fracLimbs && !x.isZero()
	for _, ch := range buf[intLen+d:] {
		tail = tail || ch != '0'
	}
	buf = buf[:intLen+d]
	if up && tail {
		i := len(buf) - 1
		for ; i >= 0 && buf[i] == '9'; i-- {
			buf[i] = '0'
		}
		if i >= 0 {
			buf[i]++
		} else {
			buf = append([]byte{'1'}, buf...)
			intLen++
		}
	}
	ip := strings.TrimLeft(string(buf[:intLen]), "0")
	if ip == "" {
		ip = "0"
	}
	if d == 0 {
		return ip
	}
	return ip + "." + string(buf[intLen:])
}

func appendLimb(buf []byte, v uint32) []byte {
	for i := limbDigits - 1; i >= 0; i-- {
		buf = append(buf, byte('0'+v/pow10[i]%10))
	}
	return buf
}
