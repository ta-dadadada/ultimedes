package engine

import (
	"fmt"
	"math/big"
	"math/rand"
	"strings"
	"testing"
)

var methods = []string{methodSchool, methodKaratsub, methodFFT}

func natToBig(a []uint32) *big.Int {
	var sb strings.Builder
	sb.WriteByte('0')
	for i := len(a) - 1; i >= 0; i-- {
		fmt.Fprintf(&sb, "%08d", a[i])
	}
	v, _ := new(big.Int).SetString(sb.String(), 10)
	return v
}

func randNat(r *rand.Rand, n int, nines bool) []uint32 {
	a := make([]uint32, n)
	for i := range a {
		if nines {
			a[i] = limbBase - 1
		} else {
			a[i] = uint32(r.Intn(limbBase))
		}
	}
	a[n-1] = max(a[n-1], 1)
	return a
}

// 閾値の前後・不揃いな長さ・全桁9で math/big と一致すること
func TestMulMatchesBig(t *testing.T) {
	r := rand.New(rand.NewSource(1))
	sizes := [][2]int{
		{1, 1}, {2, 1}, {31, 31}, {32, 32}, {33, 32}, {65, 33}, {100, 31}, {200, 64}, {257, 129},
		{1023, 1023}, {1025, 1024}, {1300, 1300}, {1537, 1500}, {1800, 1800}, {1801, 1801},
		{2500, 2500}, {5000, 1900}, {6000, 40}, {9000, 5000},
	}
	for _, sz := range sizes {
		for _, nines := range []bool{false, true} {
			a, b := randNat(r, sz[0], nines), randNat(r, sz[1], nines)
			want := new(big.Int).Mul(natToBig(a), natToBig(b))
			wantSq := new(big.Int).Mul(natToBig(a), natToBig(a))
			for _, m := range methods {
				c := &arith{method: m}
				if natToBig(c.mulNat(a, b)).Cmp(want) != 0 {
					t.Fatalf("%s %v nines=%v: 積が不一致", m, sz, nines)
				}
				if natToBig(c.mulNat(a, a)).Cmp(wantSq) != 0 {
					t.Fatalf("%s %v nines=%v: 平方が不一致", m, sz, nines)
				}
			}
		}
	}
}

// 方式選択によらず NTT 単体が厳密であること（係数が最大になる全桁9を含む）
func TestNTTDirect(t *testing.T) {
	r := rand.New(rand.NewSource(2))
	for _, sz := range [][2]int{{1, 1}, {2, 1}, {3, 3}, {5, 4}, {7, 7}, {90, 13}, {1800, 1800}, {1801, 1801}, {6000, 6000}} {
		for _, nines := range []bool{false, true} {
			a, b := randNat(r, sz[0], nines), randNat(r, sz[1], nines)
			dst := make([]uint32, len(a)+len(b))
			(&arith{}).nttMul(dst, a, b)
			if natToBig(dst).Cmp(new(big.Int).Mul(natToBig(a), natToBig(b))) != 0 {
				t.Fatalf("%v nines=%v: 積が不一致", sz, nines)
			}
		}
	}
}

func TestModMulMatchesBig(t *testing.T) {
	r := rand.New(rand.NewSource(3))
	p := new(big.Int).SetUint64(nttP)
	vals := []uint64{0, 1, nttEps, nttEps + 1, nttP - 1, nttP - 2, 1 << 63}
	for range 2000 {
		vals = append(vals, r.Uint64()%nttP)
	}
	for i, a := range vals {
		for _, b := range []uint64{vals[(i*7+3)%len(vals)], nttP - 1, nttEps} {
			want := new(big.Int).Mul(new(big.Int).SetUint64(a), new(big.Int).SetUint64(b))
			want.Mod(want, p)
			if got := modMul(a, b); got != want.Uint64() {
				t.Fatalf("modMul(%d,%d)=%d want %v", a, b, got, want)
			}
		}
	}
}

