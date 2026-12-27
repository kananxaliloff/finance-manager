package controllers

import (
	"errors"
	"finance-manager-backend/database"
	"finance-manager-backend/models"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var allowedCategoryColors = map[string]bool{
	"emerald": true,
	"sky":     true,
	"violet":  true,
	"amber":   true,
	"rose":    true,
	"indigo":  true,
	"cyan":    true,
	"orange":  true,
	"pink":    true,
	"slate":   true,
}

var iconSlugRegex = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

var (
	errCategoryNotFound             = errors.New("category not found")
	errCategoryTypeMismatch         = errors.New("category type must match transaction type")
	errCategoryHidden               = errors.New("cannot assign a hidden category")
	errCategoryDuplicateName        = errors.New("a category with this name already exists at this level")
	errCategoryParentNotFound       = errors.New("parent category not found")
	errCategoryParentDepth          = errors.New("subcategories cannot have child categories")
	errCategoryParentType           = errors.New("subcategory type must match parent category type")
	errCategoryParentHidden         = errors.New("cannot add a subcategory under a hidden category")
	errCategoryParentStillHidden    = errors.New("cannot unhide a subcategory while its parent category is hidden")
	errCategoryHasChildren          = errors.New("cannot move a category with subcategories under another category")
	errCategorySelfParent           = errors.New("a category cannot be its own parent")
	errCategoryInvalidIcon          = errors.New("selected icon is not in available icons list")
	errCategoryCommonHierarchy      = errors.New("common category hierarchy cannot be moved")
	errCategoryPersonalOnlyCommonOp = errors.New("only common categories support hiding or resetting to default")
)

type InitialSubcategoryInput struct {
	Name  string `json:"name"`
	Icon  string `json:"icon"`
	Color string `json:"color"`
}

type CreateCategoryInput struct {
	Name          string                    `json:"name"`
	Type          models.CategoryType       `json:"type"`
	Icon          string                    `json:"icon"`
	Color         string                    `json:"color"`
	ParentID      *uint                     `json:"parentId"`
	Subcategories []InitialSubcategoryInput `json:"subcategories"`
}

type UpdateCategoryInput struct {
	Name         *string `json:"name"`
	Icon         *string `json:"icon"`
	Color        *string `json:"color"`
	ParentID     *uint   `json:"parentId"`
	ClearParent  bool    `json:"clearParent"`
	IsHidden     *bool   `json:"isHidden"`
	ResetDefault bool    `json:"resetDefault"`
}

func extractUserID(c *gin.Context) (uint, bool) {
	userID, exists := c.Get("userID")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return 0, false
	}

	switch v := userID.(type) {
	case float64:
		return uint(v), true
	case uint:
		return v, true
	default:
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Invalid user ID type"})
		return 0, false
	}
}

func validateCategoryName(raw string) (string, bool) {
	name := strings.TrimSpace(raw)
	n := utf8.RuneCountInString(name)
	if n < 1 || n > 100 {
		return "", false
	}
	return name, true
}

func validateCategoryIconDB(tx *gorm.DB, raw string) (string, error) {
	icon := strings.TrimSpace(raw)
	if icon == "" {
		icon = "tag"
	}
	if len(icon) > 50 || !iconSlugRegex.MatchString(icon) {
		return "", errCategoryInvalidIcon
	}

	var cnt int64
	if err := tx.Model(&models.CategoryIcon{}).Where("slug = ?", icon).Count(&cnt).Error; err != nil {
		return "", err
	}
	if cnt == 0 {
		return "", errCategoryInvalidIcon
	}
	return icon, nil
}

func validateCategoryColor(raw string) (string, bool) {
	color := strings.TrimSpace(raw)
	if !allowedCategoryColors[color] {
		return "", false
	}
	return color, true
}

func isUniqueViolation(err error) bool {
	if err == nil {
		return false
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return true
	}
	return strings.Contains(err.Error(), "23505")
}

func initCategoryTree(cat *models.Category) {
	if cat == nil {
		return
	}
	if cat.Scope == "" {
		if cat.UserID == nil {
			cat.Scope = "COMMON"
		} else {
			cat.Scope = "PERSONAL"
		}
	}
	if cat.Subcategories == nil {
		cat.Subcategories = []models.Category{}
	} else {
		for i := range cat.Subcategories {
			initCategoryTree(&cat.Subcategories[i])
		}
	}
	if cat.Parent != nil {
		initCategoryTree(cat.Parent)
	}
}

func initCategorySlices(cats []models.Category) {
	for i := range cats {
		initCategoryTree(&cats[i])
	}
}

func sortCategoriesByName(cats []models.Category) {
	sort.Slice(cats, func(i, j int) bool {
		li := strings.ToLower(cats[i].Name)
		lj := strings.ToLower(cats[j].Name)
		if li != lj {
			return li < lj
		}
		return cats[i].ID < cats[j].ID
	})
}

