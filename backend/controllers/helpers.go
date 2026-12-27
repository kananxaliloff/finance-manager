package controllers

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"finance-manager-backend/database"
	"finance-manager-backend/models"
	"finance-manager-backend/utils"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type httpError struct {
	Status  int
	Code    string
	Message string
}

func (e *httpError) Error() string {
	return e.Message
}

func newHTTPError(status int, code, msg string) *httpError {
	return &httpError{Status: status, Code: code, Message: msg}
}

func jsonError(c *gin.Context, status int, code, msg string) {
	c.JSON(status, gin.H{
		"error": msg,
		"code":  code,
	})
}

func isLoanTxType(t models.TransactionType) bool {
	return t == models.LoanOut || t == models.LoanRepayment || t == models.LoanWriteOff
}

// lockForUpdate applies row-level FOR UPDATE locking only on PostgreSQL
// (SQLite does not support SELECT ... FOR UPDATE syntax).
func lockForUpdate(tx *gorm.DB) *gorm.DB {
	if tx != nil && tx.Dialector != nil && tx.Dialector.Name() == "postgres" {
		return tx.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	return tx
}

func computeAccountBalanceMinor(tx *gorm.DB, uid uint, accountID uint) (int64, error) {
	var txs []models.Transaction
	if err := tx.Select("type", "amount", "source_account_id", "destination_account_id").
		Where("user_id = ? AND (source_account_id = ? OR destination_account_id = ?)", uid, accountID, accountID).
		Find(&txs).Error; err != nil {
		return 0, err
	}

	var balance int64
	for _, t := range txs {
		amt := utils.ToMinorUnits(t.Amount)
		switch t.Type {
		case models.Income:
			if t.SourceAccountID != nil && *t.SourceAccountID == accountID {
				balance += amt
			}
		case models.Expense, models.LoanOut:
			if t.SourceAccountID != nil && *t.SourceAccountID == accountID {
				balance -= amt
			}
		case models.Transfer:
			if t.SourceAccountID != nil && *t.SourceAccountID == accountID {
				balance -= amt
			}
			if t.DestinationAccountID != nil && *t.DestinationAccountID == accountID {
				balance += amt
			}
		case models.LoanRepayment:
			if t.DestinationAccountID != nil && *t.DestinationAccountID == accountID {
				balance += amt
			}
		case models.LoanWriteOff:
			// Does not affect account balance.
		}
	}
	return balance, nil
}

func computeLedgerBalancesMinor(db *gorm.DB, uid uint) (map[uint]int64, map[uint]int64, error) {
	var txs []models.Transaction
	if err := db.Select("type", "amount", "source_account_id", "destination_account_id", "target_id").
		Where("user_id = ?", uid).
		Find(&txs).Error; err != nil {
		return nil, nil, err
	}

	accountBalances := make(map[uint]int64)
	targetBalances := make(map[uint]int64)

	for _, t := range txs {
		amt := utils.ToMinorUnits(t.Amount)
		switch t.Type {
		case models.Income:
			if t.SourceAccountID != nil {
				accountBalances[*t.SourceAccountID] += amt
			}
		case models.Expense, models.LoanOut:
			if t.SourceAccountID != nil {
				accountBalances[*t.SourceAccountID] -= amt
			}
		case models.Transfer:
			if t.SourceAccountID != nil {
				accountBalances[*t.SourceAccountID] -= amt
			}
			if t.DestinationAccountID != nil {
				accountBalances[*t.DestinationAccountID] += amt
			}
			if t.TargetID != nil {
				targetBalances[*t.TargetID] += amt
			}
		case models.LoanRepayment:
			if t.DestinationAccountID != nil {
				accountBalances[*t.DestinationAccountID] += amt
			}
		case models.LoanWriteOff:
			// Does not affect account or target balances.
		}
	}
	return accountBalances, targetBalances, nil
}

// resolveSystemCategoryBySlug finds an active global common category by slug,
// intentionally bypassing UserCategoryOverride.IsHidden for system workflows.
func resolveSystemCategoryBySlug(tx *gorm.DB, slug string) (*uint, error) {
	var cat models.Category
	if err := tx.Select("id").Where("user_id IS NULL AND slug = ?", slug).First(&cat).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	id := cat.ID
	return &id, nil
}

func readRawBodyAndHash(c *gin.Context) ([]byte, string, error) {
	if c.Request.Body == nil {
		sum := sha256.Sum256(nil)
		return nil, hex.EncodeToString(sum[:]), nil
	}
	raw, err := io.ReadAll(c.Request.Body)
	if err != nil {
		return nil, "", err
	}
	c.Request.Body = io.NopCloser(bytes.NewReader(raw))
	sum := sha256.Sum256(raw)
	return raw, hex.EncodeToString(sum[:]), nil
}

func executeIdempotent(c *gin.Context, uid uint, rawBody []byte, fn func(tx *gorm.DB) (int, any, error)) {
	key := strings.TrimSpace(c.GetHeader("Idempotency-Key"))
	if len(key) > 128 {
		jsonError(c, http.StatusBadRequest, "INVALID_IDEMPOTENCY_KEY", "Idempotency-Key must be at most 128 characters")
		return
	}

	hashSum := sha256.Sum256(rawBody)
	reqHash := hex.EncodeToString(hashSum[:])
	method := c.Request.Method
	path := c.Request.URL.Path

	var (
		replayed      bool
		finalStatus   int
		finalBodyByte []byte
	)

	err := database.DB.Transaction(func(tx *gorm.DB) error {
		now := time.Now().UTC()

		if key != "" {
			if tx.Dialector != nil && tx.Dialector.Name() == "postgres" {
				lockKey := fmt.Sprintf("%d:%s:%s:%s", uid, key, method, path)
				if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtext(?))", lockKey).Error; err != nil {
					return err
				}
			}

			var existing models.IdempotencyKey
			findErr := tx.Where("user_id = ? AND key = ? AND method = ? AND path = ?", uid, key, method, path).
				First(&existing).Error
			if findErr == nil {
				if existing.ExpiresAt.After(now) {
					if existing.RequestHash != reqHash {
						return newHTTPError(http.StatusConflict, "IDEMPOTENCY_KEY_CONFLICT", "Idempotency-Key was already used with a different request payload")
					}
					replayed = true
					finalStatus = existing.StatusCode
					finalBodyByte = []byte(existing.ResponseBody)
					return nil
				}
				// Expired entry: delete before inserting the fresh record.
				if err := tx.Delete(&existing).Error; err != nil {
					return err
				}
			} else if !errors.Is(findErr, gorm.ErrRecordNotFound) {
				return findErr
			}
		}

		status, payload, fnErr := fn(tx)
		if fnErr != nil {
			return fnErr
		}
		if status >= 500 {
			return newHTTPError(status, "INTERNAL_ERROR", "Request failed")
		}

		encoded, mErr := json.Marshal(payload)
		if mErr != nil {
			return mErr
		}

		if key != "" && status >= 200 && status < 500 {
			rec := models.IdempotencyKey{
				UserID:       uid,
				Key:          key,
				Method:       method,
				Path:         path,
				RequestHash:  reqHash,
				StatusCode:   status,
				ResponseBody: string(encoded),
				CreatedAt:    now,
				ExpiresAt:    now.Add(24 * time.Hour),
			}
			if err := tx.Create(&rec).Error; err != nil {
				return err
			}
		}

		finalStatus = status
		finalBodyByte = encoded
		return nil
	})

	if err != nil {
		var he *httpError
		if errors.As(err, &he) {
			jsonError(c, he.Status, he.Code, he.Message)
			return
		}
		jsonError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "Failed to process request")
		return
	}

	if replayed {
		c.Header("Idempotency-Replayed", "true")
	}
	c.Data(finalStatus, "application/json; charset=utf-8", finalBodyByte)
}

func isLoanOverdue(status models.LoanStatus, dueDate *time.Time, now time.Time) bool {
	if status != models.LoanOpen || dueDate == nil {
		return false
	}
	nowUTC := now.UTC()
	todayUTC := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day(), 0, 0, 0, 0, time.UTC)
	dueUTC := dueDate.UTC()
	dueDayUTC := time.Date(dueUTC.Year(), dueUTC.Month(), dueUTC.Day(), 0, 0, 0, 0, time.UTC)
	return todayUTC.After(dueDayUTC)
}

func mapCategoryValidationError(err error) *httpError {
	switch {
	case errors.Is(err, errCategoryNotFound):
		return newHTTPError(http.StatusNotFound, "CATEGORY_NOT_FOUND", "Category not found")
	case errors.Is(err, errCategoryTypeMismatch):
		return newHTTPError(http.StatusBadRequest, "CATEGORY_TYPE_MISMATCH", "Category type must match transaction type")
	case errors.Is(err, errCategoryHidden):
		return newHTTPError(http.StatusBadRequest, "CATEGORY_HIDDEN", "Cannot assign a hidden category")
	default:
		return nil
	}
}
