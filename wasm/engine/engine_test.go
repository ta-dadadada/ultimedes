package engine

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
)

// docs/slides.html にも載っている先頭80桁
const piHead = "3.14159265358979323846264338327950288419716939937510582097494459230781640628620899"

func run(t *testing.T, alg, method string, step, digits, batch int) Result {
	t.Helper()
	r := Compute(Request{alg, method, step, digits, batch})
	if r.Err != "" {
		t.Fatalf("%s/%s step=%d digits=%d: %s", alg, method, step, digits, r.Err)
	}
	if _, err := json.Marshal(r); err != nil {
		t.Fatalf("%s: JSON化できない: %v", alg, err)
	}
	return r
}

func checkHead(t *testing.T, name string, r Result) {
	t.Helper()
	n := min(len(piHead), len(r.VerifiedPrefix))
	if r.VerifiedPrefix[:n] != piHead[:n] {
		t.Errorf("%s: 確定桁が誤り: %.90s", name, r.VerifiedPrefix)
	}
	// 固定小数点の文字列なので、整数部が1桁なら辞書順がそのまま大小順になる
	if m := min(len(piHead), len(r.LowerBound)); r.LowerBound[:m] > piHead[:m] {
		t.Errorf("%s: 下限が π を超えた: %.90s", name, r.LowerBound)
	}
	if m := min(len(piHead), len(r.UpperBound)); r.UpperBound[:m] < piHead[:m] {
		t.Errorf("%s: 上限が π を下回った: %.90s", name, r.UpperBound)
	}
}

func TestArchimedesClassic(t *testing.T) {
	r := run(t, "archimedes", methodSchool, 0, 8, 0)
	if r.LowerBound != "3.00000000" || r.VerifiedPrefix != "3" || r.UpperBound != "3.46410162" || r.PolygonSides != "6" {
		t.Errorf("正六角形: %+v", r)
	}
	// 正96角形で 3.14 が確定する（アルキメデスの 223/71 < π < 22/7）
	r = run(t, "archimedes", methodSchool, 4, 8, 0)
	if r.PolygonSides != "96" || r.VerifiedPrefix != "3.14" || r.VerifiedDigits != 2 {
		t.Errorf("正96角形: %+v", r)
	}
	if b := r.Breakdown; b != (OpBreakdown{AddSub: 2, Mul: 2, Div: 1, Sqrt: 1}) {
		t.Errorf("内訳: %+v", b)
	}
	if s := run(t, "archimedes", methodSchool, 62, 40, 0).PolygonSides; s != "2^62 * 6" {
		t.Errorf("辺数表記: %s", s)
	}
}

func TestBoundsAlwaysEnclosePi(t *testing.T) {
	for alg, steps := range map[string]int{
		"archimedes": 140, "leibniz": 60, "euler_series": 280, "machin": 60, "chudnovsky": 8, "gauss_legendre": 8,
	} {
		for _, digits := range []int{1, 5, 16, 35, 75} {
			for step := range steps {
				r := run(t, alg, methodFFT, step, digits, 0)
				checkHead(t, alg, r)
				if r.VerifiedDigits > digits {
					t.Fatalf("%s: 確定桁 %d が要求 %d を超えた", alg, r.VerifiedDigits, digits)
				}
			}
			if alg != "leibniz" {
				if r := run(t, alg, methodFFT, steps, digits, 0); r.VerifiedDigits < digits-1 {
					t.Errorf("%s digits=%d: 確定 %d 桁で頭打ち", alg, digits, r.VerifiedDigits)
				}
			}
		}
	}
}

func TestLeibnizOscillates(t *testing.T) {
	r := run(t, "leibniz", methodSchool, 100, 20, 100)
	checkHead(t, "leibniz", r)
	if r.VerifiedDigits < 3 {
		t.Errorf("1万項で %d 桁しか確定していない", r.VerifiedDigits)
	}
	if n := len(r.VisualSamples); n < 16 || n > maxSamples {
		t.Fatalf("標本数 %d", n)
	}
	for i := 1; i < len(r.VisualSamples); i++ {
		a, b := r.VisualSamples[i-1]-math.Pi, r.VisualSamples[i]-math.Pi
		if a*b >= 0 || math.Abs(b) >= math.Abs(a) {
			t.Fatalf("標本 %d が π の周りで減衰振動していない", i)
		}
	}
}

func TestEulerBeatsLeibniz(t *testing.T) {
	l := run(t, "leibniz", methodSchool, 100, 40, 1)
	e := run(t, "euler_series", methodSchool, 100, 40, 1)
	if e.VerifiedDigits < 28 || l.VerifiedDigits > 2 || len(e.VisualSamples) == 0 {
		t.Errorf("100項: leibniz=%d euler=%d", l.VerifiedDigits, e.VerifiedDigits)
	}
}

func TestConvergenceRates(t *testing.T) {
	// マチン 約1.4桁/項、チュドノフスキー 約14.18桁/項
	if d := run(t, "machin", methodKaratsub, 5, 1000, 20).VerifiedDigits; d < 138 || d > 144 {
		t.Errorf("machin 100項で %d 桁", d)
	}
	if d := run(t, "chudnovsky", methodKaratsub, 10, 1000, 0).VerifiedDigits; d < 138 || d > 144 {
		t.Errorf("chudnovsky 10項で %d 桁", d)
	}
	// ガウス＝ルジャンドルは1反復で倍増
	prev := 2
	for n := 2; n <= 10; n++ {
		r := run(t, "gauss_legendre", methodFFT, n, 5000, 0)
		if r.VerifiedDigits < 2*prev {
			t.Errorf("反復 %d: %d 桁（直前 %d 桁）", n, r.VerifiedDigits, prev)
		}
		prev = r.VerifiedDigits
		s := r.VisualSamples
		if len(s) != 2*(n+1) || n >= 4 && math.Abs(s[len(s)-1]-1) > 1e-12 {
			t.Errorf("反復 %d: 標本 %v", n, s)
		}
	}
}