func applyOverrideToCategory(cat *models.Category, ov *models.UserCategoryOverride) {
	if cat == nil {
		return
	}
	if cat.UserID != nil {
		cat.Scope = "PERSONAL"
		cat.IsCustomized = false
		cat.IsHidden = false
		cat.DefaultName = ""
		cat.DefaultIcon = ""
		cat.DefaultColor = ""
		return
	}

	origName := cat.Name
	origIcon := cat.Icon
	origColor := cat.Color

	cat.Scope = "COMMON"
	cat.IsCustomized = false
	cat.IsHidden = false
	cat.DefaultName = ""
	cat.DefaultIcon = ""
	cat.DefaultColor = ""

	if ov == nil {
		return
	}

	cat.IsHidden = ov.IsHidden
	customized := false

	if ov.CustomName != nil {
		trimmed := strings.TrimSpace(*ov.CustomName)
		if trimmed != "" && trimmed != origName {
			cat.Name = trimmed
			customized = true
		}
	}
	if ov.CustomIcon != nil {
		trimmed := strings.TrimSpace(*ov.CustomIcon)
		if trimmed != "" && trimmed != origIcon {
			cat.Icon = trimmed
			customized = true
		}
	}
	if ov.CustomColor != nil {
		trimmed := strings.TrimSpace(*ov.CustomColor)
		if trimmed != "" && trimmed != origColor {
			cat.Color = trimmed
			customized = true
		}
	}

	if customized {
		cat.IsCustomized = true
		cat.DefaultName = origName
		cat.DefaultIcon = origIcon
		cat.DefaultColor = origColor
	}
}

func isCategoryHiddenForUser(tx *gorm.DB, uid uint, cat *models.Category) (bool, error) {
	if cat == nil {
		return false, nil
	}
	checkIDs := make([]uint, 0, 2)
	if cat.UserID == nil {
		checkIDs = append(checkIDs, cat.ID)
	}
	if cat.ParentID != nil {
		checkIDs = append(checkIDs, *cat.ParentID)
	}
	if len(checkIDs) == 0 {
		return false, nil
	}

	var cnt int64
	if err := tx.Model(&models.UserCategoryOverride{}).
		Where("user_id = ? AND category_id IN ? AND is_hidden = ?", uid, checkIDs, true).
		Count(&cnt).Error; err != nil {
		return false, err
	}
	return cnt > 0, nil
}

func effectiveParentColorForUser(tx *gorm.DB, uid uint, parent *models.Category) (string, error) {
	if parent == nil {
		return "indigo", nil
	}
	if parent.UserID != nil {
		if parent.Color != "" {
			return parent.Color, nil
		}
		return "indigo", nil
	}

	var ov models.UserCategoryOverride
	err := tx.Where("user_id = ? AND category_id = ?", uid, parent.ID).First(&ov).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return "", err
	}
	if err == nil && ov.CustomColor != nil && strings.TrimSpace(*ov.CustomColor) != "" {
		return strings.TrimSpace(*ov.CustomColor), nil
	}
	if parent.Color != "" {
		return parent.Color, nil
	}
	return "indigo", nil
}

func checkEffectiveSiblingNameUnique(tx *gorm.DB, uid uint, catType models.CategoryType, parentID *uint, candidateName string, excludeCategoryID *uint) error {
	q := tx.Where("type = ? AND (user_id IS NULL OR user_id = ?)", catType, uid)
	if parentID == nil {
		q = q.Where("parent_id IS NULL")
	} else {
		q = q.Where("parent_id = ?", *parentID)
	}
	if excludeCategoryID != nil {
		q = q.Where("id <> ?", *excludeCategoryID)
	}

	var siblings []models.Category
	if err := q.Find(&siblings).Error; err != nil {
		return err
	}
	if len(siblings) == 0 {
		return nil
	}

	var commonIDs []uint
	for _, s := range siblings {
		if s.UserID == nil {
			commonIDs = append(commonIDs, s.ID)
		}
	}

	overrideMap := make(map[uint]models.UserCategoryOverride, len(commonIDs))
	if len(commonIDs) > 0 {
		var overrides []models.UserCategoryOverride
		if err := tx.Where("user_id = ? AND category_id IN ?", uid, commonIDs).Find(&overrides).Error; err != nil {
			return err
		}
		for _, ov := range overrides {
			overrideMap[ov.CategoryID] = ov
		}
	}

	for _, s := range siblings {
		effName := s.Name
		if s.UserID == nil {
			if ov, ok := overrideMap[s.ID]; ok {
				if ov.IsHidden {
					continue
				}
				if ov.CustomName != nil && strings.TrimSpace(*ov.CustomName) != "" {
					effName = strings.TrimSpace(*ov.CustomName)
				}
			}
		}
		if strings.EqualFold(effName, candidateName) {
			return errCategoryDuplicateName
		}
	}

	return nil
}

