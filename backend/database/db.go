package database

import (
	"finance-manager-backend/models"
	"fmt"
	"log"
	"os"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

var DB *gorm.DB

func ConnectDB() {
	host := os.Getenv("DB_HOST")
	user := os.Getenv("DB_USER")
	password := os.Getenv("DB_PASSWORD")
	dbname := os.Getenv("DB_NAME")
	port := os.Getenv("DB_PORT")

	dsn := fmt.Sprintf("host=%s user=%s password=%s dbname=%s port=%s sslmode=disable",
		host, user, password, dbname, port)

	var err error
	DB, err = gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		log.Fatal("Failed to connect to database. Please ensure PostgreSQL is running and the database exists. Error: ", err)
	}

	fmt.Println("Connected to Database")

	if err := DB.AutoMigrate(
		&models.User{},
		&models.Account{},
		&models.Target{},
		&models.CategoryIcon{},
		&models.Category{},
		&models.UserCategoryOverride{},
		&models.Loan{},
		&models.Transaction{},
		&models.RecurringTransaction{},
		&models.IdempotencyKey{},
	); err != nil {
		log.Printf("Warning: AutoMigrate error: %v", err)
	}

	if err := DB.Exec(`ALTER TABLE categories ALTER COLUMN user_id DROP NOT NULL`).Error; err != nil {
		log.Printf("Warning: failed to drop NOT NULL on categories.user_id: %v", err)
	}

	if err := DB.Exec(`DROP INDEX IF EXISTS idx_categories_sibling_unique`).Error; err != nil {
		log.Printf("Warning: failed to drop old idx_categories_sibling_unique index: %v", err)
	}

	if err := DB.Exec(`
		CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_sibling_unique
		ON categories (COALESCE(user_id, 0), type, COALESCE(parent_id, 0), LOWER(name))
		WHERE deleted_at IS NULL
	`).Error; err != nil {
		log.Printf("Warning: failed to create idx_categories_sibling_unique index: %v", err)
	}

	if err := SeedReferenceData(DB); err != nil {
		log.Printf("Warning: reference seed error: %v", err)
	}

	fmt.Println("Database migrated")
}