// 互いに独立な3公式と3方式が同じ桁を返すこと
func TestCrossCheckLargeDigits(t *testing.T) {
	const digits = 20000
	want := ""
	for _, alg := range []string{"machin", "chudnovsky", "gauss_legendre"} {
		for _, m := range methods {
			r := run(t, alg, m, 1<<30, digits, 0)
			checkHead(t, alg, r)
			if r.VerifiedDigits < digits-5 {
				t.Fatalf("%s/%s: %d 桁しか確定していない", alg, m, r.VerifiedDigits)
			}
			p := r.VerifiedPrefix[:digits-5]
			if want == "" {
				want = p
			}
			if p != want {
				t.Fatalf("%s/%s: 他の公式と桁が一致しない", alg, m)
			}
		}
	}
	a := run(t, "archimedes", methodKaratsub, 1<<30, 1000, 0)
	e := run(t, "euler_series", methodKaratsub, 1<<30, 5000, 0)
	for _, p := range []string{a.VerifiedPrefix, e.VerifiedPrefix} {
		if len(p) < 990 || !strings.HasPrefix(want, p) {
			t.Errorf("多角形またはオイラー級数の %d 文字が一致しない", len(p))
		}
	}
}

func TestOpsDecreaseByMethod(t *testing.T) {
	for _, alg := range []string{"machin", "chudnovsky", "gauss_legendre"} {
		for _, digits := range []int{20000, 50000} {
			var ops [3]float64
			for i, m := range methods {
				ops[i] = run(t, alg, m, 1<<30, digits, 0).OpsUsed
			}
			t.Logf("%s %d桁: schoolbook=%.3g karatsuba=%.3g fft=%.3g", alg, digits, ops[0], ops[1], ops[2])
			if !(ops[0] > ops[1] && ops[1] > ops[2]) {
				t.Errorf("%s %d桁: Ops が単調に減らない %v", alg, digits, ops)
			}
		}
	}
}

// 途中状態のキャッシュの有無で結果と Ops が変わらないこと
func TestCacheIsTransparent(t *testing.T) {
	for _, alg := range []string{"archimedes", "leibniz", "euler_series"} {
		for _, step := range []int{1, 2, 3, 7, 7, 8, 5, 200, 201} {
			hot := run(t, alg, methodSchool, step, 30, 5)
			archCache, seriesCache = [2]*archState{}, [2]*seriesState{}
			cold := run(t, alg, methodSchool, step, 30, 5)
			hot.ReplayTime, cold.ReplayTime = 0, 0
			h, _ := json.Marshal(hot)
			c, _ := json.Marshal(cold)
			if string(h) != string(c) {
				t.Errorf("%s step=%d:\nhot  %s\ncold %s", alg, step, h, c)
			}
			if step%2 == 1 {
				run(t, alg, methodSchool, step, 30, 5)
			}
		}
	}
}

func TestExtremeInputs(t *testing.T) {
	big := math.MaxInt
	for alg := range digitCaps {
		for _, q := range [][3]int{{0, 0, 0}, {-5, -5, -5}, {math.MinInt, math.MinInt, math.MinInt}, {1, 1, 1}, {big, 50, big}, {3, 50, big}, {big, 50, 1}} {
			r := run(t, alg, methodFFT, q[0], q[1], q[2])
			checkHead(t, alg, r)
		}
	}
	for _, alg := range []string{"archimedes", "leibniz", "euler_series"} {
		checkHead(t, alg, run(t, alg, methodFFT, 10, big, big/2))
	}
	if r := Compute(Request{Algorithm: "unknown"}); r.Err == "" {
		t.Error("未知のアルゴリズムがエラーにならない")
	}
	if r := Compute(Request{MulMethod: "unknown"}); r.Err == "" {
		t.Error("未知の乗算方式がエラーにならない")
	}
	// 誤差が float64 の下限より小さくても指数は有限
	if e := run(t, "chudnovsky", methodFFT, 1<<30, 2000, 0).ErrorExponent; e > -1990 || math.IsInf(e, 0) {
		t.Errorf("ErrorExponent=%v", e)
	}
}

// 収束途中の結果も、80桁より先まで正しく π を挟み、誤った桁を確定させないこと
func TestPartialConvergenceAgainstReference(t *testing.T) {
	const digits = 2000
	ref := run(t, "chudnovsky", methodFFT, 1<<30, 3000, 0).VerifiedPrefix
	if m := run(t, "machin", methodKaratsub, 1<<30, 3000, 0).VerifiedPrefix; ref[:2990] != m[:2990] {
		t.Fatal("基準値が2公式で一致しない")
	}
	ref = ref[:digits+2]
	for _, tc := range []struct {
		alg         string
		steps, step int // 段数と、1段あたりの項数
	}{{"machin", 60, 25}, {"chudnovsky", 145, 1}, {"gauss_legendre", 11, 1}, {"euler_series", 70, 100}} {
		for i := 1; i <= tc.steps; i++ {
			r := run(t, tc.alg, methodKaratsub, i, digits, tc.step)
			if !strings.HasPrefix(ref, r.VerifiedPrefix) {
				t.Fatalf("%s step=%d: 確定桁に誤り", tc.alg, i)
			}
			if r.LowerBound > ref || r.UpperBound < ref {
				t.Fatalf("%s step=%d: 上下限が π を挟んでいない", tc.alg, i)
			}
		}
	}
}