func unlinkAndDeletePersonalSubcategories(tx *gorm.DB, uid uint, parentCategoryID uint) error {
	var personalChildIDs []uint
	if err := tx.Model(&models.Category{}).
		Where("user_id = ? AND parent_id = ?", uid, parentCategoryID).
		Pluck("id", &personalChildIDs).Error; err != nil {
		return err
	}
	if len(personalChildIDs) == 0 {
		return nil
	}

	if err := tx.Model(&models.Transaction{}).
		Where("user_id = ? AND category_id IN ?", uid, personalChildIDs).
		Update("category_id", nil).Error; err != nil {
		return err
	}
	if err := tx.Model(&models.RecurringTransaction{}).
		Where("user_id = ? AND category_id IN ?", uid, personalChildIDs).
		Update("category_id", nil).Error; err != nil {
		return err
	}
	return tx.Where("user_id = ? AND id IN ?", uid, personalChildIDs).Delete(&models.Category{}).Error
}

func loadMergedCategoryByID(tx *gorm.DB, uid uint, categoryID uint) (models.Category, error) {
	var cat models.Category
	if err := tx.Where("id = ? AND (user_id IS NULL OR user_id = ?)", categoryID, uid).First(&cat).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return models.Category{}, errCategoryNotFound
		}
		return models.Category{}, err
	}

	var parent *models.Category
	if cat.ParentID != nil {
		var p models.Category
		if err := tx.Where("id = ? AND (user_id IS NULL OR user_id = ?)", *cat.ParentID, uid).First(&p).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return models.Category{}, err
		} else if err == nil {
			parent = &p
		}
	}

	var children []models.Category
	if cat.ParentID == nil {
		if err := tx.Where("parent_id = ? AND (user_id IS NULL OR user_id = ?)", cat.ID, uid).Find(&children).Error; err != nil {
			return models.Category{}, err
		}
	}

	commonIDs := make([]uint, 0, len(children)+2)
	if cat.UserID == nil {
		commonIDs = append(commonIDs, cat.ID)
	}
	if parent != nil && parent.UserID == nil {
		commonIDs = append(commonIDs, parent.ID)
	}
	for _, ch := range children {
		if ch.UserID == nil {
			commonIDs = append(commonIDs, ch.ID)
		}
	}

	overrideMap := make(map[uint]*models.UserCategoryOverride, len(commonIDs))
	if len(commonIDs) > 0 {
		var overrides []models.UserCategoryOverride
		if err := tx.Where("user_id = ? AND category_id IN ?", uid, commonIDs).Find(&overrides).Error; err != nil {
			return models.Category{}, err
		}
		for i := range overrides {
			overrideMap[overrides[i].CategoryID] = &overrides[i]
		}
	}

	if parent != nil {
		applyOverrideToCategory(parent, overrideMap[parent.ID])
		parent.Subcategories = []models.Category{}
		cat.Parent = parent
	}

	applyOverrideToCategory(&cat, overrideMap[cat.ID])
	if cat.Scope == "COMMON" && cat.Parent != nil && cat.Parent.Scope == "COMMON" && cat.Parent.IsHidden {
		cat.IsHidden = true
	}

	mergedSubs := make([]models.Category, 0, len(children))
	for _, ch := range children {
		applyOverrideToCategory(&ch, overrideMap[ch.ID])
		if cat.Scope == "COMMON" && cat.IsHidden && ch.Scope == "COMMON" {
			ch.IsHidden = true
		}
		if !cat.IsHidden && ch.IsHidden {
			continue
		}
		ch.Subcategories = []models.Category{}
		mergedSubs = append(mergedSubs, ch)
	}
	sortCategoriesByName(mergedSubs)
	cat.Subcategories = mergedSubs
	initCategoryTree(&cat)

	return cat, nil
}

// validateUsableCategoryForUser verifies that categoryID exists as a Common or uid-owned Personal
// category, matches expectedType, and is not hidden by uid (either directly or via its parent).
func validateUsableCategoryForUser(tx *gorm.DB, uid uint, categoryID uint, expectedType models.TransactionType) error {
	var cat models.Category
	if err := tx.Select("id", "user_id", "type", "parent_id").
		Where("id = ? AND (user_id IS NULL OR user_id = ?)", categoryID, uid).
		First(&cat).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return errCategoryNotFound
		}
		return err
	}

	if string(cat.Type) != string(expectedType) {
		return errCategoryTypeMismatch
	}

	hidden, err := isCategoryHiddenForUser(tx, uid, &cat)
	if err != nil {
		return err
	}
	if hidden {
		return errCategoryHidden
	}
	return nil
}

