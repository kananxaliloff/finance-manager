package controllers

import (
	"errors"
	"finance-manager-backend/database"
	"finance-manager-backend/models"
	"finance-manager-backend/utils"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type LoanTransactionDTO struct {
	ID          uint                   `json:"id"`
	Type        models.TransactionType `json:"type"`
	Amount      float64                `json:"amount"`
	Currency    string                 `json:"currency"`
	AccountID   *uint                  `json:"accountId"`
	AccountName string                 `json:"accountName"`
	Description string                 `json:"description"`
	Category    *models.Category       `json:"category"`
	CreatedAt   time.Time              `json:"createdAt"`
}

type LoanResponse struct {
	ID                uint                 `json:"id"`
	DebtorName        string               `json:"debtorName"`
	PrincipalAmount   float64              `json:"principalAmount"`
	RepaidAmount      float64              `json:"repaidAmount"`
	WrittenOffAmount  float64              `json:"writtenOffAmount"`
	RemainingAmount   float64              `json:"remainingAmount"`
	ProgressPct       float64              `json:"progressPct"`
	Currency          string               `json:"currency"`
	SourceAccountID   uint                 `json:"sourceAccountId"`
	SourceAccountName string               `json:"sourceAccountName"`
	LentAt            time.Time            `json:"lentAt"`
	DueDate           *time.Time           `json:"dueDate"`
	Note              *string              `json:"note"`
	Status            models.LoanStatus    `json:"status"`
	IsOverdue         bool                 `json:"isOverdue"`
	CreatedAt         time.Time            `json:"createdAt"`
	UpdatedAt         time.Time            `json:"updatedAt"`
	Transactions      []LoanTransactionDTO `json:"transactions"`
}

type LoanSummaryDTO struct {
	TotalOwed       float64 `json:"totalOwed"`
	TotalPrincipal  float64 `json:"totalPrincipal"`
	TotalRepaid     float64 `json:"totalRepaid"`
	TotalWrittenOff float64 `json:"totalWrittenOff"`
	OpenCount       int     `json:"openCount"`
	SettledCount    int     `json:"settledCount"`
	WrittenOffCount int     `json:"writtenOffCount"`
	OverdueCount    int     `json:"overdueCount"`
}

type LoansListResponse struct {
	BaseCurrency string         `json:"baseCurrency"`
	Summary      LoanSummaryDTO `json:"summary"`
	Loans        []LoanResponse `json:"loans"`
}

type CreateLoanInput struct {
	DebtorName      string  `json:"debtorName" binding:"required"`
	Amount          float64 `json:"amount" binding:"required"`
	Currency        string  `json:"currency"`
	SourceAccountID uint    `json:"sourceAccountId" binding:"required"`
	LentAt          *string `json:"lentAt"`
	DueDate         *string `json:"dueDate"`
	Note            *string `json:"note"`
}

type UpdateLoanInput struct {
	DebtorName   *string `json:"debtorName"`
	DueDate      *string `json:"dueDate"`
	ClearDueDate bool    `json:"clearDueDate"`
	Note         *string `json:"note"`
}

type RecordLoanRepaymentInput struct {
	Amount               float64 `json:"amount" binding:"required"`
	DestinationAccountID uint    `json:"destinationAccountId" binding:"required"`
	Note                 string  `json:"note"`
}

type WriteOffLoanInput struct {
	Amount     *float64 `json:"amount"`
	CategoryID *uint    `json:"categoryId"`
	Note       string   `json:"note"`
}

func parseFlexibleDate(raw string) (time.Time, error) {
	s := strings.TrimSpace(raw)
	if len(s) == 10 {
		t, err := time.Parse("2006-01-02", s)
		if err != nil {
			return time.Time{}, err
		}
		return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC), nil
	}
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		return time.Time{}, err
	}
	return t.UTC(), nil
}

func parseDueDateUTC(raw string) (*time.Time, error) {
	t, err := parseFlexibleDate(raw)
	if err != nil {
		return nil, err
	}
	dueUTC := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
	return &dueUTC, nil
}

