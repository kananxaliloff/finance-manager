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

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type CreateAccountInput struct {
	Name       string             `json:"name" binding:"required"`
	Balance    float64            `json:"balance"`
	Currency   string             `json:"currency" binding:"required"`
	Type       models.AccountType `json:"type" binding:"required"`
	CardNumber *string            `json:"cardNumber" binding:"omitempty"`
}

type CreateTargetInput struct {
	Name           string            `json:"name" binding:"required"`
	AssignedAmount float64           `json:"assignedAmount" binding:"required"`
	Currency       string            `json:"currency" binding:"required"`
	Type           models.TargetType `json:"type" binding:"required"`
	Note           *string           `json:"note" binding:"omitempty"`
}

type UpdateAccountInput struct {
	Name       *string             `json:"name"`
	Currency   *string             `json:"currency"`
	Type       *models.AccountType `json:"type"`
	CardNumber *string             `json:"cardNumber"`
}

type UpdateTargetInput struct {
	Name     *string            `json:"name"`
	Currency *string            `json:"currency"`
	Type     *models.TargetType `json:"type"`
	Note     *string            `json:"note"`
}

type CreateTransactionInput struct {
	Amount               float64                `json:"amount" binding:"required"`
	Currency             string                 `json:"currency" binding:"required"`
	Type                 models.TransactionType `json:"type" binding:"required"`
	Description          string                 `json:"description"`
	SourceAccountID      *uint                  `json:"sourceAccountId"`
	DestinationAccountID *uint                  `json:"destinationAccountId"`
	TargetID             *uint                  `json:"targetId"`
	CategoryID           *uint                  `json:"categoryId"`
}

// CreateAccount adds a new bank or cash account
func CreateAccount(c *gin.Context) {
	// Extract userID from context (set by AuthMiddleware)
	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return
	}

	var input CreateAccountInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	// Cast float64 userID to uint (jwt mapclaims parses numbers as float64)
	var uid uint
	switch v := userID.(type) {
	case float64:
		uid = uint(v)
	case uint:
		uid = v
	default:
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Invalid user ID type"})
		return
	}

	currency := strings.ToUpper(strings.TrimSpace(input.Currency))
	if !utils.IsSupportedCurrency(currency) {
		jsonError(c, http.StatusBadRequest, "INVALID_CURRENCY", "Unsupported currency; supported currencies are AZN, USD, EUR")
		return
	}

	balanceMinor, err := utils.ValidateMoneyAmount(input.Balance, true, false)
	if err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_AMOUNT", err.Error())
		return
	}

	account := models.Account{
		UserID:     uid,
		Name:       input.Name,
		Balance:    0, // Start at 0 for ledger tracking
		Currency:   currency,
		Type:       input.Type,
		CardNumber: input.CardNumber,
	}

	if err := database.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&account).Error; err != nil {
			return err
		}

		// Create initial balance transaction if amount > 0
		if balanceMinor > 0 {
			transaction := models.Transaction{
				UserID:           uid,
				Amount:           utils.FromMinorUnits(balanceMinor),
				Currency:         currency,
				Type:             models.Income,
				Description:      "Initial Balance",
				SourceAccountID:  &account.ID,
				IsInitialBalance: true,
			}
			if err := tx.Create(&transaction).Error; err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to create account")
		return
	}

	c.JSON(http.StatusCreated, gin.H{"accountId": account.ID})
}

// CreateTarget adds a new savings target
func CreateTarget(c *gin.Context) {
	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return
	}

	var input CreateTargetInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	var uid uint
	switch v := userID.(type) {
	case float64:
		uid = uint(v)
	case uint:
		uid = v
	}

	target := models.Target{
		UserID:         uid,
		Name:           input.Name,
		AssignedAmount: 0, // Start at 0 for ledger tracking
		Currency:       input.Currency,
		Type:           input.Type,
		Note:           input.Note,
	}

	tx := database.DB.Begin()
	if err := tx.Create(&target).Error; err != nil {
		tx.Rollback()
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create target"})
		return
	}

	// If initial amount is provided, we treat it as an initial allocation
	if input.AssignedAmount > 0 {
		transaction := models.Transaction{
			UserID:      uid,
			Amount:      input.AssignedAmount,
			Currency:    input.Currency,
			Type:        models.Transfer,
			Description: "Initial Allocation",
			TargetID:    &target.ID,
		}
		if err := tx.Create(&transaction).Error; err != nil {
			tx.Rollback()
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create initial allocation transaction"})
			return
		}
	}

	tx.Commit()
	c.JSON(http.StatusCreated, gin.H{"targetId": target.ID})
}