// hydrateCategoriesForUser batch-loads uid's overrides and applies Scope, IsCustomized,
// custom display properties, IsHidden, and empty Subcategories slices onto preloaded categories.
func hydrateCategoriesForUser(db *gorm.DB, uid uint, cats ...*models.Category) error {
	if len(cats) == 0 {
		return nil
	}

	commonIDSet := make(map[uint]struct{})
	for _, c := range cats {
		if c == nil {
			continue
		}
		if c.UserID == nil {
			commonIDSet[c.ID] = struct{}{}
			if c.ParentID != nil {
				commonIDSet[*c.ParentID] = struct{}{}
			}
		}
		if c.Parent != nil && c.Parent.UserID == nil {
			commonIDSet[c.Parent.ID] = struct{}{}
		}
	}

	overrideMap := make(map[uint]*models.UserCategoryOverride, len(commonIDSet))
	if len(commonIDSet) > 0 {
		commonIDs := make([]uint, 0, len(commonIDSet))
		for id := range commonIDSet {
			commonIDs = append(commonIDs, id)
		}
		var overrides []models.UserCategoryOverride
		if err := db.Where("user_id = ? AND category_id IN ?", uid, commonIDs).Find(&overrides).Error; err != nil {
			return err
		}
		for i := range overrides {
			overrideMap[overrides[i].CategoryID] = &overrides[i]
		}
	}

	for _, c := range cats {
		if c == nil {
			continue
		}
		if c.Parent != nil {
			applyOverrideToCategory(c.Parent, overrideMap[c.Parent.ID])
		}
		applyOverrideToCategory(c, overrideMap[c.ID])
		if c.Scope == "COMMON" {
			if c.Parent != nil && c.Parent.Scope == "COMMON" && c.Parent.IsHidden {
				c.IsHidden = true
			} else if c.ParentID != nil {
				if parentOv, ok := overrideMap[*c.ParentID]; ok && parentOv.IsHidden {
					c.IsHidden = true
				}
			}
		}
		initCategoryTree(c)
	}
	return nil
}

func hydrateTransactionCategories(db *gorm.DB, uid uint, txs []models.Transaction) error {
	ptrs := make([]*models.Category, 0, len(txs))
	for i := range txs {
		if txs[i].Category != nil {
			ptrs = append(ptrs, txs[i].Category)
		}
	}
	return hydrateCategoriesForUser(db, uid, ptrs...)
}

func hydrateRecurringCategories(db *gorm.DB, uid uint, recs []models.RecurringTransaction) error {
	ptrs := make([]*models.Category, 0, len(recs))
	for i := range recs {
		if recs[i].Category != nil {
			ptrs = append(ptrs, recs[i].Category)
		}
	}
	return hydrateCategoriesForUser(db, uid, ptrs...)
}

// GetCategoryIcons returns the global list of curated category icons ordered by sort_order ASC, slug ASC.
func GetCategoryIcons(c *gin.Context) {
	if _, ok := extractUserID(c); !ok {
		return
	}

	icons := []models.CategoryIcon{}
	if err := database.DB.Order("sort_order ASC, slug ASC").Find(&icons).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch category icons"})
		return
	}

	c.JSON(http.StatusOK, icons)
}

// GetCategories returns the merged Common + Personal category tree for the authenticated user.
func GetCategories(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	typeFilter := strings.TrimSpace(c.Query("type"))
	if typeFilter != "" && typeFilter != string(models.CategoryExpense) && typeFilter != string(models.CategoryIncome) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid category type; must be EXPENSE or INCOME"})
		return
	}

	includeHiddenRaw := strings.ToLower(strings.TrimSpace(c.Query("includeHidden")))
	if includeHiddenRaw != "" && includeHiddenRaw != "true" && includeHiddenRaw != "false" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid includeHidden parameter; must be true or false"})
		return
	}
	includeHidden := includeHiddenRaw == "true"

	scopeFilter := strings.ToUpper(strings.TrimSpace(c.Query("scope")))
	if scopeFilter == "" {
		scopeFilter = "ALL"
	}
	if scopeFilter != "ALL" && scopeFilter != "COMMON" && scopeFilter != "PERSONAL" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid scope; must be ALL, COMMON, or PERSONAL"})
		return
	}

	var allCategories []models.Category
	query := database.DB.Where("user_id IS NULL OR user_id = ?", uid)
	if typeFilter != "" {
		query = query.Where("type = ?", models.CategoryType(typeFilter))
	}
	if err := query.Find(&allCategories).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch categories"})
		return
	}

	var overrides []models.UserCategoryOverride
	if err := database.DB.Where("user_id = ?", uid).Find(&overrides).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch category customizations"})
		return
	}

	overrideMap := make(map[uint]*models.UserCategoryOverride, len(overrides))
	for i := range overrides {
		overrideMap[overrides[i].CategoryID] = &overrides[i]
	}

	rawParents := make([]models.Category, 0, 32)
	childrenByParent := make(map[uint][]models.Category, 32)

	for _, cat := range allCategories {
		applyOverrideToCategory(&cat, overrideMap[cat.ID])
		if cat.ParentID == nil {
			rawParents = append(rawParents, cat)
		} else {
			childrenByParent[*cat.ParentID] = append(childrenByParent[*cat.ParentID], cat)
		}
	}

	result := make([]models.Category, 0, len(rawParents))
	for _, p := range rawParents {
		if !includeHidden && p.IsHidden {
			continue
		}
		if scopeFilter == "COMMON" && p.Scope != "COMMON" {
			continue
		}

		rawSubs := childrenByParent[p.ID]
		subs := make([]models.Category, 0, len(rawSubs))
		for _, ch := range rawSubs {
			if p.Scope == "COMMON" && p.IsHidden && ch.Scope == "COMMON" {
				ch.IsHidden = true
			}
			if !includeHidden && ch.IsHidden {
				continue
			}
			if scopeFilter == "COMMON" && ch.Scope != "COMMON" {
				continue
			}
			ch.Subcategories = []models.Category{}
			subs = append(subs, ch)
		}

		if scopeFilter == "PERSONAL" && p.Scope == "COMMON" {
			if !p.IsCustomized {
				filtered := make([]models.Category, 0, len(subs))
				for _, ch := range subs {
					if ch.Scope == "PERSONAL" || ch.IsCustomized {
						filtered = append(filtered, ch)
					}
				}
				if len(filtered) == 0 {
					continue
				}
				subs = filtered
			}
		}

		sortCategoriesByName(subs)
		p.Subcategories = subs
		result = append(result, p)
	}

	sortCategoriesByName(result)
	initCategorySlices(result)
	c.JSON(http.StatusOK, result)
}