func computeLoanTotalsMinor(tx *gorm.DB, uid uint, loanID uint, principalAmount float64) (repaidMinor int64, writtenOffMinor int64, remainingMinor int64, err error) {
	var txs []models.Transaction
	if err = tx.Select("type", "amount").
		Where("user_id = ? AND loan_id = ? AND type IN ?", uid, loanID, []models.TransactionType{models.LoanRepayment, models.LoanWriteOff}).
		Find(&txs).Error; err != nil {
		return 0, 0, 0, err
	}
	for _, t := range txs {
		amt := utils.ToMinorUnits(t.Amount)
		switch t.Type {
		case models.LoanRepayment:
			repaidMinor += amt
		case models.LoanWriteOff:
			writtenOffMinor += amt
		}
	}
	principalMinor := utils.ToMinorUnits(principalAmount)
	remainingMinor = principalMinor - repaidMinor - writtenOffMinor
	if remainingMinor < 0 {
		remainingMinor = 0
	}
	return repaidMinor, writtenOffMinor, remainingMinor, nil
}

func buildLoanResponse(tx *gorm.DB, uid uint, loan models.Loan, accountNames map[uint]string, loanTxs []models.Transaction, now time.Time) (LoanResponse, error) {
	if err := hydrateTransactionCategories(tx, uid, loanTxs); err != nil {
		return LoanResponse{}, err
	}

	var repaidMinor int64
	var writtenOffMinor int64
	txDTOs := make([]LoanTransactionDTO, 0, len(loanTxs))
	for _, t := range loanTxs {
		amtMinor := utils.ToMinorUnits(t.Amount)
		switch t.Type {
		case models.LoanRepayment:
			repaidMinor += amtMinor
		case models.LoanWriteOff:
			writtenOffMinor += amtMinor
		}

		var accID *uint
		var accName string
		switch t.Type {
		case models.LoanOut:
			if t.SourceAccountID != nil {
				id := *t.SourceAccountID
				accID = &id
				accName = accountNames[id]
			}
		case models.LoanRepayment:
			if t.DestinationAccountID != nil {
				id := *t.DestinationAccountID
				accID = &id
				accName = accountNames[id]
			}
		}

		txDTOs = append(txDTOs, LoanTransactionDTO{
			ID:          t.ID,
			Type:        t.Type,
			Amount:      t.Amount,
			Currency:    t.Currency,
			AccountID:   accID,
			AccountName: accName,
			Description: t.Description,
			Category:    t.Category,
			CreatedAt:   t.CreatedAt.UTC(),
		})
	}

	principalMinor := utils.ToMinorUnits(loan.PrincipalAmount)
	settledMinor := repaidMinor + writtenOffMinor
	remainingMinor := principalMinor - settledMinor
	if remainingMinor < 0 {
		remainingMinor = 0
	}

	var progressPct float64
	if principalMinor > 0 {
		progressPct = utils.RoundTo2(float64(settledMinor) / float64(principalMinor) * 100)
		if progressPct > 100 {
			progressPct = 100
		}
	}

	var dueDateUTC *time.Time
	if loan.DueDate != nil {
		d := loan.DueDate.UTC()
		dueDateUTC = &d
	}

	return LoanResponse{
		ID:                loan.ID,
		DebtorName:        loan.DebtorName,
		PrincipalAmount:   utils.FromMinorUnits(principalMinor),
		RepaidAmount:      utils.FromMinorUnits(repaidMinor),
		WrittenOffAmount:  utils.FromMinorUnits(writtenOffMinor),
		RemainingAmount:   utils.FromMinorUnits(remainingMinor),
		ProgressPct:       progressPct,
		Currency:          loan.Currency,
		SourceAccountID:   loan.SourceAccountID,
		SourceAccountName: accountNames[loan.SourceAccountID],
		LentAt:            loan.LentAt.UTC(),
		DueDate:           dueDateUTC,
		Note:              loan.Note,
		Status:            loan.Status,
		IsOverdue:         isLoanOverdue(loan.Status, dueDateUTC, now),
		CreatedAt:         loan.CreatedAt.UTC(),
		UpdatedAt:         loan.UpdatedAt.UTC(),
		Transactions:      txDTOs,
	}, nil
}

