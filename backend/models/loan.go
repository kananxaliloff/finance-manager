package models

import (
	"time"

	"gorm.io/gorm"
)

type LoanStatus string

const (
	LoanOpen       LoanStatus = "OPEN"
	LoanSettled    LoanStatus = "SETTLED"
	LoanWrittenOff LoanStatus = "WRITTEN_OFF"
)

type Loan struct {
	gorm.Model
	UserID          uint       `gorm:"not null;index"`
	DebtorName      string     `gorm:"type:varchar(120);not null"`
	PrincipalAmount float64    `gorm:"type:decimal(12,2);not null"`
	Currency        string     `gorm:"type:varchar(10);not null;default:'AZN'"`
	SourceAccountID uint       `gorm:"not null;index"`
	LentAt          time.Time  `gorm:"not null"`
	DueDate         *time.Time `gorm:"null"`
	Note            *string    `gorm:"type:text;null"`
	Status          LoanStatus `gorm:"type:varchar(20);not null;default:'OPEN';index"`

	User          User    `gorm:"foreignKey:UserID"`
	SourceAccount Account `gorm:"foreignKey:SourceAccountID"`
}