// CreateCategory creates a new Personal category (optionally with initial subcategories, or under any Common/Personal parent).
func CreateCategory(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	var input CreateCategoryInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	name, valid := validateCategoryName(input.Name)
	if !valid {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Category name must be between 1 and 100 characters"})
		return
	}

	if input.Type != models.CategoryExpense && input.Type != models.CategoryIncome {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Category type must be EXPENSE or INCOME"})
		return
	}

	if input.ParentID != nil && len(input.Subcategories) > 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Subcategories cannot have child categories"})
		return
	}

	rawColor := strings.TrimSpace(input.Color)
	var explicitColor string
	if rawColor != "" {
		cVal, ok := validateCategoryColor(rawColor)
		if !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid category color"})
			return
		}
		explicitColor = cVal
	}

	type validatedSubInput struct {
		Name          string
		RawIcon       string
		ExplicitColor string
	}
	validatedSubs := make([]validatedSubInput, 0, len(input.Subcategories))
	seenSubNames := make(map[string]bool, len(input.Subcategories))
	for _, sub := range input.Subcategories {
		subName, ok := validateCategoryName(sub.Name)
		if !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Subcategory name must be between 1 and 100 characters"})
			return
		}
		lowerKey := strings.ToLower(subName)
		if seenSubNames[lowerKey] {
			c.JSON(http.StatusConflict, gin.H{"error": "Duplicate subcategory names are not allowed"})
			return
		}
		seenSubNames[lowerKey] = true

		var subExplicitColor string
		if strings.TrimSpace(sub.Color) != "" {
			sc, ok := validateCategoryColor(sub.Color)
			if !ok {
				c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid subcategory color"})
				return
			}
			subExplicitColor = sc
		}
		validatedSubs = append(validatedSubs, validatedSubInput{
			Name:          subName,
			RawIcon:       sub.Icon,
			ExplicitColor: subExplicitColor,
		})
	}

	var created models.Category
	err := database.DB.Transaction(func(tx *gorm.DB) error {
		var u models.User
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Where("id = ?", uid).First(&u).Error; err != nil {
			return err
		}

		icon, err := validateCategoryIconDB(tx, input.Icon)
		if err != nil {
			return err
		}

		color := explicitColor
		if input.ParentID != nil {
			var parent models.Category
			if err := tx.Where("id = ? AND (user_id IS NULL OR user_id = ?)", *input.ParentID, uid).First(&parent).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return errCategoryParentNotFound
				}
				return err
			}
			if parent.ParentID != nil {
				return errCategoryParentDepth
			}
			if parent.Type != input.Type {
				return errCategoryParentType
			}
			hidden, err := isCategoryHiddenForUser(tx, uid, &parent)
			if err != nil {
				return err
			}
			if hidden {
				return errCategoryParentHidden
			}
			if color == "" {
				parentColor, err := effectiveParentColorForUser(tx, uid, &parent)
				if err != nil {
					return err
				}
				color = parentColor
			}
		} else if color == "" {
			color = "indigo"
		}

		if err := checkEffectiveSiblingNameUnique(tx, uid, input.Type, input.ParentID, name, nil); err != nil {
			return err
		}

		uidCopy := uid
		category := models.Category{
			UserID:        &uidCopy,
			Name:          name,
			Type:          input.Type,
			Icon:          icon,
			Color:         color,
			ParentID:      input.ParentID,
			IsSystem:      false,
			Scope:         "PERSONAL",
			Subcategories: []models.Category{},
		}
		if err := tx.Create(&category).Error; err != nil {
			return err
		}

		for _, sub := range validatedSubs {
			subIcon, err := validateCategoryIconDB(tx, sub.RawIcon)
			if err != nil {
				return err
			}
			subColor := color
			if sub.ExplicitColor != "" {
				subColor = sub.ExplicitColor
			}
			child := models.Category{
				UserID:        &uidCopy,
				Name:          sub.Name,
				Type:          input.Type,
				Icon:          subIcon,
				Color:         subColor,
				ParentID:      &category.ID,
				IsSystem:      false,
				Scope:         "PERSONAL",
				Subcategories: []models.Category{},
			}
			if err := tx.Create(&child).Error; err != nil {
				return err
			}
		}

		created, err = loadMergedCategoryByID(tx, uid, category.ID)
		return err
	})
	if err != nil {
		switch {
		case errors.Is(err, errCategoryInvalidIcon):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Selected icon is not in available icons list"})
		case errors.Is(err, errCategoryParentNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "Parent category not found"})
		case errors.Is(err, errCategoryParentDepth):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Subcategories cannot have child categories"})
		case errors.Is(err, errCategoryParentType):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Subcategory type must match parent category type"})
		case errors.Is(err, errCategoryParentHidden):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Cannot add a subcategory under a hidden category"})
		case errors.Is(err, errCategoryDuplicateName) || isUniqueViolation(err):
			c.JSON(http.StatusConflict, gin.H{"error": "A category with this name already exists at this level"})
		default:
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create category"})
		}
		return
	}

	initCategoryTree(&created)
	c.JSON(http.StatusCreated, created)
}

