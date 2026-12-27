package models

import "time"

type IdempotencyKey struct {
	ID           uint      `gorm:"primaryKey"`
	UserID       uint      `gorm:"not null;uniqueIndex:idx_idempotency_scope"`
	Key          string    `gorm:"type:varchar(128);not null;uniqueIndex:idx_idempotency_scope"`
	Method       string    `gorm:"type:varchar(10);not null;uniqueIndex:idx_idempotency_scope"`
	Path         string    `gorm:"type:varchar(255);not null;uniqueIndex:idx_idempotency_scope"`
	RequestHash  string    `gorm:"type:varchar(64);not null"`
	StatusCode   int       `gorm:"not null"`
	ResponseBody string    `gorm:"type:text;not null"`
	CreatedAt    time.Time `gorm:"not null"`
	ExpiresAt    time.Time `gorm:"not null;index"`
}
