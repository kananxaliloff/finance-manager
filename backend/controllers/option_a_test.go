package controllers

import (
	"bytes"
	"encoding/json"
	"finance-manager-backend/database"
	"finance-manager-backend/models"
	"finance-manager-backend/utils"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func setupTestEnv(t *testing.T) (*gin.Engine, uint, uint) {
	t.Helper()
	gin.SetMode(gin.TestMode)

	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", t.Name())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		t.Fatalf("failed to open sqlite memory db: %v", err)
	}

	if err := db.AutoMigrate(
		&models.User{},
		&models.Account{},
		&models.Target{},
		&models.CategoryIcon{},
		&models.Category{},
		&models.UserCategoryOverride{},
		&models.Loan{},
		&models.Transaction{},
		&models.RecurringTransaction{},
		&models.IdempotencyKey{},
	); err != nil {
		t.Fatalf("failed to migrate test db: %v", err)
	}

	if err := database.SeedReferenceData(db); err != nil {
		t.Fatalf("failed to seed reference data: %v", err)
	}

	prevDB := database.DB
	database.DB = db
	t.Cleanup(func() {
		database.DB = prevDB
		utils.ResetRatesForTest()
		if sqlDB, err := db.DB(); err == nil {
			_ = sqlDB.Close()
		}
	})

	u1 := models.User{Email: "user1@example.com", PasswordHash: "hash1"}
	u2 := models.User{Email: "user2@example.com", PasswordHash: "hash2"}
	if err := db.Create(&u1).Error; err != nil {
		t.Fatalf("create user1: %v", err)
	}
	if err := db.Create(&u2).Error; err != nil {
		t.Fatalf("create user2: %v", err)
	}

	r := gin.New()
	auth := r.Group("/api/v1/finance")
	auth.Use(func(c *gin.Context) {
		switch c.GetHeader("X-Test-User") {
		case "2":
			c.Set("userID", u2.ID)
		default:
			c.Set("userID", u1.ID)
		}
		c.Next()
	})
	auth.GET("/dashboard", GetDashboard)
	auth.POST("/accounts", CreateAccount)
	auth.PATCH("/accounts/:id", UpdateAccount)
	auth.POST("/accounts/:id/reconcile", ReconcileAccount)
	auth.POST("/targets", CreateTarget)
	auth.POST("/transactions", CreateTransaction)
	auth.GET("/transactions", GetTransactions)
	auth.POST("/recurring", CreateRecurring)
	auth.GET("/cashflow", GetCashflow)
	auth.POST("/loans", CreateLoan)
	auth.GET("/loans", GetLoans)
	auth.GET("/loans/:id", GetLoan)
	auth.PATCH("/loans/:id", UpdateLoan)
	auth.DELETE("/loans/:id", DeleteLoan)
	auth.POST("/loans/:id/repayments", RecordLoanRepayment)
	auth.POST("/loans/:id/write-off", WriteOffLoan)

	return r, u1.ID, u2.ID
}

