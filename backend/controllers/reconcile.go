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

type ReconcileAccountInput struct {
	ActualBalance *float64 `json:"actualBalance" binding:"required"`
	CategoryID    *uint    `json:"categoryId"`
	Note          string   `json:"note"`
}

type ReconcileAccountResponse struct {
	Status           string              `json:"status"`
	AlreadyBalanced  bool                `json:"alreadyBalanced"`
	AccountID        uint                `json:"accountId"`
	Currency         string              `json:"currency"`
	PreviousBalance  float64             `json:"previousBalance"`
	ActualBalance    float64             `json:"actualBalance"`
	Delta            float64             `json:"delta"`
	LastReconciledAt time.Time           `json:"lastReconciledAt"`
	Transaction      *models.Transaction `json:"transaction"`
}

// ReconcileAccount creates an adjustment ledger transaction so an account's
// pure-ledger balance matches the user's real-world balance.
func ReconcileAccount(c *gin.Context) {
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
		jsonError(c, http.StatusBadRequest, "INVALID_ACCOUNT_ID", "Invalid account ID")
		return
	}
	accountID := uint(id64)

	var input ReconcileAccountInput
	if err := c.ShouldBindJSON(&input); err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", err.Error())
		return
	}
	if input.ActualBalance == nil {
		jsonError(c, http.StatusBadRequest, "INVALID_INPUT", "actualBalance is required")
		return
	}

	actualMinor, err := utils.ValidateMoneyAmount(*input.ActualBalance, true, true)
	if err != nil {
		jsonError(c, http.StatusBadRequest, "INVALID_AMOUNT", err.Error())
		return
	}

	executeIdempotent(c, uid, rawBody, func(tx *gorm.DB) (int, any, error) {
		var account models.Account
		if err := lockForUpdate(tx).
			Where("id = ? AND user_id = ?", accountID, uid).
			First(&account).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return 0, nil, newHTTPError(http.StatusNotFound, "ACCOUNT_NOT_FOUND", "Account not found")
			}
			return 0, nil, err
		}

		if account.Type == models.Cash && actualMinor < 0 {
			return 0, nil, newHTTPError(http.StatusBadRequest, "CASH_NEGATIVE_BALANCE", "Cash accounts cannot be reconciled to a negative balance")
		}

		currentMinor, err := computeAccountBalanceMinor(tx, uid, account.ID)
		if err != nil {
			return 0, nil, err
		}

		deltaMinor := actualMinor - currentMinor
		now := time.Now().UTC()

		if err := tx.Model(&account).Update("last_reconciled_at", now).Error; err != nil {
			return 0, nil, err
		}

		if deltaMinor == 0 {
			return http.StatusOK, ReconcileAccountResponse{
				Status:           "NO_OP",
				AlreadyBalanced:  true,
				AccountID:        account.ID,
				Currency:         account.Currency,
				PreviousBalance:  utils.FromMinorUnits(currentMinor),
				ActualBalance:    utils.FromMinorUnits(actualMinor),
				Delta:            0,
				LastReconciledAt: now,
				Transaction:      nil,
			}, nil
		}

		var (
			txType      models.TransactionType
			amountMinor int64
			defaultSlug string
		)
		if deltaMinor < 0 {
			txType = models.Expense
			amountMinor = -deltaMinor
			defaultSlug = database.SlugExpenseBalanceAdjustment
		} else {
			txType = models.Income
			amountMinor = deltaMinor
			defaultSlug = database.SlugIncomeBalanceAdjustment
		}

		var catID *uint
		if input.CategoryID != nil {
			if err := validateUsableCategoryForUser(tx, uid, *input.CategoryID, txType); err != nil {
				if he := mapCategoryValidationError(err); he != nil {
					return 0, nil, he
				}
				return 0, nil, err
			}
			id := *input.CategoryID
			catID = &id
		} else {
			resolved, err := resolveSystemCategoryBySlug(tx, defaultSlug)
			if err != nil {
				return 0, nil, err
			}
			catID = resolved
		}

		desc := strings.TrimSpace(input.Note)
		if desc == "" {
			desc = "Balance Adjustment"
		}

		adjTx := models.Transaction{
			UserID:          uid,
			Amount:          utils.FromMinorUnits(amountMinor),
			Currency:        account.Currency,
			Type:            txType,
			Description:     desc,
			SourceAccountID: &account.ID,
			CategoryID:      catID,
			IsAdjustment:    true,
		}
		if err := tx.Create(&adjTx).Error; err != nil {
			return 0, nil, err
		}

		var loadedTx models.Transaction
		if err := tx.Where("id = ? AND user_id = ?", adjTx.ID, uid).
			Preload("Category", "user_id IS NULL OR user_id = ?", uid).
			Preload("Category.Parent", "user_id IS NULL OR user_id = ?", uid).
			First(&loadedTx).Error; err != nil {
			return 0, nil, err
		}
		if loadedTx.Category != nil {
			if err := hydrateCategoriesForUser(tx, uid, loadedTx.Category); err != nil {
				return 0, nil, err
			}
		}

		return http.StatusCreated, ReconcileAccountResponse{
			Status:           "ADJUSTED",
			AlreadyBalanced:  false,
			AccountID:        account.ID,
			Currency:         account.Currency,
			PreviousBalance:  utils.FromMinorUnits(currentMinor),
			ActualBalance:    utils.FromMinorUnits(actualMinor),
			Delta:            utils.FromMinorUnits(deltaMinor),
			LastReconciledAt: now,
			Transaction:      &loadedTx,
		}, nil
	})
}
