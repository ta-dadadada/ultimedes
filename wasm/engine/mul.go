package engine

import "sync"

const (
	// schoolBlock は桁上げを遅延できる部分積の本数上限（10^16 × 1024 < 2^64）。
	schoolBlock = 1024
	// karatsubaMin 未満のリム数は筆算の方が速い（Wasm での実測から決定）。
	karatsubaMin = 32
)

// mulNat は選択中の方式で a×b を計算する。結果は新しい領域に置く。
func (c *arith) mulNat(a, b []uint32) []uint32 {
	a, b = trim(a), trim(b)
	if len(a) < len(b) {
		a, b = b, a
	}
	if len(b) == 0 {
		return nil
	}
	dst := make([]uint32, len(a)+len(b))
	c.mulInto(dst, a, b)
	return dst
}

// mulInto は dst = a×b。len(a) >= len(b) >= 1、dst はゼロ初期化済みであること。
func (c *arith) mulInto(dst, a, b []uint32) {
	n := len(b)
	if c.method == methodSchool || n < karatsubaMin {
		c.schoolMul(dst, a, b)
		return
	}
	// FFT 方式でも、小さいサイズでは変換の固定費が勝つためカラツバ法に任せる
	if c.method == methodFFT && nttFits(n) && nttCost(len(a), n, sameNat(a, b)) < karatsubaCostUnbalanced(len(a), n) {
		c.nttMul(dst, a, b)
		return
	}
	scratch := make([]uint32, 6*n+128)
	if len(a) == n {
		c.karatsuba(dst, a, b, scratch)
		return
	}
	// 長さが不揃いなら、長い側を短い側の長さに区切って足し合わせる
	tmp := make([]uint32, 2*n)
	i := 0
	for ; i+n <= len(a); i += n {
		c.karatsuba(tmp, a[i:i+n], b, scratch)
		addTo(dst[i:], tmp)
		c.ops += int64(2*n) * opsPerLimb
	}
	if rest := trim(a[i:]); len(rest) > 0 {
		part := c.mulNat(b, rest)
		addTo(dst[i:], part)
		c.ops += int64(len(part)) * opsPerLimb
	}
}

func sameNat(a, b []uint32) bool { return len(a) == len(b) && &a[0] == &b[0] }

// schoolMul は筆算 O(D^2)。列ごとに部分積を足し込み、最後に桁上げする。
func (c *arith) schoolMul(dst, a, b []uint32) {
	c.ops += int64(sigDigits(a)) * int64(sigDigits(b))
	if len(b) <= schoolBlock {
		schoolColumns(dst, a, b)
		return
	}
	tmp := make([]uint32, len(a)+schoolBlock)
	for i := 0; i < len(b); i += schoolBlock {
		blk := b[i:min(i+schoolBlock, len(b))]
		t := tmp[:len(a)+len(blk)]
		schoolColumns(t, a, blk)
		addTo(dst[i:], t)
	}
}

func schoolColumns(dst, a, b []uint32) {
	na, nb := len(a), len(b)
	var carry uint64
	for k := 0; k < na+nb-1; k++ {
		lo := max(0, k-na+1)
		hi := min(nb-1, k)
		sum := carry
		x := b[lo : hi+1]
		y := a[k-hi : k-lo+1]
		j := len(y) - 1
		for _, v := range x {
			sum += uint64(v) * uint64(y[j])
			j--
		}
		carry = sum / limbBase
		dst[k] = uint32(sum - carry*limbBase)
	}
	dst[na+nb-1] = uint32(carry)
}

// karatsuba は同じ長さ n の積を 3 回の半分サイズの積に分解する。
// dst は長さ 2n（内容は上書き）、scratch は 6n+128 以上。
func (c *arith) karatsuba(dst, a, b, scratch []uint32) {
	n := len(a)
	if n < karatsubaMin {
		c.ops += int64(n) * int64(n) * opsPerLimbMul
		schoolColumns(dst, a, b)
		return
	}
	h := (n + 1) / 2
	a0, a1, b0, b1 := a[:h], a[h:], b[:h], b[h:]

	// z1 = |a0-a1|×|b0-b1|。差の置き場には、まだ使っていない dst を借りる
	negA := absDiff(dst[:h], a0, a1)
	negB := absDiff(dst[h:2*h], b0, b1)
	z1, rest := scratch[:2*h], scratch[2*h:]
	c.karatsuba(z1, dst[:h], dst[h:2*h], rest)

	z0, z2 := dst[:2*h], dst[2*h:2*n]
	c.karatsuba(z0, a0, b0, rest)
	c.karatsuba(z2, a1, b1, rest)

	// 中央項 = z0 + z2 - (a0-a1)(b0-b1)
	mid := rest[:2*h+1]
	copy(mid, z0)
	mid[2*h] = 0
	addTo(mid, z2)
	if negA == negB {
		subFrom(mid, z1)
	} else {
		addTo(mid, z1)
	}
	addTo(dst[h:], trim(mid))
	c.ops += karatsubaAddCost(n, h)
}

// karatsubaAddCost は分割1段あたりの加減算 Ops（差2本・合成3本）。
func karatsubaAddCost(n, h int) int64 {
	return int64(2*h+2*(n-h)+2*h+2*h+1) * opsPerLimb
}

// absDiff は dst = |x-y| を求め、x < y なら true を返す（len(y) <= len(x)）。
func absDiff(dst, x, y []uint32) bool {
	if cmpNat(x, y) >= 0 {
		copy(dst, x)
		subFrom(dst, y)
		return false
	}
	// x < y なので、x の len(y) より上のリムはすべてゼロ
	clear(dst)
	copy(dst, y)
	subFrom(dst, trim(x))
	return true
}

var (
	karatsubaMemo   = map[int]int64{}
	karatsubaMemoMu sync.Mutex
)

// karatsubaCost は長さ n どうしの積の Ops。FFT へ切り替えるかの判断にだけ使う。
func karatsubaCost(n int) int64 {
	karatsubaMemoMu.Lock()
	defer karatsubaMemoMu.Unlock()
	return karatsubaCostLocked(n)
}

func karatsubaCostLocked(n int) int64 {
	if n < karatsubaMin {
		return int64(n) * int64(n) * opsPerLimbMul
	}
	if v, ok := karatsubaMemo[n]; ok {
		return v
	}
	h := (n + 1) / 2
	v := 2*karatsubaCostLocked(h) + karatsubaCostLocked(n-h) + karatsubaAddCost(n, h)
	karatsubaMemo[n] = v
	return v
}

func karatsubaCostUnbalanced(na, nb int) int64 {
	total := int64(na/nb) * karatsubaCost(nb)
	if na > nb {
		total += int64(na/nb) * int64(2*nb) * opsPerLimb
	}
	switch r := na % nb; {
	case r >= karatsubaMin:
		total += karatsubaCostUnbalanced(nb, r)
	case r > 0:
		total += int64(r) * int64(nb) * opsPerLimbMul
	}
	return total
}