// UpdateAccount modifies an existing account
func UpdateAccount(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	id64, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id64 == 0 {
		jsonError(c, http.StatusBadRequest, "INVALID_ACCOUNT_ID", "Invalid account ID")
		return
	}
	accountID := uint(id64)

	var input UpdateAccountInput
	if err := c.ShouldBindJSON(&input); err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", err.Error())
		return
	}

	var account models.Account
	err = database.DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", accountID, uid).First(&account).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return newHTTPError(http.StatusNotFound, "ACCOUNT_NOT_FOUND", "Account not found")
			}
			return err
		}

		updates := make(map[string]interface{})
		if input.Name != nil {
			updates["name"] = *input.Name
		}
		if input.Currency != nil {
			newCurr := strings.ToUpper(strings.TrimSpace(*input.Currency))
			if !utils.IsSupportedCurrency(newCurr) {
				return newHTTPError(http.StatusBadRequest, "INVALID_CURRENCY", "Unsupported currency; supported currencies are AZN, USD, EUR")
			}
			if newCurr != account.Currency {
				var nonInitCount int64
				if err := tx.Model(&models.Transaction{}).
					Where(
						"user_id = ? AND (source_account_id = ? OR destination_account_id = ?) AND NOT (is_initial_balance = ? OR (type = ? AND category_id IS NULL AND is_adjustment = ? AND description = ?))",
						uid, account.ID, account.ID, true, models.Income, false, "Initial Balance",
					).
					Count(&nonInitCount).Error; err != nil {
					return err
				}
				if nonInitCount > 0 {
					return newHTTPError(http.StatusConflict, "ACCOUNT_HAS_TRANSACTIONS", "Cannot change currency of an account that has transactions")
				}
				updates["currency"] = newCurr
				if err := tx.Model(&models.Transaction{}).
					Where(
						"user_id = ? AND source_account_id = ? AND (is_initial_balance = ? OR (type = ? AND category_id IS NULL AND is_adjustment = ? AND description = ?))",
						uid, account.ID, true, models.Income, false, "Initial Balance",
					).
					Update("currency", newCurr).Error; err != nil {
					return err
				}
			}
		}
		if input.Type != nil {
			updates["type"] = *input.Type
		}
		if input.CardNumber != nil {
			if *input.CardNumber == "" {
				updates["card_number"] = nil
			} else {
				updates["card_number"] = *input.CardNumber
			}
		}

		if len(updates) > 0 {
			if err := tx.Model(&account).Updates(updates).Error; err != nil {
				return err
			}
		}
		return tx.Where("id = ? AND user_id = ?", accountID, uid).First(&account).Error
	})
	if err != nil {
		var he *httpError
		if errors.As(err, &he) {
			jsonError(c, he.Status, he.Code, he.Message)
			return
		}
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to update account")
		return
	}

	c.JSON(http.StatusOK, account)
}

// UpdateTarget modifies an existing target
func UpdateTarget(c *gin.Context) {
	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return
	}

	var uid uint
	switch v := userID.(type) {
	case float64:
		uid = uint(v)
	case uint:
		uid = v
	}

	id := c.Param("id")
	var target models.Target
	if err := database.DB.Where("id = ? AND user_id = ?", id, uid).First(&target).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Target not found"})
		return
	}

	var input UpdateTargetInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	updates := make(map[string]interface{})
	if input.Name != nil {
		updates["name"] = *input.Name
	}
	if input.Currency != nil {
		updates["currency"] = *input.Currency
		// Update currency of initial allocation transaction
		database.DB.Model(&models.Transaction{}).
			Where("user_id = ? AND target_id = ? AND description = ?", uid, target.ID, "Initial Allocation").
			Update("currency", *input.Currency)
	}
	if input.Type != nil {
		updates["type"] = *input.Type
	}
	if input.Note != nil {
		if *input.Note == "" {
			updates["note"] = nil
		} else {
			updates["note"] = *input.Note
		}
	}

	if err := database.DB.Model(&target).Updates(updates).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update target"})
		return
	}

	c.JSON(http.StatusOK, target)
}

