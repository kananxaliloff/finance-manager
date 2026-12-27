package models

type CategoryIcon struct {
	Slug      string `gorm:"primaryKey;type:varchar(50)" json:"Slug"`
	Label     string `gorm:"type:varchar(80);not null" json:"Label"`
	GroupName string `gorm:"type:varchar(60);not null;index" json:"GroupName"`
	SortOrder int    `gorm:"not null;default:0" json:"SortOrder"`
}