// UpdateCategory updates a Personal category directly or saves/resets a per-user override on a Common category.
func UpdateCategory(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	catID64, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || catID64 == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid category ID"})
		return
	}
	catID := uint(catID64)

	var input UpdateCategoryInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if input.ClearParent && input.ParentID != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Cannot specify both parentId and clearParent"})
		return
	}

	var validatedName *string
	if input.Name != nil {
		name, valid := validateCategoryName(*input.Name)
		if !valid {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Category name must be between 1 and 100 characters"})
			return
		}
		validatedName = &name
	}

	var validatedColor *string
	if input.Color != nil {
		color, valid := validateCategoryColor(*input.Color)
		if !valid {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid category color"})
			return
		}
		validatedColor = &color
	}

	var updated models.Category
	err = database.DB.Transaction(func(tx *gorm.DB) error {
		var u models.User
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Where("id = ?", uid).First(&u).Error; err != nil {
			return err
		}

		var validatedIcon *string
		if input.Icon != nil {
			icon, err := validateCategoryIconDB(tx, *input.Icon)
			if err != nil {
				return err
			}
			validatedIcon = &icon
		}

		var cat models.Category
		if err := tx.Where("id = ? AND (user_id IS NULL OR user_id = ?)", catID, uid).First(&cat).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return errCategoryNotFound
			}
			return err
		}

		// Common Category: store per-user overrides without mutating the shared Common row
		if cat.UserID == nil {
			if input.ParentID != nil || input.ClearParent {
				return errCategoryCommonHierarchy
			}

			parentHidden := false
			if cat.ParentID != nil {
				var pCnt int64
				if err := tx.Model(&models.UserCategoryOverride{}).
					Where("user_id = ? AND category_id = ? AND is_hidden = ?", uid, *cat.ParentID, true).
					Count(&pCnt).Error; err != nil {
					return err
				}
				parentHidden = pCnt > 0
			}

			if input.ResetDefault {
				if !parentHidden {
					if err := checkEffectiveSiblingNameUnique(tx, uid, cat.Type, cat.ParentID, cat.Name, &cat.ID); err != nil {
						return err
					}
				}
				if err := tx.Unscoped().
					Where("user_id = ? AND category_id = ?", uid, cat.ID).
					Delete(&models.UserCategoryOverride{}).Error; err != nil {
					return err
				}
				updated, err = loadMergedCategoryByID(tx, uid, cat.ID)
				return err
			}

			if parentHidden && input.IsHidden != nil && !*input.IsHidden {
				return errCategoryParentStillHidden
			}

			var ov models.UserCategoryOverride
			ovErr := tx.Unscoped().
				Where("user_id = ? AND category_id = ?", uid, cat.ID).
				First(&ov).Error
			if ovErr != nil && !errors.Is(ovErr, gorm.ErrRecordNotFound) {
				return ovErr
			}
			hasExisting := ovErr == nil
			isActiveExisting := hasExisting && !ov.DeletedAt.Valid

			effName := cat.Name
			if isActiveExisting && ov.CustomName != nil && strings.TrimSpace(*ov.CustomName) != "" {
				effName = strings.TrimSpace(*ov.CustomName)
			}
			effIcon := cat.Icon
			if isActiveExisting && ov.CustomIcon != nil && strings.TrimSpace(*ov.CustomIcon) != "" {
				effIcon = strings.TrimSpace(*ov.CustomIcon)
			}
			effColor := cat.Color
			if isActiveExisting && ov.CustomColor != nil && strings.TrimSpace(*ov.CustomColor) != "" {
				effColor = strings.TrimSpace(*ov.CustomColor)
			}
			wasHidden := isActiveExisting && ov.IsHidden
			effHidden := wasHidden

			if validatedName != nil {
				effName = *validatedName
			}
			if validatedIcon != nil {
				effIcon = *validatedIcon
			}
			if validatedColor != nil {
				effColor = *validatedColor
			}
			if input.IsHidden != nil {
				effHidden = *input.IsHidden
			}

			if !effHidden && !parentHidden {
				if err := checkEffectiveSiblingNameUnique(tx, uid, cat.Type, cat.ParentID, effName, &cat.ID); err != nil {
					return err
				}
			}

			if !wasHidden && effHidden && cat.ParentID == nil {
				if err := unlinkAndDeletePersonalSubcategories(tx, uid, cat.ID); err != nil {
					return err
				}
			}

			var customName, customIcon, customColor *string
			if effName != cat.Name {
				n := effName
				customName = &n
			}
			if effIcon != cat.Icon {
				ic := effIcon
				customIcon = &ic
			}
			if effColor != cat.Color {
				cl := effColor
				customColor = &cl
			}

			if !effHidden && customName == nil && customIcon == nil && customColor == nil {
				if hasExisting {
					if err := tx.Unscoped().
						Where("user_id = ? AND category_id = ?", uid, cat.ID).
						Delete(&models.UserCategoryOverride{}).Error; err != nil {
						return err
					}
				}
			} else if hasExisting {
				ov.DeletedAt = gorm.DeletedAt{}
				ov.CustomName = customName
				ov.CustomIcon = customIcon
				ov.CustomColor = customColor
				ov.IsHidden = effHidden
				if err := tx.Unscoped().Save(&ov).Error; err != nil {
					return err
				}
			} else {
				newOv := models.UserCategoryOverride{
					UserID:      uid,
					CategoryID:  cat.ID,
					CustomName:  customName,
					CustomIcon:  customIcon,
					CustomColor: customColor,
					IsHidden:    effHidden,
				}
				if err := tx.Create(&newOv).Error; err != nil {
					return err
				}
			}

			updated, err = loadMergedCategoryByID(tx, uid, cat.ID)
			return err
		}

		// Personal Category: owned directly by uid
		if input.ResetDefault || input.IsHidden != nil {
			return errCategoryPersonalOnlyCommonOp
		}

		newName := cat.Name
		if validatedName != nil {
			newName = *validatedName
		}

		newIcon := cat.Icon
		if validatedIcon != nil {
			newIcon = *validatedIcon
		}

		newColor := cat.Color
		if validatedColor != nil {
			newColor = *validatedColor
		}

		newParentID := cat.ParentID
		if input.ClearParent {
			newParentID = nil
		} else if input.ParentID != nil {
			if *input.ParentID == cat.ID {
				return errCategorySelfParent
			}

			var childCount int64
			if err := tx.Model(&models.Category{}).
				Where("user_id = ? AND parent_id = ?", uid, cat.ID).
				Count(&childCount).Error; err != nil {
				return err
			}
			if childCount > 0 {
				return errCategoryHasChildren
			}

			var parent models.Category
			if err := tx.Where("id = ? AND (user_id IS NULL OR user_id = ?)", *input.ParentID, uid).First(&parent).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return errCategoryParentNotFound
				}
				return err
			}
			if parent.ParentID != nil {
				return errCategoryParentDepth
			}
			if parent.Type != cat.Type {
				return errCategoryParentType
			}
			hidden, err := isCategoryHiddenForUser(tx, uid, &parent)
			if err != nil {
				return err
			}
			if hidden {
				return errCategoryParentHidden
			}
			newParentID = input.ParentID
		}

		if err := checkEffectiveSiblingNameUnique(tx, uid, cat.Type, newParentID, newName, &cat.ID); err != nil {
			return err
		}

		updates := map[string]interface{}{
			"name":      newName,
			"icon":      newIcon,
			"color":     newColor,
			"parent_id": newParentID,
		}
		if err := tx.Model(&models.Category{}).Where("id = ? AND user_id = ?", cat.ID, uid).Updates(updates).Error; err != nil {
			return err
		}

		updated, err = loadMergedCategoryByID(tx, uid, cat.ID)
		return err
	})
	if err != nil {
		switch {
		case errors.Is(err, errCategoryInvalidIcon):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Selected icon is not in available icons list"})
		case errors.Is(err, errCategoryNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "Category not found"})
		case errors.Is(err, errCategoryCommonHierarchy):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Common category hierarchy cannot be moved"})
		case errors.Is(err, errCategoryPersonalOnlyCommonOp):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Only common categories support hiding or resetting to default"})
		case errors.Is(err, errCategoryParentNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "Parent category not found"})
		case errors.Is(err, errCategorySelfParent):
			c.JSON(http.StatusBadRequest, gin.H{"error": "A category cannot be its own parent"})
		case errors.Is(err, errCategoryHasChildren):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Cannot move a category with subcategories under another category"})
		case errors.Is(err, errCategoryParentDepth):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Subcategories cannot have child categories"})
		case errors.Is(err, errCategoryParentType):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Subcategory type must match parent category type"})
		case errors.Is(err, errCategoryParentHidden):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Cannot add a subcategory under a hidden category"})
		case errors.Is(err, errCategoryParentStillHidden):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Cannot unhide a subcategory while its parent category is hidden"})
		case errors.Is(err, errCategoryDuplicateName) || isUniqueViolation(err):
			c.JSON(http.StatusConflict, gin.H{"error": "A category with this name already exists at this level"})
		default:
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update category"})
		}
		return
	}

	initCategoryTree(&updated)
	c.JSON(http.StatusOK, updated)
}