func loadLoanResponse(tx *gorm.DB, uid uint, loan models.Loan) (LoanResponse, error) {
	var accounts []models.Account
	if err := tx.Unscoped().Select("id", "name").Where("user_id = ?", uid).Find(&accounts).Error; err != nil {
		return LoanResponse{}, err
	}
	accountNames := make(map[uint]string, len(accounts))
	for _, a := range accounts {
		accountNames[a.ID] = a.Name
	}

	var loanTxs []models.Transaction
	if err := tx.
		Where("user_id = ? AND loan_id = ?", uid, loan.ID).
		Preload("Category", "user_id IS NULL OR user_id = ?", uid).
		Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid).
		Order("created_at ASC, id ASC").
		Find(&loanTxs).Error; err != nil {
		return LoanResponse{}, err
	}

	return buildLoanResponse(tx, uid, loan, accountNames, loanTxs, time.Now().UTC())
}

// CreateLoan records money lent from one of the user's accounts and creates a LOAN_OUT ledger entry.
func CreateLoan(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	rawBody, _, err := readRawBodyAndHash(c)
	if err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", "Failed to read request body")
		return
	}

	var input CreateLoanInput
	if err := c.ShouldBindJSON(&input); err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", err.Error())
		return
	}

	debtorName := strings.TrimSpace(input.DebtorName)
	if n := utf8.RuneCountInString(debtorName); n < 1 || n > 120 {
		jsonError(c, http.StatusBadRequest, "INVALID_DEBTOR_NAME", "debtorName must be between 1 and 120 characters")
		return
	}

	amountMinor, err := utils.ValidateMoneyAmount(input.Amount, false, false)
	if err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_AMOUNT", err.Error())
		return
	}

	if input.SourceAccountID == 0 {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", "sourceAccountId is required")
		return
	}

	lentAt := time.Now().UTC()
	if input.LentAt != nil && strings.TrimSpace(*input.LentAt) != "" {
		parsed, err := parseFlexibleDate(*input.LentAt)
		if err != nil {
			jsonError(c, http.StatusBadRequest, "INVALID_LENT_AT", "lentAt must be YYYY-MM-DD or RFC3339 format")
			return
		}
		lentAt = parsed
	}

	var dueDate *time.Time
	if input.DueDate != nil && strings.TrimSpace(*input.DueDate) != "" {
		parsed, err := parseDueDateUTC(*input.DueDate)
		if err != nil {
			jsonError(c, http.StatusBadRequest, "INVALID_DUE_DATE", "dueDate must be YYYY-MM-DD or RFC3339 format")
			return
		}
		dueDate = parsed
	}

	var note *string
	if input.Note != nil {
		trimmed := strings.TrimSpace(*input.Note)
		if trimmed != "" {
			note = &trimmed
		}
	}

	reqCurrency := strings.ToUpper(strings.TrimSpace(input.Currency))
	if reqCurrency != "" && !utils.IsSupportedCurrency(reqCurrency) {
		jsonError(c, http.StatusBadRequest, "INVALID_CURRENCY", "Unsupported currency; supported currencies are AZN, USD, EUR")
		return
	}

	executeIdempotent(c, uid, rawBody, func(tx *gorm.DB) (int, any, error) {
		var sourceAcc models.Account
		if err := lockForUpdate(tx).
			Where("id = ? AND user_id = ?", input.SourceAccountID, uid).
			First(&sourceAcc).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return 0, nil, newHTTPError(http.StatusNotFound, "ACCOUNT_NOT_FOUND", "Source account not found")
			}
			return 0, nil, err
		}

		if reqCurrency != "" && reqCurrency != sourceAcc.Currency {
			return 0, nil, newHTTPError(http.StatusBadRequest, "ACCOUNT_CURRENCY_MISMATCH", "Loan currency must match source account currency")
		}

		loan := models.Loan{
			UserID:          uid,
			DebtorName:      debtorName,
			PrincipalAmount: utils.FromMinorUnits(amountMinor),
			Currency:        sourceAcc.Currency,
			SourceAccountID: sourceAcc.ID,
			LentAt:          lentAt,
			DueDate:         dueDate,
			Note:            note,
			Status:          models.LoanOpen,
		}
		if err := tx.Create(&loan).Error; err != nil {
			return 0, nil, err
		}

		desc := "Loan to " + debtorName
		if note != nil {
			desc = *note
		}

		loanTx := models.Transaction{
			Model:           gorm.Model{CreatedAt: lentAt},
			UserID:          uid,
			Amount:          utils.FromMinorUnits(amountMinor),
			Currency:        sourceAcc.Currency,
			Type:            models.LoanOut,
			Description:     desc,
			SourceAccountID: &sourceAcc.ID,
			LoanID:          &loan.ID,
		}
		if err := tx.Create(&loanTx).Error; err != nil {
			return 0, nil, err
		}

		resp, err := loadLoanResponse(tx, uid, loan)
		if err != nil {
			return 0, nil, err
		}
		return http.StatusCreated, resp, nil
	})
}

