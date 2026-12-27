package controllers

import (
	"errors"
	"finance-manager-backend/database"
	"finance-manager-backend/models"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	errRecurringNotFound         = errors.New("recurring transaction not found")
	errRecurringInactive         = errors.New("recurring transaction is inactive")
	errRecurringAlreadyConfirmed = errors.New("recurring transaction already confirmed for this month")
)

type CreateRecurringInput struct {
	Amount               float64                `json:"amount" binding:"required"`
	Currency             string                 `json:"currency" binding:"required"`
	Type                 models.TransactionType `json:"type" binding:"required"`
	Description          string                 `json:"description"`
	SourceAccountID      *uint                  `json:"sourceAccountId"`
	DestinationAccountID *uint                  `json:"destinationAccountId"`
	TargetID             *uint                  `json:"targetId"`
	CategoryID           *uint                  `json:"categoryId"`
	DayOfMonth           int                    `json:"dayOfMonth" binding:"required"`
}

func CreateRecurring(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	var input CreateRecurringInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if isLoanTxType(input.Type) {
		jsonError(c, http.StatusBadRequest, "LOAN_TYPE_DISALLOWED", "Loan transactions must be created via the /loans endpoints")
		return
	}

	if input.Amount <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Recurring transaction amount must be greater than zero"})
		return
	}

	if input.DayOfMonth < 1 || input.DayOfMonth > 31 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Day of month must be between 1 and 31"})
		return
	}

	switch input.Type {
	case models.Income, models.Expense:
		if input.SourceAccountID == nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Source account is required for income and expense recurring rules"})
			return
		}
		if input.DestinationAccountID != nil || input.TargetID != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Destination account and target are not allowed for income and expense recurring rules"})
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

	recurring := models.RecurringTransaction{
		UserID:               uid,
		Amount:               input.Amount,
		Currency:             input.Currency,
		Type:                 input.Type,
		Description:          input.Description,
		SourceAccountID:      input.SourceAccountID,
		DestinationAccountID: input.DestinationAccountID,
		TargetID:             input.TargetID,
		CategoryID:           input.CategoryID,
		DayOfMonth:           input.DayOfMonth,
		IsActive:             true,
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

		if err := tx.Create(&recurring).Error; err != nil {
			return err
		}

		if recurring.CategoryID != nil {
			if err := tx.Where("id = ? AND user_id = ?", recurring.ID, uid).
				Preload("Category", "user_id IS NULL OR user_id = ?", uid).
				Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid).
				First(&recurring).Error; err != nil {
				return err
			}
			if err := hydrateCategoriesForUser(tx, uid, recurring.Category); err != nil {
				return err
			}
		}

		return nil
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
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create recurring transaction"})
		}
		return
	}

	initCategoryTree(recurring.Category)
	c.JSON(http.StatusCreated, recurring)
}

func GetRecurring(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	recurring := []models.RecurringTransaction{}
	if err := database.DB.
		Where("user_id = ?", uid).
		Preload("Category", "user_id IS NULL OR user_id = ?", uid).
		Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid).
		Find(&recurring).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch recurring transactions"})
		return
	}

	if err := hydrateRecurringCategories(database.DB, uid, recurring); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch category customizations"})
		return
	}

	c.JSON(http.StatusOK, recurring)
}

func GetPendingRecurring(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	// Get all active recurring transactions for this user
	var recurring []models.RecurringTransaction
	if err := database.DB.
		Where("user_id = ? AND is_active = ?", uid, true).
		Preload("Category", "user_id IS NULL OR user_id = ?", uid).
		Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid).
		Find(&recurring).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch recurring transactions"})
		return
	}

	if err := hydrateRecurringCategories(database.DB, uid, recurring); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch category customizations"})
		return
	}

	now := time.Now().UTC()
	startOfMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	lastDay := time.Date(now.Year(), now.Month()+1, 0, 0, 0, 0, 0, time.UTC).Day()

	pending := []models.RecurringTransaction{}

	for _, r := range recurring {
		// Check if a transaction for this recurring rule already exists in this month
		var count int64
		database.DB.Model(&models.Transaction{}).
			Where("user_id = ? AND recurring_transaction_id = ? AND created_at >= ?", uid, r.ID, startOfMonth).
			Count(&count)

		if count == 0 {
			dueDay := r.DayOfMonth
			if dueDay > lastDay {
				dueDay = lastDay
			}
			// If it's the right day or past the day, it's pending
			if now.Day() >= dueDay {
				initCategoryTree(r.Category)
				pending = append(pending, r)
			}
		}
	}

	c.JSON(http.StatusOK, pending)
}

func ConfirmRecurring(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	id64, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || id64 == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid recurring transaction ID"})
		return
	}
	recurringID := uint(id64)

	var transaction models.Transaction
	err = database.DB.Transaction(func(tx *gorm.DB) error {
		var recurring models.RecurringTransaction
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			Where("id = ? AND user_id = ?", recurringID, uid).
			First(&recurring).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return errRecurringNotFound
			}
			return err
		}

		if !recurring.IsActive {
			return errRecurringInactive
		}

		now := time.Now().UTC()
		startOfMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)

		var count int64
		if err := tx.Model(&models.Transaction{}).
			Where("user_id = ? AND recurring_transaction_id = ? AND created_at >= ?", uid, recurring.ID, startOfMonth).
			Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return errRecurringAlreadyConfirmed
		}

		transaction = models.Transaction{
			UserID:                 uid,
			Amount:                 recurring.Amount,
			Currency:               recurring.Currency,
			Type:                   recurring.Type,
			Description:            recurring.Description,
			SourceAccountID:        recurring.SourceAccountID,
			DestinationAccountID:   recurring.DestinationAccountID,
			TargetID:               recurring.TargetID,
			CategoryID:             recurring.CategoryID,
			RecurringTransactionID: &recurring.ID,
		}

		if err := tx.Create(&transaction).Error; err != nil {
			return err
		}

		if transaction.CategoryID != nil {
			if err := tx.Where("id = ? AND user_id = ?", transaction.ID, uid).
				Preload("Category", "user_id IS NULL OR user_id = ?", uid).
				Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid).
				First(&transaction).Error; err != nil {
				return err
			}
			if err := hydrateCategoriesForUser(tx, uid, transaction.Category); err != nil {
				return err
			}
		}

		return nil
	})
	if err != nil {
		switch {
		case errors.Is(err, errRecurringNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "Recurring transaction not found"})
		case errors.Is(err, errRecurringInactive):
			c.JSON(http.StatusConflict, gin.H{"error": "Cannot confirm an inactive recurring rule"})
		case errors.Is(err, errRecurringAlreadyConfirmed):
			c.JSON(http.StatusConflict, gin.H{"error": "Recurring transaction already confirmed for this month"})
		default:
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to execute transaction"})
		}
		return
	}

	initCategoryTree(transaction.Category)
	c.JSON(http.StatusOK, transaction)
}
