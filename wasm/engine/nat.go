package engine

// 自然数は 10^8 基数のリトルエンディアン []uint32 で表す。
// 十進基数なので桁数の計数が正確になり、文字列化も O(D) で済む。
const (
	limbDigits = 8
	limbBase   = 100000000
)

var pow10 = [...]uint32{1, 10, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000}

// limbLen は1リムの十進桁数を返す（0 は 0 桁）。
func limbLen(v uint32) int {
	n := 0
	for n < limbDigits && v >= pow10[n] {
		n++
	}
	return n
}

// trim は上位のゼロリムを取り除く。
func trim(a []uint32) []uint32 {
	for len(a) > 0 && a[len(a)-1] == 0 {
		a = a[:len(a)-1]
	}
	return a
}

// sigDigits は両端のゼロを除いた有効桁数を返す。
func sigDigits(a []uint32) int {
	a = trim(a)
	for len(a) > 0 && a[0] == 0 {
		a = a[1:]
	}
	if len(a) == 0 {
		return 0
	}
	zeros := 0
	for v := a[0]; v%10 == 0; v /= 10 {
		zeros++
	}
	return (len(a)-1)*limbDigits + limbLen(a[len(a)-1]) - zeros
}

func cmpNat(a, b []uint32) int {
	a, b = trim(a), trim(b)
	if len(a) != len(b) {
		if len(a) < len(b) {
			return -1
		}
		return 1
	}
	for i := len(a) - 1; i >= 0; i-- {
		if a[i] != b[i] {
			if a[i] < b[i] {
				return -1
			}
			return 1
		}
	}
	return 0
}

// addTo は dst += b を行う。桁上がりは dst の範囲に収まる前提。
func addTo(dst, b []uint32) {
	var carry uint32
	for i, v := range b {
		s := dst[i] + v + carry
		carry = 0
		if s >= limbBase {
			s -= limbBase
			carry = 1
		}
		dst[i] = s
	}
	for i := len(b); carry != 0 && i < len(dst); i++ {
		s := dst[i] + 1
		carry = 0
		if s == limbBase {
			s = 0
			carry = 1
		}
		dst[i] = s
	}
}

// subFrom は dst -= b を行う（dst >= b が前提）。
func subFrom(dst, b []uint32) {
	var borrow uint32
	for i, v := range b {
		s := dst[i] + limbBase - v - borrow
		borrow = 1
		if s >= limbBase {
			s -= limbBase
			borrow = 0
		}
		dst[i] = s
	}
	for i := len(b); borrow != 0 && i < len(dst); i++ {
		if dst[i] == 0 {
			dst[i] = limbBase - 1
		} else {
			dst[i]--
			borrow = 0
		}
	}
}