// GetDashboard returns the actual vs available money calculation in the requested base currency
func GetDashboard(c *gin.Context) {
	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return
	}

	var uid uint
	switch v := userID.(type) {
	case float64:
		uid = uint(v)
	case uint:
		uid = v
	}

	// Default base currency is AZN
	baseCurrency := strings.ToUpper(strings.TrimSpace(c.DefaultQuery("baseCurrency", "AZN")))
	if !utils.IsSupportedCurrency(baseCurrency) {
		jsonError(c, http.StatusBadRequest, "INVALID_CURRENCY", "Unsupported currency; supported currencies are AZN, USD, EUR")
		return
	}

	var accounts []models.Account
	if err := database.DB.Where("user_id = ?", uid).Find(&accounts).Error; err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch accounts")
		return
	}

	var targets []models.Target
	if err := database.DB.Where("user_id = ?", uid).Find(&targets).Error; err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch targets")
		return
	}

	accountBalancesMinor, targetBalancesMinor, err := computeLedgerBalancesMinor(database.DB, uid)
	if err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to compute ledger balances")
		return
	}

	var totalActualMinor int64
	var totalAssignedMinor int64

	// Sum Accounts in Base Currency using integer minor units
	for i := range accounts {
		balMinor := accountBalancesMinor[accounts[i].ID]
		accounts[i].Balance = utils.FromMinorUnits(balMinor)

		convertedMinor, err := utils.ConvertToMinorUnits(accounts[i].Balance, accounts[i].Currency, baseCurrency)
		if err != nil {
			jsonError(c, http.StatusServiceUnavailable, "FX_RATES_UNAVAILABLE", "Currency conversion error: "+err.Error())
			return
		}
		totalActualMinor += convertedMinor
	}

	// Sum Targets in Base Currency using integer minor units
	for i := range targets {
		assignedMinor := targetBalancesMinor[targets[i].ID]
		targets[i].AssignedAmount = utils.FromMinorUnits(assignedMinor)

		convertedMinor, err := utils.ConvertToMinorUnits(targets[i].AssignedAmount, targets[i].Currency, baseCurrency)
		if err != nil {
			jsonError(c, http.StatusServiceUnavailable, "FX_RATES_UNAVAILABLE", "Currency conversion error: "+err.Error())
			return
		}
		totalAssignedMinor += convertedMinor
	}

	// Informational Receivables Summary (never added to Actual Money or Available Money)
	var openLoans []models.Loan
	if err := database.DB.Where("user_id = ? AND status = ?", uid, models.LoanOpen).Find(&openLoans).Error; err != nil {
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to fetch loans")
		return
	}

	var totalReceivablesMinor int64
	openLoansCount := 0
	overdueLoansCount := 0
	if len(openLoans) > 0 {
		loanIDs := make([]uint, len(openLoans))
		for i, l := range openLoans {
			loanIDs[i] = l.ID
		}
		var loanTxs []models.Transaction
		if err := database.DB.Select("loan_id", "type", "amount").
			Where("user_id = ? AND loan_id IN ? AND type IN ?", uid, loanIDs, []models.TransactionType{models.LoanRepayment, models.LoanWriteOff}).
			Find(&loanTxs).Error; err != nil {
			jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to compute receivables")
			return
		}
		settledByLoan := make(map[uint]int64, len(openLoans))
		for _, lt := range loanTxs {
			if lt.LoanID != nil {
				settledByLoan[*lt.LoanID] += utils.ToMinorUnits(lt.Amount)
			}
		}

		now := time.Now().UTC()
		for _, l := range openLoans {
			principalMinor := utils.ToMinorUnits(l.PrincipalAmount)
			remainingMinor := principalMinor - settledByLoan[l.ID]
			if remainingMinor <= 0 {
				continue
			}
			openLoansCount++
			if isLoanOverdue(l.Status, l.DueDate, now) {
				overdueLoansCount++
			}
			convertedMinor, err := utils.ConvertToMinorUnits(utils.FromMinorUnits(remainingMinor), l.Currency, baseCurrency)
			if err != nil {
				jsonError(c, http.StatusServiceUnavailable, "FX_RATES_UNAVAILABLE", "Currency conversion error: "+err.Error())
				return
			}
			totalReceivablesMinor += convertedMinor
		}
	}

	// The Core Formula!
	availableMinor := totalActualMinor - totalAssignedMinor

	c.JSON(http.StatusOK, gin.H{
		"baseCurrency":         baseCurrency,
		"totalActualMoney":     utils.FromMinorUnits(totalActualMinor),
		"totalAssignedTargets": utils.FromMinorUnits(totalAssignedMinor),
		"availableMoney":       utils.FromMinorUnits(availableMinor),
		"totalReceivables":     utils.FromMinorUnits(totalReceivablesMinor),
		"openLoansCount":       openLoansCount,
		"overdueLoansCount":    overdueLoansCount,
		"accounts":             accounts,
		"targets":              targets,
	})
}