// GetLoans returns the user's loans and a base-currency receivables summary.
func GetLoans(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	statusFilter := strings.ToUpper(strings.TrimSpace(c.DefaultQuery("status", "ALL")))
	if statusFilter != "ALL" &&
		statusFilter != string(models.LoanOpen) &&
		statusFilter != string(models.LoanSettled) &&
		statusFilter != string(models.LoanWrittenOff) {
		jsonError(c, http.StatusBadRequest, "INVALID_STATUS", "status must be ALL, OPEN, SETTLED, or WRITTEN_OFF")
		return
	}

	baseCurrency := strings.ToUpper(strings.TrimSpace(c.DefaultQuery("baseCurrency", "AZN")))
	if !utils.IsSupportedCurrency(baseCurrency) {
		jsonError(c, http.StatusBadRequest, "INVALID_CURRENCY", "Unsupported currency; supported currencies are AZN, USD, EUR")
		return
	}

	var loans []models.Loan
	if err := database.DB.
		Where("user_id = ?", uid).
		Order("created_at DESC, id DESC").
		Find(&loans).Error; err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch loans")
		return
	}

	var accounts []models.Account
	if err := database.DB.Unscoped().Select("id", "name").Where("user_id = ?", uid).Find(&accounts).Error; err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch accounts")
		return
	}
	accountNames := make(map[uint]string, len(accounts))
	for _, a := range accounts {
		accountNames[a.ID] = a.Name
	}

	txsByLoan := make(map[uint][]models.Transaction, len(loans))
	if len(loans) > 0 {
		loanIDs := make([]uint, len(loans))
		for i, l := range loans {
			loanIDs[i] = l.ID
		}
		var allTxs []models.Transaction
		if err := database.DB.
			Where("user_id = ? AND loan_id IN ?", uid, loanIDs).
			Preload("Category", "user_id IS NULL OR user_id = ?", uid).
			Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid).
			Order("created_at ASC, id ASC").
			Find(&allTxs).Error; err != nil {
			jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch loan transactions")
			return
		}
		for _, t := range allTxs {
			if t.LoanID != nil {
				txsByLoan[*t.LoanID] = append(txsByLoan[*t.LoanID], t)
			}
		}
	}

	now := time.Now().UTC()
	var (
		totalOwedMinor       int64
		totalPrincipalMinor  int64
		totalRepaidMinor     int64
		totalWrittenOffMinor int64
		summary              LoanSummaryDTO
	)

	result := make([]LoanResponse, 0, len(loans))
	for _, l := range loans {
		resp, err := buildLoanResponse(database.DB, uid, l, accountNames, txsByLoan[l.ID], now)
		if err != nil {
			jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to build loan response")
			return
		}

		// Summary always reflects all of the user's loans.
		pConv, err := utils.ConvertToMinorUnits(resp.PrincipalAmount, resp.Currency, baseCurrency)
		if err != nil {
			jsonError(c, http.StatusServiceUnavailable, "FX_RATES_UNAVAILABLE", "Currency conversion error: "+err.Error())
			return
		}
		rConv, err := utils.ConvertToMinorUnits(resp.RepaidAmount, resp.Currency, baseCurrency)
		if err != nil {
			jsonError(c, http.StatusServiceUnavailable, "FX_RATES_UNAVAILABLE", "Currency conversion error: "+err.Error())
			return
		}
		wConv, err := utils.ConvertToMinorUnits(resp.WrittenOffAmount, resp.Currency, baseCurrency)
		if err != nil {
			jsonError(c, http.StatusServiceUnavailable, "FX_RATES_UNAVAILABLE", "Currency conversion error: "+err.Error())
			return
		}
		totalPrincipalMinor += pConv
		totalRepaidMinor += rConv
		totalWrittenOffMinor += wConv

		switch resp.Status {
		case models.LoanOpen:
			summary.OpenCount++
			if resp.IsOverdue {
				summary.OverdueCount++
			}
			remConv, err := utils.ConvertToMinorUnits(resp.RemainingAmount, resp.Currency, baseCurrency)
			if err != nil {
				jsonError(c, http.StatusServiceUnavailable, "FX_RATES_UNAVAILABLE", "Currency conversion error: "+err.Error())
				return
			}
			totalOwedMinor += remConv
		case models.LoanSettled:
			summary.SettledCount++
		case models.LoanWrittenOff:
			summary.WrittenOffCount++
		}

		if statusFilter == "ALL" || string(resp.Status) == statusFilter {
			result = append(result, resp)
		}
	}

	summary.TotalOwed = utils.FromMinorUnits(totalOwedMinor)
	summary.TotalPrincipal = utils.FromMinorUnits(totalPrincipalMinor)
	summary.TotalRepaid = utils.FromMinorUnits(totalRepaidMinor)
	summary.TotalWrittenOff = utils.FromMinorUnits(totalWrittenOffMinor)

	c.JSON(http.StatusOK, LoansListResponse{
		BaseCurrency: baseCurrency,
		Summary:      summary,
		Loans:        result,
	})
}