// DeleteCategory soft-deletes a Personal category (unlinking transactions/recurring rules),
// or hides a Common category for the user via user_category_overrides without mutating the Common row.
func DeleteCategory(c *gin.Context) {
	uid, ok := extractUserID(c)
	if !ok {
		return
	}

	catID64, err := strconv.ParseUint(c.Param("id"), 10, 64)
	if err != nil || catID64 == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid category ID"})
		return
	}
	catID := uint(catID64)

	var action string
	err = database.DB.Transaction(func(tx *gorm.DB) error {
		var u models.User
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Where("id = ?", uid).First(&u).Error; err != nil {
			return err
		}

		var cat models.Category
		if err := tx.Select("id", "user_id", "parent_id").
			Where("id = ? AND (user_id IS NULL OR user_id = ?)", catID, uid).
			First(&cat).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return errCategoryNotFound
			}
			return err
		}

		if cat.UserID != nil {
			action = "deleted"
			var childIDs []uint
			if err := tx.Model(&models.Category{}).
				Where("user_id = ? AND parent_id = ?", uid, cat.ID).
				Pluck("id", &childIDs).Error; err != nil {
				return err
			}

			ids := append([]uint{cat.ID}, childIDs...)

			if err := tx.Model(&models.Transaction{}).
				Where("user_id = ? AND category_id IN ?", uid, ids).
				Update("category_id", nil).Error; err != nil {
				return err
			}

			if err := tx.Model(&models.RecurringTransaction{}).
				Where("user_id = ? AND category_id IN ?", uid, ids).
				Update("category_id", nil).Error; err != nil {
				return err
			}

			if len(childIDs) > 0 {
				if err := tx.Where("user_id = ? AND id IN ?", uid, childIDs).Delete(&models.Category{}).Error; err != nil {
					return err
				}
			}

			return tx.Where("user_id = ? AND id = ?", uid, cat.ID).Delete(&models.Category{}).Error
		}

		// Common Category: mark hidden in user_category_overrides
		action = "hidden"
		var ov models.UserCategoryOverride
		ovErr := tx.Unscoped().
			Where("user_id = ? AND category_id = ?", uid, cat.ID).
			First(&ov).Error
		if errors.Is(ovErr, gorm.ErrRecordNotFound) {
			newOv := models.UserCategoryOverride{
				UserID:     uid,
				CategoryID: cat.ID,
				IsHidden:   true,
			}
			if err := tx.Create(&newOv).Error; err != nil {
				return err
			}
		} else if ovErr != nil {
			return ovErr
		} else {
			if ov.DeletedAt.Valid {
				ov.CustomName = nil
				ov.CustomIcon = nil
				ov.CustomColor = nil
			}
			ov.DeletedAt = gorm.DeletedAt{}
			ov.IsHidden = true
			if err := tx.Unscoped().Save(&ov).Error; err != nil {
				return err
			}
		}

		if cat.ParentID == nil {
			if err := unlinkAndDeletePersonalSubcategories(tx, uid, cat.ID); err != nil {
				return err
			}
		}

		return nil
	})
	if err != nil {
		if errors.Is(err, errCategoryNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "Category not found"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to delete category"})
		return
	}

	if action == "hidden" {
		c.JSON(http.StatusOK, gin.H{"message": "Common category hidden", "action": "hidden"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Personal category deleted", "action": "deleted"})
}