var (
	errSourceAccountNotFound      = errors.New("source account not found")
	errDestinationAccountNotFound = errors.New("destination account not found")
	errTargetNotFound             = errors.New("target not found")
	errCrossCurrencyTransfer      = errors.New("Cross-currency transfers are not supported yet; both accounts must share the same currency")
	errAccountCurrencyMismatch    = errors.New("transaction currency must match account currency")
	errTargetCurrencyMismatch     = errors.New("transaction currency must match target currency")
)

// CreateTransaction adds a new transaction and updates balances
func CreateTransaction(c *gin.Context) {
	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return
	}

	var input CreateTransactionInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if isLoanTxType(input.Type) {
		jsonError(c, http.StatusBadRequest, "LOAN_TYPE_DISALLOWED", "Loan transactions must be created via the /loans endpoints")
		return
	}

	if input.Amount <= 0 {
		jsonError(c, http.StatusBadRequest, "INVALID_AMOUNT", "Transaction amount must be greater than zero")
		return
	}

	if _, err := utils.ValidateMoneyAmount(input.Amount, false, false); err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_AMOUNT", err.Error())
		return
	}

	switch input.Type {
	case models.Income, models.Expense:
		if input.SourceAccountID == nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Source account is required for income and expense transactions"})
			return
		}
		if input.DestinationAccountID != nil || input.TargetID != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Destination account and target are not allowed for income and expense transactions"})
			return
		}
	case models.Transfer:
		if input.CategoryID != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Transfers cannot have a category"})
			return
		}
		isAccountTransfer := input.SourceAccountID != nil && input.DestinationAccountID != nil && input.TargetID == nil
		isTargetAllocation := input.SourceAccountID == nil && input.DestinationAccountID == nil && input.TargetID != nil
		if !isAccountTransfer && !isTargetAllocation {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Transfer must specify either both source and destination accounts or a target only"})
			return
		}
		if isAccountTransfer && *input.SourceAccountID == *input.DestinationAccountID {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Source and destination accounts must be different"})
			return
		}
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid transaction type"})
		return
	}

	var uid uint
	switch v := userID.(type) {
	case float64:
		uid = uint(v)
	case uint:
		uid = v
	default:
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Invalid user ID type"})
		return
	}

	transaction := models.Transaction{
		UserID:               uid,
		Amount:               input.Amount,
		Currency:             input.Currency,
		Type:                 input.Type,
		Description:          input.Description,
		SourceAccountID:      input.SourceAccountID,
		DestinationAccountID: input.DestinationAccountID,
		TargetID:             input.TargetID,
		CategoryID:           input.CategoryID,
	}

	err := database.DB.Transaction(func(tx *gorm.DB) error {
		switch input.Type {
		case models.Income, models.Expense:
			var sourceAcc models.Account
			if err := tx.Select("id", "currency").Where("id = ? AND user_id = ?", *input.SourceAccountID, uid).First(&sourceAcc).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return errSourceAccountNotFound
				}
				return err
			}
			if input.Currency != sourceAcc.Currency {
				return errAccountCurrencyMismatch
			}
			if input.CategoryID != nil {
				if err := validateUsableCategoryForUser(tx, uid, *input.CategoryID, input.Type); err != nil {
					return err
				}
			}
		case models.Transfer:
			if input.TargetID != nil {
				var target models.Target
				if err := tx.Select("id", "currency").Where("id = ? AND user_id = ?", *input.TargetID, uid).First(&target).Error; err != nil {
					if errors.Is(err, gorm.ErrRecordNotFound) {
						return errTargetNotFound
					}
					return err
				}
				if input.Currency != target.Currency {
					return errTargetCurrencyMismatch
				}
			} else {
				var sourceAcc models.Account
				if err := tx.Select("id", "currency").Where("id = ? AND user_id = ?", *input.SourceAccountID, uid).First(&sourceAcc).Error; err != nil {
					if errors.Is(err, gorm.ErrRecordNotFound) {
						return errSourceAccountNotFound
					}
					return err
				}
				var destAcc models.Account
				if err := tx.Select("id", "currency").Where("id = ? AND user_id = ?", *input.DestinationAccountID, uid).First(&destAcc).Error; err != nil {
					if errors.Is(err, gorm.ErrRecordNotFound) {
						return errDestinationAccountNotFound
					}
					return err
				}
				if sourceAcc.Currency != destAcc.Currency {
					return errCrossCurrencyTransfer
				}
				if input.Currency != sourceAcc.Currency {
					return errAccountCurrencyMismatch
				}
			}
		}

		return tx.Create(&transaction).Error
	})
	if err != nil {
		switch {
		case errors.Is(err, errSourceAccountNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "Source account not found"})
		case errors.Is(err, errDestinationAccountNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "Destination account not found"})
		case errors.Is(err, errTargetNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "Target not found"})
		case errors.Is(err, errCategoryNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "Category not found"})
		case errors.Is(err, errCategoryTypeMismatch):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Category type must match transaction type"})
		case errors.Is(err, errCategoryHidden):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Cannot assign a hidden category"})
		case errors.Is(err, errCrossCurrencyTransfer):
			c.JSON(http.StatusBadRequest, gin.H{"error": errCrossCurrencyTransfer.Error()})
		case errors.Is(err, errAccountCurrencyMismatch):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Transaction currency must match account currency"})
		case errors.Is(err, errTargetCurrencyMismatch):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Transaction currency must match target currency"})
		default:
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create transaction"})
		}
		return
	}

	c.JSON(http.StatusCreated, gin.H{"transactionId": transaction.ID})
}

