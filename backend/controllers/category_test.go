package controllers

import (
	"finance-manager-backend/database"
	"finance-manager-backend/models"
	"strings"
	"testing"
)

func TestDefaultCategoryIcons(t *testing.T) {
	if len(database.DefaultCategoryIcons) != 76 {
		t.Fatalf("expected 76 DefaultCategoryIcons, got %d", len(database.DefaultCategoryIcons))
	}

	allowedGroups := map[string]bool{
		"Food & Drink":     true,
		"Home & Bills":     true,
		"Transport & Auto": true,
		"Shopping & Care":  true,
		"Health & Sport":   true,
		"Leisure & Growth": true,
		"Work & Finance":   true,
		"Family & Pets":    true,
	}

	seenSlugs := make(map[string]bool, 76)
	for i, ic := range database.DefaultCategoryIcons {
		expectedOrder := i + 1
		if ic.SortOrder != expectedOrder {
			t.Errorf("icon %q expected SortOrder %d, got %d", ic.Slug, expectedOrder, ic.SortOrder)
		}
		if ic.Slug == "" || len(ic.Slug) > 50 || !iconSlugRegex.MatchString(ic.Slug) {
			t.Errorf("invalid icon slug: %q", ic.Slug)
		}
		if seenSlugs[ic.Slug] {
			t.Errorf("duplicate icon slug: %q", ic.Slug)
		}
		seenSlugs[ic.Slug] = true

		if strings.TrimSpace(ic.Label) == "" || len(ic.Label) > 80 {
			t.Errorf("invalid label %q for icon %q", ic.Label, ic.Slug)
		}
		if !allowedGroups[ic.GroupName] {
			t.Errorf("unexpected group %q for icon %q", ic.GroupName, ic.Slug)
		}
	}
}

func TestCommonCategoriesCatalog(t *testing.T) {
	iconSet := make(map[string]bool, len(database.DefaultCategoryIcons))
	for _, ic := range database.DefaultCategoryIcons {
		iconSet[ic.Slug] = true
	}

	var expenseParents, incomeParents int
	var expenseSubs, incomeSubs int
	seenSlugs := make(map[string]bool, 101)
	seenParents := make(map[string]bool, 24)

	for _, sc := range database.CommonCategoriesCatalog {
		if sc.Slug == "" || len(sc.Slug) > 100 || !iconSlugRegex.MatchString(sc.Slug) {
			t.Errorf("invalid parent slug %q for %q", sc.Slug, sc.Name)
		}
		if seenSlugs[sc.Slug] {
			t.Errorf("duplicate category slug: %q", sc.Slug)
		}
		seenSlugs[sc.Slug] = true

		if _, ok := validateCategoryName(sc.Name); !ok {
			t.Errorf("invalid parent name: %q", sc.Name)
		}
		if !iconSet[sc.Icon] {
			t.Errorf("parent icon %q for %q is missing from DefaultCategoryIcons", sc.Icon, sc.Name)
		}
		if !allowedCategoryColors[sc.Color] {
			t.Errorf("invalid parent color %q for %q", sc.Color, sc.Name)
		}

		pKey := string(sc.Type) + ":" + strings.ToLower(sc.Name)
		if seenParents[pKey] {
			t.Errorf("duplicate parent category: %s", pKey)
		}
		seenParents[pKey] = true

		switch sc.Type {
		case models.CategoryExpense:
			expenseParents++
			expenseSubs += len(sc.Subcategories)
		case models.CategoryIncome:
			incomeParents++
			incomeSubs += len(sc.Subcategories)
		default:
			t.Errorf("unexpected category type %q for %q", sc.Type, sc.Name)
		}

		seenSubs := make(map[string]bool, len(sc.Subcategories))
		for _, sub := range sc.Subcategories {
			if sub.Slug == "" || len(sub.Slug) > 100 || !iconSlugRegex.MatchString(sub.Slug) {
				t.Errorf("invalid subcategory slug %q for %q under %q", sub.Slug, sub.Name, sc.Name)
			}
			if seenSlugs[sub.Slug] {
				t.Errorf("duplicate subcategory slug: %q", sub.Slug)
			}
			seenSlugs[sub.Slug] = true

			if _, ok := validateCategoryName(sub.Name); !ok {
				t.Errorf("invalid subcategory name %q under %q", sub.Name, sc.Name)
			}
			if !iconSet[sub.Icon] {
				t.Errorf("subcategory icon %q for %q under %q is missing from DefaultCategoryIcons", sub.Icon, sub.Name, sc.Name)
			}
			if !allowedCategoryColors[sub.Color] {
				t.Errorf("invalid subcategory color %q for %q under %q", sub.Color, sub.Name, sc.Name)
			}

			sKey := strings.ToLower(sub.Name)
			if seenSubs[sKey] {
				t.Errorf("duplicate subcategory %q under %q", sub.Name, sc.Name)
			}
			seenSubs[sKey] = true
		}
	}

	if expenseParents != 17 || incomeParents != 7 {
		t.Fatalf("expected 17 EXPENSE and 7 INCOME parents, got %d and %d", expenseParents, incomeParents)
	}
	if expenseSubs != 60 || incomeSubs != 17 {
		t.Fatalf("expected 60 EXPENSE and 17 INCOME subcategories, got %d and %d", expenseSubs, incomeSubs)
	}
	if len(seenSlugs) != 101 {
		t.Fatalf("expected 101 unique slugs across CommonCategoriesCatalog, got %d", len(seenSlugs))
	}
}