// GetLoan returns a single loan with its full repayment/write-off transaction history.
func GetLoan(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	id64, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id64 == 0 {
		jsonError(c, http.StatusBadRequest, "INVALID_LOAN_ID", "Invalid loan ID")
		return
	}

	var loan models.Loan
	if err := database.DB.Where("id = ? AND user_id = ?", uint(id64), uid).First(&loan).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			jsonError(c, http.StatusNotFound, "LOAN_NOT_FOUND", "Loan not found")
			return
		}
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch loan")
		return
	}

	resp, err := loadLoanResponse(database.DB, uid, loan)
	if err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to build loan response")
		return
	}
	c.JSON(http.StatusOK, resp)
}

// UpdateLoan updates loan metadata only (debtorName, dueDate, clearDueDate, note).
func UpdateLoan(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	id64, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id64 == 0 {
		jsonError(c, http.StatusBadRequest, "INVALID_LOAN_ID", "Invalid loan ID")
		return
	}
	loanID := uint(id64)

	var input UpdateLoanInput
	if err := c.ShouldBindJSON(&input); err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", err.Error())
		return
	}

	var resp LoanResponse
	err = database.DB.Transaction(func(tx *gorm.DB) error {
		var loan models.Loan
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", loanID, uid).First(&loan).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return newHTTPError(http.StatusNotFound, "LOAN_NOT_FOUND", "Loan not found")
			}
			return err
		}

		updates := make(map[string]interface{})
		if input.DebtorName != nil {
			name := strings.TrimSpace(*input.DebtorName)
			if n := utf8.RuneCountInString(name); n < 1 || n > 120 {
				return newHTTPError(http.StatusBadRequest, "INVALID_DEBTOR_NAME", "debtorName must be between 1 and 120 characters")
			}
			updates["debtor_name"] = name
		}
		if input.ClearDueDate {
			updates["due_date"] = nil
		} else if input.DueDate != nil {
			trimmed := strings.TrimSpace(*input.DueDate)
			if trimmed == "" {
				updates["due_date"] = nil
			} else {
				parsed, err := parseDueDateUTC(trimmed)
				if err != nil {
					return newHTTPError(http.StatusBadRequest, "INVALID_DUE_DATE", "dueDate must be YYYY-MM-DD or RFC3339 format")
				}
				updates["due_date"] = parsed
			}
		}
		if input.Note != nil {
			trimmed := strings.TrimSpace(*input.Note)
			if trimmed == "" {
				updates["note"] = nil
			} else {
				updates["note"] = trimmed
			}
		}

		if len(updates) > 0 {
			if err := tx.Model(&loan).Updates(updates).Error; err != nil {
				return err
			}
		}

		if err := tx.Where("id = ? AND user_id = ?", loanID, uid).First(&loan).Error; err != nil {
			return err
		}

		var loadErr error
		resp, loadErr = loadLoanResponse(tx, uid, loan)
		return loadErr
	})
	if err != nil {
		var he *httpError
		if errors.As(err, &he) {
			jsonError(c, he.Status, he.Code, he.Message)
			return
		}
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to update loan")
		return
	}

	c.JSON(http.StatusOK, resp)
}