func doJSON(t *testing.T, r *gin.Engine, method, path string, body any, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func decodeJSON(t *testing.T, w *httptest.ResponseRecorder, dst any) {
	t.Helper()
	if err := json.Unmarshal(w.Body.Bytes(), dst); err != nil {
		t.Fatalf("failed to decode JSON response %q: %v", w.Body.String(), err)
	}
}

func findCategoryBySlug(t *testing.T, slug string) models.Category {
	t.Helper()
	var cat models.Category
	if err := database.DB.Where("user_id IS NULL AND slug = ?", slug).First(&cat).Error; err != nil {
		t.Fatalf("category slug %q not found: %v", slug, err)
	}
	return cat
}

func createTestAccount(t *testing.T, r *gin.Engine, name string, balance float64, currency string, accType models.AccountType, userHeader string) uint {
	t.Helper()
	headers := map[string]string{}
	if userHeader != "" {
		headers["X-Test-User"] = userHeader
	}
	w := doJSON(t, r, http.MethodPost, "/api/v1/finance/accounts", map[string]any{
		"name":     name,
		"balance":  balance,
		"currency": currency,
		"type":     accType,
	}, headers)
	if w.Code != http.StatusCreated {
		t.Fatalf("create account failed (%d): %s", w.Code, w.Body.String())
	}
	var resp struct {
		AccountID uint `json:"accountId"`
	}
	decodeJSON(t, w, &resp)
	return resp.AccountID
}

func TestMoneyHelpers(t *testing.T) {
	if !utils.IsSupportedCurrency(" azn ") || !utils.IsSupportedCurrency("USD") || !utils.IsSupportedCurrency("eur") {
		t.Fatal("expected AZN, USD, EUR to be supported")
	}
	if utils.IsSupportedCurrency("GBP") {
		t.Fatal("expected GBP to be unsupported")
	}
	if _, err := utils.ValidateMoneyAmount(math.NaN(), true, true); err == nil {
		t.Fatal("expected NaN to fail")
	}
	if _, err := utils.ValidateMoneyAmount(math.Inf(1), true, true); err == nil {
		t.Fatal("expected Inf to fail")
	}
	if _, err := utils.ValidateMoneyAmount(10.123, false, false); err == nil {
		t.Fatal("expected >2 decimal places to fail")
	}
	if _, err := utils.ValidateMoneyAmount(10000000000.00, false, false); err == nil {
		t.Fatal("expected value > DECIMAL(12,2) max to fail")
	}
	minor, err := utils.ValidateMoneyAmount(0.1+0.2, false, false)
	if err != nil || minor != 30 {
		t.Fatalf("expected 30 minor units for 0.1+0.2, got %d (err=%v)", minor, err)
	}
}

func TestReconcileAccountFlows(t *testing.T) {
	r, u1, _ := setupTestEnv(t)

	cashID := createTestAccount(t, r, "Wallet", 100.00, "AZN", models.Cash, "1")
	cardID := createTestAccount(t, r, "Main Card", 500.00, "AZN", models.Card, "1")
	otherUserAccID := createTestAccount(t, r, "Other Card", 200.00, "AZN", models.Card, "2")

	// 1. Cross-user IDOR returns 404
	w := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", otherUserAccID), map[string]any{
		"actualBalance": 50,
	}, map[string]string{"X-Test-User": "1"})
	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for IDOR reconcile, got %d: %s", w.Code, w.Body.String())
	}

	// 2. Negative CASH rejected
	w = doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cashID), map[string]any{
		"actualBalance": -10,
	}, nil)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for negative cash, got %d: %s", w.Code, w.Body.String())
	}

	// 3. Hide default expense Balance Adjustment category and verify default reconcile still succeeds
	expAdjCat := findCategoryBySlug(t, database.SlugExpenseBalanceAdjustment)
	if err := database.DB.Create(&models.UserCategoryOverride{
		UserID:     u1,
		CategoryID: expAdjCat.ID,
		IsHidden:   true,
	}).Error; err != nil {
		t.Fatalf("failed to hide Balance Adjustment: %v", err)
	}

	// delta < 0 with Idempotency-Key
	idemKey := "rec-key-1"
	w = doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cashID), map[string]any{
		"actualBalance": 80.25,
		"note":          "Recount wallet",
	}, map[string]string{"Idempotency-Key": idemKey})
	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201 for delta<0 reconcile, got %d: %s", w.Code, w.Body.String())
	}
	var rec1 ReconcileAccountResponse
	decodeJSON(t, w, &rec1)
	if rec1.Status != "ADJUSTED" || rec1.AlreadyBalanced || rec1.Delta != -19.75 || rec1.Transaction == nil {
		t.Fatalf("unexpected rec1: %+v", rec1)
	}
	if rec1.Transaction.Type != models.Expense || !rec1.Transaction.IsAdjustment || rec1.Transaction.CategoryID == nil || *rec1.Transaction.CategoryID != expAdjCat.ID {
		t.Fatalf("unexpected adjustment tx: %+v", rec1.Transaction)
	}

	// Replay same Idempotency-Key & payload
	wReplay := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cashID), map[string]any{
		"actualBalance": 80.25,
		"note":          "Recount wallet",
	}, map[string]string{"Idempotency-Key": idemKey})
	if wReplay.Code != http.StatusCreated || wReplay.Header().Get("Idempotency-Replayed") != "true" {
		t.Fatalf("expected replayed 201 with header, got %d header=%q body=%s", wReplay.Code, wReplay.Header().Get("Idempotency-Replayed"), wReplay.Body.String())
	}
	if wReplay.Body.String() != w.Body.String() {
		t.Fatalf("replayed body mismatch: %s vs %s", wReplay.Body.String(), w.Body.String())
	}

	// Same Idempotency-Key with different payload -> 409 Conflict
	wConflict := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cashID), map[string]any{
		"actualBalance": 75.00,
	}, map[string]string{"Idempotency-Key": idemKey})
	if wConflict.Code != http.StatusConflict {
		t.Fatalf("expected 409 conflict for reused key, got %d: %s", wConflict.Code, wConflict.Body.String())
	}

	// 4. Explicit custom categoryId checks: hidden rejected, wrong type rejected, valid accepted
	w = doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cashID), map[string]any{
		"actualBalance": 70.00,
		"categoryId":    expAdjCat.ID,
	}, nil)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for explicitly hidden categoryId, got %d: %s", w.Code, w.Body.String())
	}

	incSalaryCat := findCategoryBySlug(t, "common-inc-salary-payroll")
	w = doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cashID), map[string]any{
		"actualBalance": 70.00,
		"categoryId":    incSalaryCat.ID,
	}, nil)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for mismatched category type, got %d: %s", w.Code, w.Body.String())
	}

	// 5. delta > 0 with valid custom income category
	w = doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cashID), map[string]any{
		"actualBalance": 100.00,
		"categoryId":    incSalaryCat.ID,
	}, nil)
	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201 for delta>0 reconcile, got %d: %s", w.Code, w.Body.String())
	}
	var recPos ReconcileAccountResponse
	decodeJSON(t, w, &recPos)
	if recPos.Delta != 19.75 || recPos.Transaction == nil || recPos.Transaction.Type != models.Income || !recPos.Transaction.IsAdjustment {
		t.Fatalf("unexpected delta>0 response: %+v", recPos)
	}

	// 6. delta == 0 -> 200 NO_OP
	w = doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cashID), map[string]any{
		"actualBalance": 100.00,
	}, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 for NO_OP reconcile, got %d: %s", w.Code, w.Body.String())
	}
	var recNoop ReconcileAccountResponse
	decodeJSON(t, w, &recNoop)
	if recNoop.Status != "NO_OP" || !recNoop.AlreadyBalanced || recNoop.Delta != 0 || recNoop.Transaction != nil {
		t.Fatalf("unexpected NO_OP response: %+v", recNoop)
	}

	// 7. actualBalance: 0 allowed
	w = doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cashID), map[string]any{
		"actualBalance": 0,
	}, nil)
	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201 for actualBalance 0, got %d: %s", w.Code, w.Body.String())
	}

	// 8. Negative CARD balance allowed
	w = doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", cardID), map[string]any{
		"actualBalance": -50.50,
	}, nil)
	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201 for negative CARD balance, got %d: %s", w.Code, w.Body.String())
	}

	// 9. Float precision test: 0.1 + 0.2 == 0.30 -> NO_OP
	fpAccID := createTestAccount(t, r, "Precision", 0, "AZN", models.Cash, "1")
	doJSON(t, r, http.MethodPost, "/api/v1/finance/transactions", map[string]any{
		"amount": 0.1, "currency": "AZN", "type": "INCOME", "sourceAccountId": fpAccID,
	}, nil)
	doJSON(t, r, http.MethodPost, "/api/v1/finance/transactions", map[string]any{
		"amount": 0.2, "currency": "AZN", "type": "INCOME", "sourceAccountId": fpAccID,
	}, nil)
	w = doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/accounts/%d/reconcile", fpAccID), map[string]any{
		"actualBalance": 0.3,
	}, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 NO_OP for 0.1+0.2 vs 0.3, got %d: %s", w.Code, w.Body.String())
	}

	// 10. UpdateAccount blocks currency change when non-initial transactions exist
	w = doJSON(t, r, http.MethodPatch, fmt.Sprintf("/api/v1/finance/accounts/%d", fpAccID), map[string]any{
		"currency": "USD",
	}, nil)
	if w.Code != http.StatusConflict {
		t.Fatalf("expected 409 for currency change after tx, got %d: %s", w.Code, w.Body.String())
	}

	// Clean account (only initial balance) allows currency change
	cleanAccID := createTestAccount(t, r, "Clean", 100, "AZN", models.Card, "1")
	w = doJSON(t, r, http.MethodPatch, fmt.Sprintf("/api/v1/finance/accounts/%d", cleanAccID), map[string]any{
		"currency": "EUR",
	}, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 for currency change on clean account, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCashflowCalculationsAndRollups(t *testing.T) {
	r, u1, _ := setupTestEnv(t)
	utils.SetRatesForTest(map[string]float64{
		"USD": 1.0,
		"AZN": 1.7,
		"EUR": 0.9,
	})

	accAZN := createTestAccount(t, r, "AZN Card", 500, "AZN", models.Card, "1")
	accUSD := createTestAccount(t, r, "USD Card", 0, "USD", models.Card, "1")

	groceriesParent := findCategoryBySlug(t, "common-exp-groceries-market")
	supermarketSub := findCategoryBySlug(t, "common-exp-groceries-market-supermarket")
	expAdjCat := findCategoryBySlug(t, database.SlugExpenseBalanceAdjustment)
	incAdjCat := findCategoryBySlug(t, database.SlugIncomeBalanceAdjustment)
	salaryCat := findCategoryBySlug(t, "common-inc-salary-payroll")
	writeOffCat := findCategoryBySlug(t, database.SlugLoanWriteOff)

	now := time.Now().UTC()
	curMonth := now.Format("2006-01")
	pastMonthTime := time.Date(now.Year(), now.Month(), 1, 12, 0, 0, 0, time.UTC).AddDate(0, -1, 0)
	pastMonth := pastMonthTime.Format("2006-01")
	futureMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, 1, 0).Format("2006-01")

	// Seed legacy unflagged Initial Balance in current month (must be excluded from earned)
	database.DB.Create(&models.Transaction{
		UserID:           u1,
		Amount:           999,
		Currency:         "AZN",
		Type:             models.Income,
		Description:      "Initial Balance",
		SourceAccountID:  &accAZN,
		IsInitialBalance: false,
	})

	// Regular income: 1000 AZN
	database.DB.Create(&models.Transaction{
		UserID: u1, Amount: 1000, Currency: "AZN", Type: models.Income,
		SourceAccountID: &accAZN, CategoryID: &salaryCat.ID, Description: "Salary",
	})
	// Adjustment income: 50 AZN (excluded from earned, counted in adjustmentEarned)
	database.DB.Create(&models.Transaction{
		UserID: u1, Amount: 50, Currency: "AZN", Type: models.Income,
		SourceAccountID: &accAZN, CategoryID: &incAdjCat.ID, IsAdjustment: true, Description: "Balance Adjustment",
	})
	// Direct parent expense: 100 AZN (Groceries)
	database.DB.Create(&models.Transaction{
		UserID: u1, Amount: 100, Currency: "AZN", Type: models.Expense,
		SourceAccountID: &accAZN, CategoryID: &groceriesParent.ID, Description: "Market",
	})
	// Child subcategory expense: 100 USD -> 170 AZN (Supermarket under Groceries)
	database.DB.Create(&models.Transaction{
		UserID: u1, Amount: 100, Currency: "USD", Type: models.Expense,
		SourceAccountID: &accUSD, CategoryID: &supermarketSub.ID, Description: "Imported food",
	})
	// Adjustment expense: 30 AZN
	database.DB.Create(&models.Transaction{
		UserID: u1, Amount: 30, Currency: "AZN", Type: models.Expense,
		SourceAccountID: &accAZN, CategoryID: &expAdjCat.ID, IsAdjustment: true, Description: "Balance Adjustment",
	})
	// Loan write-off: 20 AZN (counted in trackedSpent + loanWriteOffSpent + spent)
	database.DB.Create(&models.Transaction{
		UserID: u1, Amount: 20, Currency: "AZN", Type: models.LoanWriteOff,
		CategoryID: &writeOffCat.ID, Description: "Forgiven loan",
	})
	// Excluded types: Transfer, LoanOut, LoanRepayment
	database.DB.Create(&models.Transaction{
		UserID: u1, Amount: 200, Currency: "AZN", Type: models.Transfer,
		SourceAccountID: &accAZN, DestinationAccountID: &accAZN, Description: "Transfer",
	})
	database.DB.Create(&models.Transaction{
		UserID: u1, Amount: 150, Currency: "AZN", Type: models.LoanOut,
		SourceAccountID: &accAZN, Description: "Lent",
	})
	database.DB.Create(&models.Transaction{
		UserID: u1, Amount: 40, Currency: "AZN", Type: models.LoanRepayment,
		DestinationAccountID: &accAZN, Description: "Repaid",
	})

	// Current month cashflow
	w := doJSON(t, r, http.MethodGet, fmt.Sprintf("/api/v1/finance/cashflow?month=%s&baseCurrency=AZN", curMonth), nil, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 cashflow, got %d: %s", w.Code, w.Body.String())
	}
	var cf CashflowResponse
	decodeJSON(t, w, &cf)

	if cf.Earned != 1000 || cf.AdjustmentEarned != 50 {
		t.Fatalf("unexpected earned=%v adjustmentEarned=%v", cf.Earned, cf.AdjustmentEarned)
	}
	// trackedSpent = 100 + 170 + 20 = 290; adjustmentSpent = 30; spent = 320
	if cf.TrackedSpent != 290 || cf.AdjustmentSpent != 30 || cf.LoanWriteOffSpent != 20 || cf.Spent != 320 {
		t.Fatalf("unexpected spent breakdown: %+v", cf)
	}
	if cf.NetCashflow != 680 {
		t.Fatalf("expected netCashflow 680, got %v", cf.NetCashflow)
	}
	if cf.LentOut != 150 || cf.RepaidIn != 40 {
		t.Fatalf("unexpected lentOut=%v repaidIn=%v", cf.LentOut, cf.RepaidIn)
	}
	if cf.SavingsRate == nil || *cf.SavingsRate != 68 {
		t.Fatalf("expected savingsRate 68, got %v", cf.SavingsRate)
	}
	if cf.BurnRatio == nil || *cf.BurnRatio != 32 {
		t.Fatalf("expected burnRatio 32, got %v", cf.BurnRatio)
	}
	if cf.PeriodStatus != "CURRENT" || cf.DaysElapsed != now.Day() {
		t.Fatalf("unexpected pace: status=%s elapsed=%d", cf.PeriodStatus, cf.DaysElapsed)
	}

	// Verify category rollup invariant: SUM(parents.amount) == spent
	var parentSumMinor int64
	var groceriesRollup *CashflowCategoryRollup
	for i := range cf.Categories {
		p := &cf.Categories[i]
		parentSumMinor += utils.ToMinorUnits(p.Amount)
		var subSumMinor int64
		for _, sub := range p.Subcategories {
			subSumMinor += utils.ToMinorUnits(sub.Amount)
		}
		if utils.ToMinorUnits(p.Amount) != utils.ToMinorUnits(p.DirectAmount)+subSumMinor {
			t.Fatalf("rollup invariant failed for %q: amount=%v direct=%v subs=%v", p.Name, p.Amount, p.DirectAmount, utils.FromMinorUnits(subSumMinor))
		}
		if p.CategoryID != nil && *p.CategoryID == groceriesParent.ID {
			groceriesRollup = p
		}
	}
	if parentSumMinor != utils.ToMinorUnits(cf.Spent) {
		t.Fatalf("expected parent sum %v == spent %v", utils.FromMinorUnits(parentSumMinor), cf.Spent)
	}
	if groceriesRollup == nil || groceriesRollup.Amount != 270 || groceriesRollup.DirectAmount != 100 || len(groceriesRollup.Subcategories) != 1 || groceriesRollup.Subcategories[0].Amount != 170 {
		t.Fatalf("unexpected groceries rollup: %+v", groceriesRollup)
	}

	// Past month with earned == 0 -> savingsRate & burnRatio MUST be JSON null
	database.DB.Create(&models.Transaction{
		Model:  gorm.Model{CreatedAt: pastMonthTime},
		UserID: u1, Amount: 60, Currency: "AZN", Type: models.Expense,
		SourceAccountID: &accAZN, Description: "Uncategorized past expense",
	})
	wPast := doJSON(t, r, http.MethodGet, fmt.Sprintf("/api/v1/finance/cashflow?month=%s&baseCurrency=AZN", pastMonth), nil, nil)
	if wPast.Code != http.StatusOK {
		t.Fatalf("expected 200 past cashflow, got %d: %s", wPast.Code, wPast.Body.String())
	}
	var rawPast map[string]any
	decodeJSON(t, wPast, &rawPast)
	if rawPast["savingsRate"] != nil || rawPast["burnRatio"] != nil {
		t.Fatalf("expected null savingsRate/burnRatio when earned==0, got %v / %v", rawPast["savingsRate"], rawPast["burnRatio"])
	}
	if rawPast["periodStatus"] != "PAST" || rawPast["monthElapsedPct"] != float64(100) {
		t.Fatalf("unexpected past period status: %+v", rawPast)
	}

	// Future month -> daysElapsed=0, monthElapsedPct=0
	wFuture := doJSON(t, r, http.MethodGet, fmt.Sprintf("/api/v1/finance/cashflow?month=%s&baseCurrency=AZN", futureMonth), nil, nil)
	if wFuture.Code != http.StatusOK {
		t.Fatalf("expected 200 future cashflow, got %d", wFuture.Code)
	}
	var cfFuture CashflowResponse
	decodeJSON(t, wFuture, &cfFuture)
	if cfFuture.PeriodStatus != "FUTURE" || cfFuture.DaysElapsed != 0 || cfFuture.MonthElapsedPct != 0 {
		t.Fatalf("unexpected future pace: %+v", cfFuture)
	}

	// Invalid month / currency
	if w := doJSON(t, r, http.MethodGet, "/api/v1/finance/cashflow?month=2025-13", nil, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid month, got %d", w.Code)
	}
	if w := doJSON(t, r, http.MethodGet, "/api/v1/finance/cashflow?baseCurrency=JPY", nil, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid currency, got %d", w.Code)
	}
}

