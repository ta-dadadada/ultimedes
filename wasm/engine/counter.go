package engine

// Ops の換算規則（1 Op = 十進1桁の加減算）
//
//   - 加減算           : 桁数ぶん
//   - 筆算の部分積     : 1桁×1桁 = 1 Op（九九は表引きとみなし、積の足し込みを数える）
//   - NTT の剰余乗算   : 約20桁×20桁の積 400 + シフトと加減算だけで済む剰余還元 40
//   - NTT の剰余加減算 : 20桁ぶん
//
// 見積もり式ではなく、実際に走った演算カーネルが自分の処理量を加算していく。
// NTT の回転因子表と十進文字列への整形は、計算本体ではないため数えない。
const (
	opsPerLimb     = limbDigits
	opsPerLimbMul  = limbDigits * limbDigits
	opsPerModMul   = 440
	opsPerModAdd   = 20
	seedMaxDigits  = 14 // float64 の初期値だけで足りる桁数
	kindAdd        = 0
	kindMul        = 1
	kindDiv        = 2
	kindSqrt       = 3
	numOpKinds     = 4
	methodSchool   = "schoolbook"
	methodKaratsub = "karatsuba"
	methodFFT      = "fft"
)

// arith は乗算方式と Ops カウンタを持つ演算コンテキスト。
type arith struct {
	method string
	ops    int64
	// counts は多倍長演算としての回数。除算や平方根の内部で使う乗算は
	// ops には入るが、回数としては数えない（黒板の「平方根×1 ＋ 除算×1」表示用）。
	counts [numOpKinds]int64
	nested int
}

func (c *arith) tick(kind int) {
	if c.nested == 0 {
		c.counts[kind]++
	}
}

func (c *arith) reset() {
	c.ops = 0
	c.counts = [numOpKinds]int64{}
}

// cost は計測結果のスナップショット。
type cost struct {
	ops    int64
	counts [numOpKinds]int64
}

func (c *arith) cost() cost { return cost{c.ops, c.counts} }

func (k cost) breakdown() OpBreakdown {
	return OpBreakdown{
		AddSub: k.counts[kindAdd],
		Mul:    k.counts[kindMul],
		Div:    k.counts[kindDiv],
		Sqrt:   k.counts[kindSqrt],
	}
}