// GetTransactions returns the transaction history for the user
func GetTransactions(c *gin.Context) {
	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return
	}

	var uid uint
	switch v := userID.(type) {
	case float64:
		uid = uint(v)
	case uint:
		uid = v
	}

	transactions := []models.Transaction{}
	query := database.DB.
		Where("user_id = ?", uid).
		Preload("Category", "user_id IS NULL OR user_id = ?", uid).
		Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid).
		Preload("Loan", "user_id = ?", uid)

	if categoryParam := strings.TrimSpace(c.Query("categoryId")); categoryParam != "" {
		if categoryParam == "none" {
			query = query.Where("category_id IS NULL")
		} else {
			parsedID64, err := strconv.ParseUint(categoryParam, 10, 64)
			if err != nil || parsedID64 == 0 {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid categoryId parameter"})
				return
			}
			parsedID := uint(parsedID64)

			var filterCat models.Category
			if err := database.DB.Select("id").
				Where("id = ? AND (user_id IS NULL OR user_id = ?)", parsedID, uid).
				First(&filterCat).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					c.JSON(http.StatusOK, []models.Transaction{})
					return
				}
				c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to resolve category filter"})
				return
			}

			var childIDs []uint
			if err := database.DB.Model(&models.Category{}).
				Where("parent_id = ? AND (user_id IS NULL OR user_id = ?)", parsedID, uid).
				Pluck("id", &childIDs).Error; err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to resolve category filter"})
				return
			}
			ids := append([]uint{parsedID}, childIDs...)
			query = query.Where("category_id IN ?", ids)
		}
	}

	if err := query.Order("created_at desc").Find(&transactions).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch transactions"})
		return
	}

	if err := hydrateTransactionCategories(database.DB, uid, transactions); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch category customizations"})
		return
	}

	c.JSON(http.StatusOK, transactions)
}