// どのサイズでも「上位」の乗算方式の Ops が下位を上回らないこと
func TestMulOpsNeverWorse(t *testing.T) {
	r := rand.New(rand.NewSource(4))
	for n := 1; n < 4000; n += 1 + n/7 {
		for _, nb := range []int{n, max(1, n*2/3), max(1, n/5)} {
			a, b := randNat(r, n, false), randNat(r, nb, false)
			var ops [3]int64
			for i, m := range methods {
				c := &arith{method: m}
				c.mulNat(a, b)
				ops[i] = c.ops
			}
			if ops[1] > ops[0] || ops[2] > ops[1] {
				t.Errorf("%dx%d: ops=%v", n, nb, ops)
			}
		}
	}
}

func numToRat(x num) *big.Rat {
	r := new(big.Rat).SetInt(natToBig(x.mant))
	e := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(8*max(x.exp, -x.exp))), nil)
	if x.exp >= 0 {
		r.Mul(r, new(big.Rat).SetInt(e))
	} else {
		r.Quo(r, new(big.Rat).SetInt(e))
	}
	if x.neg {
		r.Neg(r)
	}
	return r
}

// 除算・平方根の相対誤差が、誤差評価で仮定した 2×10^(1-p) に収まること
func TestDivSqrtPrecision(t *testing.T) {
	r := rand.New(rand.NewSource(5))
	for _, p := range []int{3, 8, 14, 15, 16, 25, 27, 40, 100, 333, 1000, 4000} {
		tol := numToRat(pow10Num(1 - p))
		tol.Mul(tol, big.NewRat(2, 1))
		for trial := range 24 {
			limbs := 1 + r.Intn(p/8+2)
			x := normalize(false, randNat(r, limbs, trial%6 == 0), r.Intn(7)-3)
			d := normalize(false, randNat(r, 1+r.Intn(p/8+2), trial%6 == 1), r.Intn(7)-3)
			c := &arith{method: methods[trial%3]}

			// |q·d/x - 1| < tol
			e := numToRat(c.div(x, d, p))
			e.Mul(e, numToRat(d)).Quo(e, numToRat(x)).Sub(e, big.NewRat(1, 1))
			if e.Abs(e).Cmp(tol) >= 0 {
				t.Fatalf("div p=%d trial=%d: 相対誤差超過", p, trial)
			}
			// |s²/x - 1| < 2·tol
			s := numToRat(c.sqrt(x, p))
			s.Mul(s, s).Quo(s, numToRat(x)).Sub(s, big.NewRat(1, 1))
			if s.Abs(s).Cmp(new(big.Rat).Mul(tol, big.NewRat(2, 1))) >= 0 {
				t.Fatalf("sqrt p=%d trial=%d: 相対誤差超過", p, trial)
			}
			// 短除法
			v := uint32(1 + r.Intn(limbBase-1))
			q := numToRat(c.divSmall(x, v, p))
			q.Mul(q, big.NewRat(int64(v), 1)).Quo(q, numToRat(x)).Sub(q, big.NewRat(1, 1))
			if q.Abs(q).Cmp(tol) >= 0 {
				t.Fatalf("divSmall p=%d trial=%d: 相対誤差超過", p, trial)
			}
		}
	}
}

func TestFixedRounding(t *testing.T) {
	x := num{mant: []uint32{99999990, 99999999, 9}, exp: -2} // 9.99999999 9999999
	for _, tc := range []struct {
		x    num
		d    int
		up   bool
		want string
	}{
		{x, 4, false, "9.9999"}, {x, 4, true, "10.0000"}, {x, 15, true, "9.999999999999999"},
		{pow10Num(-40), 5, true, "0.00001"}, {pow10Num(-40), 5, false, "0.00000"},
		{num{}, 3, true, "0.000"}, {fromUint(4), 2, true, "4.00"},
	} {
		if got := tc.x.fixed(tc.d, tc.up); got != tc.want {
			t.Errorf("fixed(%d,%v)=%s want %s", tc.d, tc.up, got, tc.want)
		}
	}
}