// DeleteLoan deletes a loan only if it has no repayments or write-offs, atomically
// soft-deleting both the loan and its LOAN_OUT transaction.
func DeleteLoan(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	id64, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id64 == 0 {
		jsonError(c, http.StatusBadRequest, "INVALID_LOAN_ID", "Invalid loan ID")
		return
	}
	loanID := uint(id64)

	err = database.DB.Transaction(func(tx *gorm.DB) error {
		var loan models.Loan
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", loanID, uid).First(&loan).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return newHTTPError(http.StatusNotFound, "LOAN_NOT_FOUND", "Loan not found")
			}
			return err
		}

		repaidMinor, writtenOffMinor, _, err := computeLoanTotalsMinor(tx, uid, loan.ID, loan.PrincipalAmount)
		if err != nil {
			return err
		}
		if repaidMinor > 0 || writtenOffMinor > 0 {
			return newHTTPError(http.StatusConflict, "LOAN_HAS_ACTIVITY", "Cannot delete a loan that has repayments or write-offs")
		}

		if err := tx.Where("user_id = ? AND loan_id = ? AND type = ?", uid, loan.ID, models.LoanOut).
			Delete(&models.Transaction{}).Error; err != nil {
			return err
		}
		return tx.Where("id = ? AND user_id = ?", loan.ID, uid).Delete(&models.Loan{}).Error
	})
	if err != nil {
		var he *httpError
		if errors.As(err, &he) {
			jsonError(c, he.Status, he.Code, he.Message)
			return
		}
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to delete loan")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"deleted": true,
		"loanId":  loanID,
	})
}

// RecordLoanRepayment records a partial or full repayment into a matching-currency account.
func RecordLoanRepayment(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	rawBody, _, err := readRawBodyAndHash(c)
	if err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", "Failed to read request body")
		return
	}

	id64, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id64 == 0 {
		jsonError(c, http.StatusBadRequest, "INVALID_LOAN_ID", "Invalid loan ID")
		return
	}
	loanID := uint(id64)

	var input RecordLoanRepaymentInput
	if err := c.ShouldBindJSON(&input); err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", err.Error())
		return
	}

	amountMinor, err := utils.ValidateMoneyAmount(input.Amount, false, false)
	if err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_AMOUNT", err.Error())
		return
	}
	if input.DestinationAccountID == 0 {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", "destinationAccountId is required")
		return
	}

	executeIdempotent(c, uid, rawBody, func(tx *gorm.DB) (int, any, error) {
		var loan models.Loan
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", loanID, uid).First(&loan).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return 0, nil, newHTTPError(http.StatusNotFound, "LOAN_NOT_FOUND", "Loan not found")
			}
			return 0, nil, err
		}

		_, _, remainingMinor, err := computeLoanTotalsMinor(tx, uid, loan.ID, loan.PrincipalAmount)
		if err != nil {
			return 0, nil, err
		}
		if loan.Status != models.LoanOpen || remainingMinor <= 0 {
			return 0, nil, newHTTPError(http.StatusConflict, "LOAN_ALREADY_CLOSED", "Loan is already settled or written off")
		}
		if amountMinor > remainingMinor {
			return 0, nil, newHTTPError(http.StatusBadRequest, "OVER_REPAYMENT", "Repayment amount exceeds remaining loan balance")
		}

		var destAcc models.Account
		if err := lockForUpdate(tx).
			Where("id = ? AND user_id = ?", input.DestinationAccountID, uid).
			First(&destAcc).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return 0, nil, newHTTPError(http.StatusNotFound, "ACCOUNT_NOT_FOUND", "Destination account not found")
			}
			return 0, nil, err
		}
		if destAcc.Currency != loan.Currency {
			return 0, nil, newHTTPError(http.StatusBadRequest, "ACCOUNT_CURRENCY_MISMATCH", "Destination account currency must match loan currency")
		}

		desc := strings.TrimSpace(input.Note)
		if desc == "" {
			desc = "Repayment from " + loan.DebtorName
		}

		repTx := models.Transaction{
			UserID:               uid,
			Amount:               utils.FromMinorUnits(amountMinor),
			Currency:             loan.Currency,
			Type:                 models.LoanRepayment,
			Description:          desc,
			DestinationAccountID: &destAcc.ID,
			LoanID:               &loan.ID,
		}
		if err := tx.Create(&repTx).Error; err != nil {
			return 0, nil, err
		}

		if remainingMinor-amountMinor == 0 {
			loan.Status = models.LoanSettled
			if err := tx.Model(&loan).Update("status", models.LoanSettled).Error; err != nil {
				return 0, nil, err
			}
		}

		resp, err := loadLoanResponse(tx, uid, loan)
		if err != nil {
			return 0, nil, err
		}
		return http.StatusCreated, resp, nil
	})
}