func TestLoansLifecycleAndIsolation(t *testing.T) {
	r, _, _ := setupTestEnv(t)
	utils.SetRatesForTest(map[string]float64{
		"USD": 1.0,
		"AZN": 1.7,
		"EUR": 0.9,
	})

	aznAcc := createTestAccount(t, r, "AZN Card", 1000, "AZN", models.Card, "1")
	usdAcc := createTestAccount(t, r, "USD Card", 200, "USD", models.Card, "1")
	otherAcc := createTestAccount(t, r, "U2 Card", 500, "AZN", models.Card, "2")
	_ = otherAcc

	// Generic transaction and recurring reject LOAN_OUT
	if w := doJSON(t, r, http.MethodPost, "/api/v1/finance/transactions", map[string]any{
		"amount": 50, "currency": "AZN", "type": "LOAN_OUT", "sourceAccountId": aznAcc,
	}, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 LOAN_TYPE_DISALLOWED on transaction, got %d", w.Code)
	}
	if w := doJSON(t, r, http.MethodPost, "/api/v1/finance/recurring", map[string]any{
		"amount": 50, "currency": "AZN", "type": "LOAN_REPAYMENT", "sourceAccountId": aznAcc, "dayOfMonth": 1,
	}, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 LOAN_TYPE_DISALLOWED on recurring, got %d", w.Code)
	}

	// Create Loan with Idempotency-Key and dueDate = yesterday (overdue!)
	yesterday := time.Now().UTC().AddDate(0, 0, -1).Format("2006-01-02")
	w := doJSON(t, r, http.MethodPost, "/api/v1/finance/loans", map[string]any{
		"debtorName":      "Murad",
		"amount":          300,
		"sourceAccountId": aznAcc,
		"dueDate":         yesterday,
		"note":            "Trip split",
	}, map[string]string{"Idempotency-Key": "loan-create-1"})
	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201 create loan, got %d: %s", w.Code, w.Body.String())
	}
	var loan1 LoanResponse
	decodeJSON(t, w, &loan1)
	if loan1.Status != models.LoanOpen || loan1.RemainingAmount != 300 || !loan1.IsOverdue || len(loan1.Transactions) != 1 {
		t.Fatalf("unexpected loan1: %+v", loan1)
	}

	// Replay create loan -> no duplicate
	wRep := doJSON(t, r, http.MethodPost, "/api/v1/finance/loans", map[string]any{
		"debtorName":      "Murad",
		"amount":          300,
		"sourceAccountId": aznAcc,
		"dueDate":         yesterday,
		"note":            "Trip split",
	}, map[string]string{"Idempotency-Key": "loan-create-1"})
	if wRep.Code != http.StatusCreated || wRep.Header().Get("Idempotency-Replayed") != "true" {
		t.Fatalf("expected replayed create loan, got %d header=%q", wRep.Code, wRep.Header().Get("Idempotency-Replayed"))
	}

	// Check dashboard: aznAcc = 700, usdAcc = 200 (340 AZN) -> totalActualMoney = 1040, totalReceivables = 300
	wDash := doJSON(t, r, http.MethodGet, "/api/v1/finance/dashboard?baseCurrency=AZN", nil, nil)
	var dash map[string]any
	decodeJSON(t, wDash, &dash)
	if dash["totalActualMoney"] != float64(1040) || dash["availableMoney"] != float64(1040) || dash["totalReceivables"] != float64(300) {
		t.Fatalf("unexpected dashboard after loan: %+v", dash)
	}
	if dash["openLoansCount"] != float64(1) || dash["overdueLoansCount"] != float64(1) {
		t.Fatalf("unexpected loan counts in dashboard: %+v", dash)
	}

	// Cross-user IDOR checks on user 1's loan
	for _, tc := range []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, fmt.Sprintf("/api/v1/finance/loans/%d", loan1.ID), nil},
		{http.MethodPatch, fmt.Sprintf("/api/v1/finance/loans/%d", loan1.ID), map[string]any{"debtorName": "Hacked"}},
		{http.MethodDelete, fmt.Sprintf("/api/v1/finance/loans/%d", loan1.ID), nil},
		{http.MethodPost, fmt.Sprintf("/api/v1/finance/loans/%d/repayments", loan1.ID), map[string]any{"amount": 10, "destinationAccountId": otherAcc}},
		{http.MethodPost, fmt.Sprintf("/api/v1/finance/loans/%d/write-off", loan1.ID), map[string]any{"amount": 10}},
	} {
		wIDOR := doJSON(t, r, tc.method, tc.path, tc.body, map[string]string{"X-Test-User": "2"})
		if wIDOR.Code != http.StatusNotFound {
			t.Fatalf("expected 404 IDOR on %s %s, got %d: %s", tc.method, tc.path, wIDOR.Code, wIDOR.Body.String())
		}
	}

	// Patch dueDate to today -> NOT overdue
	today := time.Now().UTC().Format("2006-01-02")
	wPatch := doJSON(t, r, http.MethodPatch, fmt.Sprintf("/api/v1/finance/loans/%d", loan1.ID), map[string]any{
		"dueDate": today,
	}, nil)
	if wPatch.Code != http.StatusOK {
		t.Fatalf("expected 200 patch loan, got %d: %s", wPatch.Code, wPatch.Body.String())
	}
	var loanPatched LoanResponse
	decodeJSON(t, wPatch, &loanPatched)
	if loanPatched.IsOverdue {
		t.Fatalf("loan due TODAY must not be overdue: %+v", loanPatched)
	}

	// Repayment currency mismatch rejected
	wMismatch := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/loans/%d/repayments", loan1.ID), map[string]any{
		"amount": 50, "destinationAccountId": usdAcc,
	}, nil)
	if wMismatch.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 currency mismatch, got %d: %s", wMismatch.Code, wMismatch.Body.String())
	}

	// Over-repayment rejected
	wOver := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/loans/%d/repayments", loan1.ID), map[string]any{
		"amount": 300.01, "destinationAccountId": aznAcc,
	}, nil)
	if wOver.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 over-repayment, got %d: %s", wOver.Code, wOver.Body.String())
	}

	// Partial repayment of 120 with Idempotency-Key
	wRepay := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/loans/%d/repayments", loan1.ID), map[string]any{
		"amount": 120, "destinationAccountId": aznAcc,
	}, map[string]string{"Idempotency-Key": "repay-1"})
	if wRepay.Code != http.StatusCreated {
		t.Fatalf("expected 201 partial repayment, got %d: %s", wRepay.Code, wRepay.Body.String())
	}
	var afterRepay LoanResponse
	decodeJSON(t, wRepay, &afterRepay)
	if afterRepay.RepaidAmount != 120 || afterRepay.RemainingAmount != 180 || afterRepay.Status != models.LoanOpen || afterRepay.ProgressPct != 40 {
		t.Fatalf("unexpected afterRepay: %+v", afterRepay)
	}

	// Replay repayment -> no double-post
	wRepayDup := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/loans/%d/repayments", loan1.ID), map[string]any{
		"amount": 120, "destinationAccountId": aznAcc,
	}, map[string]string{"Idempotency-Key": "repay-1"})
	if wRepayDup.Header().Get("Idempotency-Replayed") != "true" {
		t.Fatalf("expected replayed repayment header")
	}

	// DELETE loan with repayment activity -> 409 LOAN_HAS_ACTIVITY
	wDelFail := doJSON(t, r, http.MethodDelete, fmt.Sprintf("/api/v1/finance/loans/%d", loan1.ID), nil, nil)
	if wDelFail.Code != http.StatusConflict {
		t.Fatalf("expected 409 delete loan with activity, got %d: %s", wDelFail.Code, wDelFail.Body.String())
	}

	// Over-write-off rejected
	wOverWO := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/loans/%d/write-off", loan1.ID), map[string]any{
		"amount": 200,
	}, nil)
	if wOverWO.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 over-write-off, got %d: %s", wOverWO.Code, wOverWO.Body.String())
	}

	// Full remaining write-off (nil amount -> writes off 180)
	wWO := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/loans/%d/write-off", loan1.ID), map[string]any{}, nil)
	if wWO.Code != http.StatusCreated {
		t.Fatalf("expected 201 write-off, got %d: %s", wWO.Code, wWO.Body.String())
	}
	var afterWO LoanResponse
	decodeJSON(t, wWO, &afterWO)
	if afterWO.Status != models.LoanWrittenOff || afterWO.WrittenOffAmount != 180 || afterWO.RemainingAmount != 0 || afterWO.ProgressPct != 100 {
		t.Fatalf("unexpected afterWO: %+v", afterWO)
	}

	// Cashflow reflects write-off (180), lentOut (300), repaidIn (120), earned (0), spent (180)
	curMonth := time.Now().UTC().Format("2006-01")
	wCF := doJSON(t, r, http.MethodGet, fmt.Sprintf("/api/v1/finance/cashflow?month=%s&baseCurrency=AZN", curMonth), nil, nil)
	var cf CashflowResponse
	decodeJSON(t, wCF, &cf)
	if cf.Earned != 0 || cf.Spent != 180 || cf.LoanWriteOffSpent != 180 || cf.LentOut != 300 || cf.RepaidIn != 120 {
		t.Fatalf("unexpected cashflow after write-off: %+v", cf)
	}

	// Dashboard: write-off did NOT change account balance (aznAcc = 1000 - 300 + 120 = 820, usdAcc = 340 -> 1160)
	wDash2 := doJSON(t, r, http.MethodGet, "/api/v1/finance/dashboard?baseCurrency=AZN", nil, nil)
	var dash2 map[string]any
	decodeJSON(t, wDash2, &dash2)
	if dash2["totalActualMoney"] != float64(1160) || dash2["totalReceivables"] != float64(0) {
		t.Fatalf("unexpected dashboard after write-off: %+v", dash2)
	}

	// Create a second loan, test full repayment -> SETTLED
	w2 := doJSON(t, r, http.MethodPost, "/api/v1/finance/loans", map[string]any{
		"debtorName": "Aysel", "amount": 50, "sourceAccountId": aznAcc,
	}, nil)
	var loan2 LoanResponse
	decodeJSON(t, w2, &loan2)
	wFullRepay := doJSON(t, r, http.MethodPost, fmt.Sprintf("/api/v1/finance/loans/%d/repayments", loan2.ID), map[string]any{
		"amount": 50, "destinationAccountId": aznAcc,
	}, nil)
	var loan2Settled LoanResponse
	decodeJSON(t, wFullRepay, &loan2Settled)
	if loan2Settled.Status != models.LoanSettled || loan2Settled.RemainingAmount != 0 {
		t.Fatalf("expected SETTLED loan2, got %+v", loan2Settled)
	}

	// Create a third loan with 0 activity and DELETE it -> restores account balance
	w3 := doJSON(t, r, http.MethodPost, "/api/v1/finance/loans", map[string]any{
		"debtorName": "Temp", "amount": 100, "sourceAccountId": aznAcc,
	}, nil)
	var loan3 LoanResponse
	decodeJSON(t, w3, &loan3)
	wDelOK := doJSON(t, r, http.MethodDelete, fmt.Sprintf("/api/v1/finance/loans/%d", loan3.ID), nil, nil)
	if wDelOK.Code != http.StatusOK {
		t.Fatalf("expected 200 delete clean loan, got %d: %s", wDelOK.Code, wDelOK.Body.String())
	}

	// GET /loans summary check: loan1 (WRITTEN_OFF 300/120/180) + loan2 (SETTLED 50/50/0)
	wList := doJSON(t, r, http.MethodGet, "/api/v1/finance/loans?status=ALL&baseCurrency=AZN", nil, nil)
	if wList.Code != http.StatusOK {
		t.Fatalf("expected 200 list loans, got %d: %s", wList.Code, wList.Body.String())
	}
	var listResp LoansListResponse
	decodeJSON(t, wList, &listResp)
	if listResp.Summary.TotalPrincipal != 350 || listResp.Summary.TotalRepaid != 170 || listResp.Summary.TotalWrittenOff != 180 || listResp.Summary.TotalOwed != 0 {
		t.Fatalf("unexpected loans summary: %+v", listResp.Summary)
	}
	if listResp.Summary.OpenCount != 0 || listResp.Summary.SettledCount != 1 || listResp.Summary.WrittenOffCount != 1 {
		t.Fatalf("unexpected loans counts: %+v", listResp.Summary)
	}

	// Account balance after deleting loan3 must be back to 820 (+340 USD = 1160)
	wDash3 := doJSON(t, r, http.MethodGet, "/api/v1/finance/dashboard?baseCurrency=AZN", nil, nil)
	var dash3 map[string]any
	decodeJSON(t, wDash3, &dash3)
	if dash3["totalActualMoney"] != float64(1160) {
		t.Fatalf("expected totalActualMoney 1160 after deleting loan3, got %v", dash3["totalActualMoney"])
	}
}
