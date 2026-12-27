package controllers

import (
	"errors"
	"finance-manager-backend/database"
	"finance-manager-backend/models"
	"finance-manager-backend/utils"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type CreateAccountInput struct {
	Name       string             `json:"name" binding:"required"`
	Balance    float64            `json:"balance" binding:"required"`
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

	account := models.Account{
		UserID:     uid,
		Name:       input.Name,
		Balance:    0, // Start at 0 for ledger tracking
		Currency:   input.Currency,
		Type:       input.Type,
		CardNumber: input.CardNumber,
	}

	tx := database.DB.Begin()
	if err := tx.Create(&account).Error; err != nil {
		tx.Rollback()
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create account"})
		return
	}

	// Create initial balance transaction if amount > 0
	if input.Balance > 0 {
		transaction := models.Transaction{
			UserID:          uid,
			Amount:          input.Balance,
			Currency:        input.Currency,
			Type:            models.Income,
			Description:     "Initial Balance",
			SourceAccountID: &account.ID,
		}
		if err := tx.Create(&transaction).Error; err != nil {
			tx.Rollback()
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create initial transaction"})
			return
		}
	}

	tx.Commit()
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
	var account models.Account
	if err := database.DB.Where("id = ? AND user_id = ?", id, uid).First(&account).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Account not found"})
		return
	}

	var input UpdateAccountInput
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
		// If user changes currency, we should also update the currency of the initial balance transaction if it exists
		database.DB.Model(&models.Transaction{}).
			Where("user_id = ? AND source_account_id = ? AND description = ?", uid, account.ID, "Initial Balance").
			Update("currency", *input.Currency)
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

	if err := database.DB.Model(&account).Updates(updates).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update account"})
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
	baseCurrency := c.DefaultQuery("baseCurrency", "AZN")

	var accounts []models.Account
	if err := database.DB.Where("user_id = ?", uid).Find(&accounts).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch accounts"})
		return
	}

	var targets []models.Target
	if err := database.DB.Where("user_id = ?", uid).Find(&targets).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch targets"})
		return
	}

	var transactions []models.Transaction
	if err := database.DB.Where("user_id = ?", uid).Find(&transactions).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch transactions"})
		return
	}

	// Ledger Calculation
	accountBalances := make(map[uint]float64)
	targetBalances := make(map[uint]float64)

	for _, t := range transactions {
		switch t.Type {
		case models.Income:
			if t.SourceAccountID != nil {
				accountBalances[*t.SourceAccountID] += t.Amount
			}
		case models.Expense:
			if t.SourceAccountID != nil {
				accountBalances[*t.SourceAccountID] -= t.Amount
			}
		case models.Transfer:
			if t.SourceAccountID != nil {
				accountBalances[*t.SourceAccountID] -= t.Amount
			}
			if t.DestinationAccountID != nil {
				accountBalances[*t.DestinationAccountID] += t.Amount
			}
			if t.TargetID != nil {
				targetBalances[*t.TargetID] += t.Amount
			}
		}
	}

	var totalActualMoney float64 = 0
	var totalAssignedTargets float64 = 0

	// Sum Accounts in Base Currency
	for i := range accounts {
		// Override balance with ledger calculation
		accounts[i].Balance = accountBalances[accounts[i].ID]
		
		converted, err := utils.ConvertCurrency(accounts[i].Balance, accounts[i].Currency, baseCurrency)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Currency conversion error: " + err.Error()})
			return
		}
		totalActualMoney += converted
	}

	// Sum Targets in Base Currency
	for i := range targets {
		// Override assigned amount with ledger calculation
		targets[i].AssignedAmount = targetBalances[targets[i].ID]
		
		converted, err := utils.ConvertCurrency(targets[i].AssignedAmount, targets[i].Currency, baseCurrency)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Currency conversion error: " + err.Error()})
			return
		}
		totalAssignedTargets += converted
	}

	// The Core Formula!
	availableMoney := totalActualMoney - totalAssignedTargets

	c.JSON(http.StatusOK, gin.H{
		"baseCurrency":         baseCurrency,
		"totalActualMoney":     totalActualMoney,
		"totalAssignedTargets": totalAssignedTargets,
		"availableMoney":       availableMoney,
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

	if input.Amount <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Transaction amount must be greater than zero"})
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
		Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid)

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