// WriteOffLoan writes off all or part of an open loan as a LOAN_WRITEOFF expense
// without mutating any bank/cash account balance.
func WriteOffLoan(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	rawBody, _, err := readRawBodyAndHash(c)
	if err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", "Failed to read request body")
		return
	}

	id64, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id64 == 0 {
		jsonError(c, http.StatusBadRequest, "INVALID_LOAN_ID", "Invalid loan ID")
		return
	}
	loanID := uint(id64)

	var input WriteOffLoanInput
	if len(strings.TrimSpace(string(rawBody))) > 0 {
		if err := c.ShouldBindJSON(&input); err != nil {
			jsonError(c, http.StatusBadRequest, "INVALID_INPUT", err.Error())
			return
		}
	}

	var requestedAmountMinor *int64
	if input.Amount != nil {
		m, err := utils.ValidateMoneyAmount(*input.Amount, false, false)
		if err != nil {
			jsonError(c, http.StatusBadRequest, "INVALID_AMOUNT", err.Error())
			return
		}
		requestedAmountMinor = &m
	}

	executeIdempotent(c, uid, rawBody, func(tx *gorm.DB) (int, any, error) {
		var loan models.Loan
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", loanID, uid).First(&loan).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return 0, nil, newHTTPError(http.StatusNotFound, "LOAN_NOT_FOUND", "Loan not found")
			}
			return 0, nil, err
		}

		_, _, remainingMinor, err := computeLoanTotalsMinor(tx, uid, loan.ID, loan.PrincipalAmount)
		if err != nil {
			return 0, nil, err
		}
		if loan.Status != models.LoanOpen || remainingMinor <= 0 {
			return 0, nil, newHTTPError(http.StatusConflict, "LOAN_ALREADY_CLOSED", "Loan is already settled or written off")
		}

		amountMinor := remainingMinor
		if requestedAmountMinor != nil {
			amountMinor = *requestedAmountMinor
		}
		if amountMinor > remainingMinor {
			return 0, nil, newHTTPError(http.StatusBadRequest, "OVER_WRITEOFF", "Write-off amount exceeds remaining loan balance")
		}

		var catID *uint
		if input.CategoryID != nil {
			if err := validateUsableCategoryForUser(tx, uid, *input.CategoryID, models.Expense); err != nil {
				if he := mapCategoryValidationError(err); he != nil {
					return 0, nil, he
				}
				return 0, nil, err
			}
			id := *input.CategoryID
			catID = &id
		} else {
			resolved, err := resolveSystemCategoryBySlug(tx, database.SlugLoanWriteOff)
			if err != nil {
				return 0, nil, err
			}
			catID = resolved
		}

		desc := strings.TrimSpace(input.Note)
		if desc == "" {
			desc = "Loan write-off: " + loan.DebtorName
		}

		woTx := models.Transaction{
			UserID:      uid,
			Amount:      utils.FromMinorUnits(amountMinor),
			Currency:    loan.Currency,
			Type:        models.LoanWriteOff,
			Description: desc,
			LoanID:      &loan.ID,
			CategoryID:  catID,
		}
		if err := tx.Create(&woTx).Error; err != nil {
			return 0, nil, err
		}

		if remainingMinor-amountMinor == 0 {
			loan.Status = models.LoanWrittenOff
			if err := tx.Model(&loan).Update("status", models.LoanWrittenOff).Error; err != nil {
				return 0, nil, err
			}
		}

		resp, err := loadLoanResponse(tx, uid, loan)
		if err != nil {
			return 0, nil, err
		}
		return http.StatusCreated, resp, nil
	})
}