func TestApplyOverrideToCategory(t *testing.T) {
	// 1. Common category without override
	common := models.Category{
		Name:     "Groceries & Market",
		Type:     models.CategoryExpense,
		Icon:     "shopping-cart",
		Color:    "emerald",
		IsSystem: true,
	}
	applyOverrideToCategory(&common, nil)
	initCategoryTree(&common)
	if common.Scope != "COMMON" || common.IsCustomized || common.IsHidden {
		t.Fatalf("unexpected state for uncustomized common category: %+v", common)
	}
	if common.Subcategories == nil {
		t.Fatalf("expected non-nil Subcategories slice")
	}

	// 2. Common category with customization
	customName := "Bazar & Market"
	customColor := "sky"
	ov := &models.UserCategoryOverride{
		CustomName:  &customName,
		CustomColor: &customColor,
		IsHidden:    false,
	}
	customized := models.Category{
		Name:     "Groceries & Market",
		Type:     models.CategoryExpense,
		Icon:     "shopping-cart",
		Color:    "emerald",
		IsSystem: true,
	}
	applyOverrideToCategory(&customized, ov)
	if customized.Scope != "COMMON" || !customized.IsCustomized || customized.IsHidden {
		t.Fatalf("expected customized COMMON category, got %+v", customized)
	}
	if customized.Name != "Bazar & Market" || customized.Color != "sky" || customized.Icon != "shopping-cart" {
		t.Fatalf("unexpected overridden fields: %+v", customized)
	}
	if customized.DefaultName != "Groceries & Market" || customized.DefaultIcon != "shopping-cart" || customized.DefaultColor != "emerald" {
		t.Fatalf("expected Default* fields to be preserved, got %+v", customized)
	}

	// 3. Personal category ignores overrides
	uid := uint(7)
	personal := models.Category{
		UserID: &uid,
		Name:   "Side Project",
		Type:   models.CategoryIncome,
		Icon:   "laptop",
		Color:  "indigo",
	}
	applyOverrideToCategory(&personal, ov)
	if personal.Scope != "PERSONAL" || personal.IsCustomized || personal.IsHidden || personal.Name != "Side Project" {
		t.Fatalf("unexpected state for PERSONAL category: %+v", personal)
	}
}
