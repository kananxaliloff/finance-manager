package models

import "gorm.io/gorm"

type CategoryType string

const (
	CategoryIncome  CategoryType = "INCOME"
	CategoryExpense CategoryType = "EXPENSE"
)

type Category struct {
	gorm.Model
	UserID        *uint        `gorm:"null;index"`
	Slug          *string      `gorm:"type:varchar(100);null;uniqueIndex" json:"Slug,omitempty"`
	Name          string       `gorm:"type:varchar(100);not null"`
	Type          CategoryType `gorm:"type:varchar(20);not null;default:'EXPENSE'"`
	Icon          string       `gorm:"type:varchar(50);not null;default:'tag'"`
	Color         string       `gorm:"type:varchar(30);not null;default:'indigo'"`
	ParentID      *uint        `gorm:"null;index"`
	IsSystem      bool         `gorm:"default:false"`
	Scope         string       `gorm:"-" json:"Scope"`
	IsCustomized  bool         `gorm:"-" json:"IsCustomized"`
	DefaultName   string       `gorm:"-" json:"DefaultName,omitempty"`
	DefaultIcon   string       `gorm:"-" json:"DefaultIcon,omitempty"`
	DefaultColor  string       `gorm:"-" json:"DefaultColor,omitempty"`
	IsHidden      bool         `gorm:"-" json:"IsHidden"`
	Parent        *Category    `gorm:"foreignKey:ParentID" json:"Parent,omitempty"`
	Subcategories []Category   `gorm:"foreignKey:ParentID" json:"Subcategories"`
}

type UserCategoryOverride struct {
	gorm.Model
	UserID      uint    `gorm:"not null;uniqueIndex:idx_user_category_override"`
	CategoryID  uint    `gorm:"not null;uniqueIndex:idx_user_category_override"`
	CustomName  *string `gorm:"type:varchar(100);null"`
	CustomIcon  *string `gorm:"type:varchar(50);null"`
	CustomColor *string `gorm:"type:varchar(30);null"`
	IsHidden    bool    `gorm:"not null;default:false"`
}
