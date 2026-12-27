package utils

import (
	"errors"
	"math"
	"strings"
)

const MaxMoneyMinorUnits int64 = 999999999999 // 9,999,999,999.99 (DECIMAL(12,2))

var SupportedCurrencies = map[string]bool{
	"AZN": true,
	"USD": true,
	"EUR": true,
}

func IsSupportedCurrency(code string) bool {
	return SupportedCurrencies[strings.ToUpper(strings.TrimSpace(code))]
}

func ToMinorUnits(amount float64) int64 {
	return int64(math.Round(amount * 100))
}

func FromMinorUnits(minor int64) float64 {
	val := float64(minor) / 100.0
	if val == 0 {
		return 0 // avoid -0.0
	}
	return val
}

func RoundTo2(val float64) float64 {
	r := math.Round(val*100) / 100
	if r == 0 {
		return 0
	}
	return r
}

func ValidateMoneyAmount(amount float64, allowZero bool, allowNegative bool) (int64, error) {
	if math.IsNaN(amount) || math.IsInf(amount, 0) {
		return 0, errors.New("amount must be a finite number")
	}
	if math.Abs(amount) > float64(MaxMoneyMinorUnits)/100.0+1e-9 {
		return 0, errors.New("amount exceeds maximum supported DECIMAL(12,2) value")
	}
	scaled := amount * 100
	rounded := math.Round(scaled)
	if math.Abs(scaled-rounded) > 1e-6 {
		return 0, errors.New("amount must have at most 2 decimal places")
	}
	minor := int64(rounded)
	if minor > MaxMoneyMinorUnits || minor < -MaxMoneyMinorUnits {
		return 0, errors.New("amount exceeds maximum supported DECIMAL(12,2) value")
	}
	if !allowNegative && minor < 0 {
		return 0, errors.New("amount cannot be negative")
	}
	if !allowZero && minor == 0 {
		return 0, errors.New("amount must be greater than zero")
	}
	return minor, nil
}

func ConvertToMinorUnits(amount float64, fromCurrency, toCurrency string) (int64, error) {
	converted, err := ConvertCurrency(amount, fromCurrency, toCurrency)
	if err != nil {
		return 0, err
	}
	return ToMinorUnits(converted), nil
}
