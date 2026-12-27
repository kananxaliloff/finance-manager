package controllers

import (
	"finance-manager-backend/database"
	"finance-manager-backend/models"
	"finance-manager-backend/utils"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

type CashflowSubcategoryRollup struct {
	CategoryID       uint    `json:"categoryId"`
	Name             string  `json:"name"`
	Icon             string  `json:"icon"`
	Color            string  `json:"color"`
	Amount           float64 `json:"amount"`
	SharePct         float64 `json:"sharePct"`
	TransactionCount int     `json:"transactionCount"`
}

type CashflowCategoryRollup struct {
	CategoryID           *uint                       `json:"categoryId"`
	Name                 string                      `json:"name"`
	Icon                 string                      `json:"icon"`
	Color                string                      `json:"color"`
	Amount               float64                     `json:"amount"`
	DirectAmount         float64                     `json:"directAmount"`
	SharePct             float64                     `json:"sharePct"`
	TransactionCount     int                         `json:"transactionCount"`
	IsAdjustmentCategory bool                        `json:"isAdjustmentCategory"`
	Subcategories        []CashflowSubcategoryRollup `json:"subcategories"`
}

type CashflowResponse struct {
	Month                 string                   `json:"month"`
	BaseCurrency          string                   `json:"baseCurrency"`
	Earned                float64                  `json:"earned"`
	AdjustmentEarned      float64                  `json:"adjustmentEarned"`
	Spent                 float64                  `json:"spent"`
	TrackedSpent          float64                  `json:"trackedSpent"`
	AdjustmentSpent       float64                  `json:"adjustmentSpent"`
	LoanWriteOffSpent     float64                  `json:"loanWriteOffSpent"`
	NetCashflow           float64                  `json:"netCashflow"`
	SavingsRate           *float64                 `json:"savingsRate"`
	BurnRatio             *float64                 `json:"burnRatio"`
	LentOut               float64                  `json:"lentOut"`
	RepaidIn              float64                  `json:"repaidIn"`
	IncomeCount           int                      `json:"incomeCount"`
	ExpenseCount          int                      `json:"expenseCount"`
	PeriodStatus          string                   `json:"periodStatus"`
	DaysElapsed           int                      `json:"daysElapsed"`
	DaysInMonth           int                      `json:"daysInMonth"`
	MonthElapsedPct       float64                  `json:"monthElapsedPct"`
	DailyAverageSpent     *float64                 `json:"dailyAverageSpent"`
	ProjectedMonthlySpent *float64                 `json:"projectedMonthlySpent"`
	Categories            []CashflowCategoryRollup `json:"categories"`
}

type subBucket struct {
	categoryID       uint
	name             string
	icon             string
	color            string
	amountMinor      int64
	transactionCount int
}

type parentBucket struct {
	categoryID              *uint
	name                    string
	icon                    string
	color                   string
	amountMinor             int64
	directAmountMinor       int64
	transactionCount        int
	isBalanceAdjustmentSlug bool
	allAdjustment           bool
	subcategories           map[uint]*subBucket
}

// GetCashflow returns the monthly income vs spending breakdown, pace indicators,
// and parent/subcategory expense rollups converted to baseCurrency.
func GetCashflow(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	now := time.Now().UTC()
	monthStr := strings.TrimSpace(c.Query("month"))
	if monthStr == "" {
		monthStr = now.Format("2006-01")
	}
	parsedMonth, err := time.Parse("2006-01", monthStr)
	if len(monthStr) != 7 || err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_MONTH", "month must be in YYYY-MM format")
		return
	}

	baseCurrency := strings.ToUpper(strings.TrimSpace(c.DefaultQuery("baseCurrency", "AZN")))
	if !utils.IsSupportedCurrency(baseCurrency) {
		jsonError(c, http.StatusBadRequest, "INVALID_CURRENCY", "Unsupported currency; supported currencies are AZN, USD, EUR")
		return
	}

	startOfMonth := time.Date(parsedMonth.Year(), parsedMonth.Month(), 1, 0, 0, 0, 0, time.UTC)
	endOfMonth := startOfMonth.AddDate(0, 1, 0)

	var transactions []models.Transaction
	if err := database.DB.
		Where("user_id = ? AND created_at >= ? AND created_at < ?", uid, startOfMonth, endOfMonth).
		Preload("Category", "user_id IS NULL OR user_id = ?", uid).
		Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid).
		Find(&transactions).Error; err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch transactions")
		return
	}

	if err := hydrateTransactionCategories(database.DB, uid, transactions); err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch category customizations")
		return
	}

	var (
		earnedMinor            int64
		adjustmentEarnedMinor  int64
		trackedSpentMinor      int64
		adjustmentSpentMinor   int64
		loanWriteOffSpentMinor int64
		lentOutMinor           int64
		repaidInMinor          int64
		incomeCount            int
		expenseCount           int
	)

	buckets := make(map[uint]*parentBucket)
	getOrCreateBucket := func(cat *models.Category) *parentBucket {
		var key uint
		if cat != nil {
			key = cat.ID
		}
		if b, exists := buckets[key]; exists {
			return b
		}
		if cat == nil {
			b := &parentBucket{
				categoryID:    nil,
				name:          "Uncategorized",
				icon:          "tag",
				color:         "slate",
				allAdjustment: true,
				subcategories: make(map[uint]*subBucket),
			}
			buckets[key] = b
			return b
		}
		id := cat.ID
		isAdjSlug := cat.Slug != nil && *cat.Slug == database.SlugExpenseBalanceAdjustment
		b := &parentBucket{
			categoryID:              &id,
			name:                    cat.Name,
			icon:                    cat.Icon,
			color:                   cat.Color,
			isBalanceAdjustmentSlug: isAdjSlug,
			allAdjustment:           true,
			subcategories:           make(map[uint]*subBucket),
		}
		buckets[key] = b
		return b
	}

	addExpenseToBucket := func(t models.Transaction, amtMinor int64) {
		if t.Category == nil {
			b := getOrCreateBucket(nil)
			b.amountMinor += amtMinor
			b.directAmountMinor += amtMinor
			b.transactionCount++
			if !t.IsAdjustment {
				b.allAdjustment = false
			}
			return
		}

		if t.Category.ParentID != nil && t.Category.Parent != nil {
			p := getOrCreateBucket(t.Category.Parent)
			p.amountMinor += amtMinor
			p.transactionCount++
			if !t.IsAdjustment {
				p.allAdjustment = false
			}

			sub, exists := p.subcategories[t.Category.ID]
			if !exists {
				sub = &subBucket{
					categoryID: t.Category.ID,
					name:       t.Category.Name,
					icon:       t.Category.Icon,
					color:      t.Category.Color,
				}
				p.subcategories[t.Category.ID] = sub
			}
			sub.amountMinor += amtMinor
			sub.transactionCount++
			return
		}

		p := getOrCreateBucket(t.Category)
		p.amountMinor += amtMinor
		p.directAmountMinor += amtMinor
		p.transactionCount++
		if !t.IsAdjustment {
			p.allAdjustment = false
		}
	}

	for _, t := range transactions {
		amtMinor, err := utils.ConvertToMinorUnits(t.Amount, t.Currency, baseCurrency)
		if err != nil {
			jsonError(c, http.StatusServiceUnavailable, "FX_RATES_UNAVAILABLE", "Currency conversion error: "+err.Error())
			return
		}

		switch t.Type {
		case models.Income:
			if t.IsAdjustment {
				adjustmentEarnedMinor += amtMinor
			} else if t.IsInitialBalance || (t.Description == "Initial Balance" && t.CategoryID == nil) {
				// Exclude opening balances from monthly earned cashflow.
			} else {
				earnedMinor += amtMinor
				incomeCount++
			}
		case models.Expense:
			if t.IsAdjustment {
				adjustmentSpentMinor += amtMinor
			} else {
				trackedSpentMinor += amtMinor
			}
			expenseCount++
			addExpenseToBucket(t, amtMinor)
		case models.LoanWriteOff:
			trackedSpentMinor += amtMinor
			loanWriteOffSpentMinor += amtMinor
			expenseCount++
			addExpenseToBucket(t, amtMinor)
		case models.LoanOut:
			lentOutMinor += amtMinor
		case models.LoanRepayment:
			repaidInMinor += amtMinor
		case models.Transfer:
			// Internal account/target transfers are excluded from monthly cashflow.
		}
	}

	spentMinor := trackedSpentMinor + adjustmentSpentMinor
	netCashflowMinor := earnedMinor - spentMinor

	var savingsRate *float64
	var burnRatio *float64
	if earnedMinor > 0 {
		sr := utils.RoundTo2(float64(netCashflowMinor) / float64(earnedMinor) * 100)
		br := utils.RoundTo2(float64(spentMinor) / float64(earnedMinor) * 100)
		savingsRate = &sr
		burnRatio = &br
	}

	// Pace calculations
	currentMonthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	daysInMonth := time.Date(startOfMonth.Year(), startOfMonth.Month()+1, 0, 0, 0, 0, 0, time.UTC).Day()

	var (
		periodStatus          string
		daysElapsed           int
		monthElapsedPct       float64
		dailyAverageSpent     *float64
		projectedMonthlySpent *float64
	)

	spentFloat := utils.FromMinorUnits(spentMinor)

	if !endOfMonth.After(currentMonthStart) {
		periodStatus = "PAST"
		daysElapsed = daysInMonth
		monthElapsedPct = 100.0
		avg := utils.RoundTo2(spentFloat / float64(daysElapsed))
		proj := spentFloat
		dailyAverageSpent = &avg
		projectedMonthlySpent = &proj
	} else if startOfMonth.After(currentMonthStart) {
		periodStatus = "FUTURE"
		daysElapsed = 0
		monthElapsedPct = 0.0
	} else {
		periodStatus = "CURRENT"
		daysElapsed = now.Day()
		monthElapsedPct = utils.RoundTo2(float64(daysElapsed) / float64(daysInMonth) * 100)
		if daysElapsed > 0 {
			avg := utils.RoundTo2(spentFloat / float64(daysElapsed))
			proj := utils.RoundTo2(spentFloat / float64(daysElapsed) * float64(daysInMonth))
			dailyAverageSpent = &avg
			projectedMonthlySpent = &proj
		}
	}

	// Build sorted category rollups
	categories := make([]CashflowCategoryRollup, 0, len(buckets))
	for _, b := range buckets {
		subs := make([]CashflowSubcategoryRollup, 0, len(b.subcategories))
		for _, sb := range b.subcategories {
			var subShare float64
			if b.amountMinor > 0 {
				subShare = utils.RoundTo2(float64(sb.amountMinor) / float64(b.amountMinor) * 100)
			}
			subs = append(subs, CashflowSubcategoryRollup{
				CategoryID:       sb.categoryID,
				Name:             sb.name,
				Icon:             sb.icon,
				Color:            sb.color,
				Amount:           utils.FromMinorUnits(sb.amountMinor),
				SharePct:         subShare,
				TransactionCount: sb.transactionCount,
			})
		}
		sort.Slice(subs, func(i, j int) bool {
			if subs[i].Amount != subs[j].Amount {
				return subs[i].Amount > subs[j].Amount
			}
			return strings.ToLower(subs[i].Name) < strings.ToLower(subs[j].Name)
		})

		var share float64
		if spentMinor > 0 {
			share = utils.RoundTo2(float64(b.amountMinor) / float64(spentMinor) * 100)
		}

		categories = append(categories, CashflowCategoryRollup{
			CategoryID:           b.categoryID,
			Name:                 b.name,
			Icon:                 b.icon,
			Color:                b.color,
			Amount:               utils.FromMinorUnits(b.amountMinor),
			DirectAmount:         utils.FromMinorUnits(b.directAmountMinor),
			SharePct:             share,
			TransactionCount:     b.transactionCount,
			IsAdjustmentCategory: b.isBalanceAdjustmentSlug || b.allAdjustment,
			Subcategories:        subs,
		})
	}
	sort.Slice(categories, func(i, j int) bool {
		if categories[i].Amount != categories[j].Amount {
			return categories[i].Amount > categories[j].Amount
		}
		return strings.ToLower(categories[i].Name) < strings.ToLower(categories[j].Name)
	})

	c.JSON(http.StatusOK, CashflowResponse{
		Month:                 monthStr,
		BaseCurrency:          baseCurrency,
		Earned:                utils.FromMinorUnits(earnedMinor),
		AdjustmentEarned:      utils.FromMinorUnits(adjustmentEarnedMinor),
		Spent:                 spentFloat,
		TrackedSpent:          utils.FromMinorUnits(trackedSpentMinor),
		AdjustmentSpent:       utils.FromMinorUnits(adjustmentSpentMinor),
		LoanWriteOffSpent:     utils.FromMinorUnits(loanWriteOffSpentMinor),
		NetCashflow:           utils.FromMinorUnits(netCashflowMinor),
		SavingsRate:           savingsRate,
		BurnRatio:             burnRatio,
		LentOut:               utils.FromMinorUnits(lentOutMinor),
		RepaidIn:              utils.FromMinorUnits(repaidInMinor),
		IncomeCount:           incomeCount,
		ExpenseCount:          expenseCount,
		PeriodStatus:          periodStatus,
		DaysElapsed:           daysElapsed,
		DaysInMonth:           daysInMonth,
		MonthElapsedPct:       monthElapsedPct,
		DailyAverageSpent:     dailyAverageSpent,
		ProjectedMonthlySpent: projectedMonthlySpent,
		Categories:            categories,
	})
}
