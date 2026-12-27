package database

import (
	"errors"
	"finance-manager-backend/models"
	"fmt"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	SlugExpenseBalanceAdjustment = "common-exp-balance-adjustment"
	SlugIncomeBalanceAdjustment  = "common-inc-balance-adjustment"
	SlugLoanWriteOff             = "common-exp-bills-fees-write-offs-loan-write-off"
)

type CommonSubcategorySeed struct {
	Slug  string
	Name  string
	Icon  string
	Color string
}

type CommonCategorySeed struct {
	Slug          string
	Name          string
	Type          models.CategoryType
	Icon          string
	Color         string
	Subcategories []CommonSubcategorySeed
}

// DefaultCategoryIcons defines the 76 global curated vector icons seeded into PostgreSQL.
var DefaultCategoryIcons = []models.CategoryIcon{
	// Food & Drink (1..9)
	{Slug: "shopping-cart", Label: "Shopping Cart", GroupName: "Food & Drink", SortOrder: 1},
	{Slug: "apple", Label: "Fresh Produce", GroupName: "Food & Drink", SortOrder: 2},
	{Slug: "croissant", Label: "Bakery & Pastry", GroupName: "Food & Drink", SortOrder: 3},
	{Slug: "cup-soda", Label: "Drinks & Water", GroupName: "Food & Drink", SortOrder: 4},
	{Slug: "utensils", Label: "Dining & Utensils", GroupName: "Food & Drink", SortOrder: 5},
	{Slug: "coffee", Label: "Coffee & Cafe", GroupName: "Food & Drink", SortOrder: 6},
	{Slug: "bike", Label: "Delivery & Bike", GroupName: "Food & Drink", SortOrder: 7},
	{Slug: "pizza", Label: "Fast Food & Pizza", GroupName: "Food & Drink", SortOrder: 8},
	{Slug: "wine", Label: "Wine & Nightlife", GroupName: "Food & Drink", SortOrder: 9},

	// Home & Bills (10..24)
	{Slug: "home", Label: "Home & House", GroupName: "Home & Bills", SortOrder: 10},
	{Slug: "key", Label: "Rent & Key", GroupName: "Home & Bills", SortOrder: 11},
	{Slug: "zap", Label: "Utilities & Power", GroupName: "Home & Bills", SortOrder: 12},
	{Slug: "building", Label: "Building & Property", GroupName: "Home & Bills", SortOrder: 13},
	{Slug: "lamp", Label: "Furniture & Decor", GroupName: "Home & Bills", SortOrder: 14},
	{Slug: "hammer", Label: "Repairs & Maintenance", GroupName: "Home & Bills", SortOrder: 15},
	{Slug: "phone", Label: "Phone & Telecom", GroupName: "Home & Bills", SortOrder: 16},
	{Slug: "smartphone", Label: "Mobile & Top-Up", GroupName: "Home & Bills", SortOrder: 17},
	{Slug: "wifi", Label: "Internet & Wi-Fi", GroupName: "Home & Bills", SortOrder: 18},
	{Slug: "cloud", Label: "Cloud & Software", GroupName: "Home & Bills", SortOrder: 19},
	{Slug: "receipt", Label: "Bills & Receipts", GroupName: "Home & Bills", SortOrder: 20},
	{Slug: "credit-card", Label: "Card & Banking", GroupName: "Home & Bills", SortOrder: 21},
	{Slug: "percent", Label: "Commissions & Cashback", GroupName: "Home & Bills", SortOrder: 22},
	{Slug: "landmark", Label: "Bank & Taxes", GroupName: "Home & Bills", SortOrder: 23},
	{Slug: "shield", Label: "Insurance & Protection", GroupName: "Home & Bills", SortOrder: 24},

	// Transport & Auto (25..34)
	{Slug: "car", Label: "Car & Auto", GroupName: "Transport & Auto", SortOrder: 25},
	{Slug: "fuel", Label: "Fuel & Charging", GroupName: "Transport & Auto", SortOrder: 26},
	{Slug: "wrench", Label: "Service & Parts", GroupName: "Transport & Auto", SortOrder: 27},
	{Slug: "circle-parking", Label: "Parking & Car Wash", GroupName: "Transport & Auto", SortOrder: 28},
	{Slug: "train", Label: "Metro & Rail", GroupName: "Transport & Auto", SortOrder: 29},
	{Slug: "car-taxi-front", Label: "Taxi & Ride-Hailing", GroupName: "Transport & Auto", SortOrder: 30},
	{Slug: "bus", Label: "Bus & Transit", GroupName: "Transport & Auto", SortOrder: 31},
	{Slug: "plane", Label: "Flights & Travel", GroupName: "Transport & Auto", SortOrder: 32},
	{Slug: "bed", Label: "Hotels & Stays", GroupName: "Transport & Auto", SortOrder: 33},
	{Slug: "compass", Label: "Tours & Activities", GroupName: "Transport & Auto", SortOrder: 34},

	// Shopping & Care (35..42)
	{Slug: "shirt", Label: "Clothing & Apparel", GroupName: "Shopping & Care", SortOrder: 35},
	{Slug: "watch", Label: "Shoes & Accessories", GroupName: "Shopping & Care", SortOrder: 36},
	{Slug: "laptop", Label: "Electronics & Work", GroupName: "Shopping & Care", SortOrder: 37},
	{Slug: "shopping-bag", Label: "Marketplace & Retail", GroupName: "Shopping & Care", SortOrder: 38},
	{Slug: "package", Label: "Packages & Orders", GroupName: "Shopping & Care", SortOrder: 39},
	{Slug: "sparkles", Label: "Personal Care & Beauty", GroupName: "Shopping & Care", SortOrder: 40},
	{Slug: "droplets", Label: "Hygiene & Toiletries", GroupName: "Shopping & Care", SortOrder: 41},
	{Slug: "scissors", Label: "Haircut & Salon", GroupName: "Shopping & Care", SortOrder: 42},

	// Health & Sport (43..51)
	{Slug: "heart-pulse", Label: "Health & Medical", GroupName: "Health & Sport", SortOrder: 43},
	{Slug: "pill", Label: "Pharmacy & Medicine", GroupName: "Health & Sport", SortOrder: 44},
	{Slug: "stethoscope", Label: "Doctor & Vet", GroupName: "Health & Sport", SortOrder: 45},
	{Slug: "smile", Label: "Dental & Vision", GroupName: "Health & Sport", SortOrder: 46},
	{Slug: "thermometer", Label: "Lab & Diagnostics", GroupName: "Health & Sport", SortOrder: 47},
	{Slug: "dumbbell", Label: "Gym & Fitness", GroupName: "Health & Sport", SortOrder: 48},
	{Slug: "trophy", Label: "Sports & Competitions", GroupName: "Health & Sport", SortOrder: 49},
	{Slug: "footprints", Label: "Sportswear & Running", GroupName: "Health & Sport", SortOrder: 50},
	{Slug: "flame", Label: "Nutrition & Supplements", GroupName: "Health & Sport", SortOrder: 51},

	// Leisure & Growth (52..59)
	{Slug: "film", Label: "Entertainment & Cinema", GroupName: "Leisure & Growth", SortOrder: 52},
	{Slug: "tv", Label: "Streaming & TV", GroupName: "Leisure & Growth", SortOrder: 53},
	{Slug: "ticket", Label: "Concerts & Events", GroupName: "Leisure & Growth", SortOrder: 54},
	{Slug: "music", Label: "Music & Audio", GroupName: "Leisure & Growth", SortOrder: 55},
	{Slug: "gamepad-2", Label: "Games & Hobbies", GroupName: "Leisure & Growth", SortOrder: 56},
	{Slug: "graduation-cap", Label: "Education & Courses", GroupName: "Leisure & Growth", SortOrder: 57},
	{Slug: "book", Label: "Books & Learning", GroupName: "Leisure & Growth", SortOrder: 58},
	{Slug: "school", Label: "Tuition & Coaching", GroupName: "Leisure & Growth", SortOrder: 59},

	// Work & Finance (60..69)
	{Slug: "briefcase", Label: "Salary & Career", GroupName: "Work & Finance", SortOrder: 60},
	{Slug: "banknote", Label: "Payroll & Cash", GroupName: "Work & Finance", SortOrder: 61},
	{Slug: "award", Label: "Bonus & Awards", GroupName: "Work & Finance", SortOrder: 62},
	{Slug: "clock", Label: "Overtime & Hours", GroupName: "Work & Finance", SortOrder: 63},
	{Slug: "store", Label: "Business & Store", GroupName: "Work & Finance", SortOrder: 64},
	{Slug: "trending-up", Label: "Investments & Dividends", GroupName: "Work & Finance", SortOrder: 65},
	{Slug: "coins", Label: "Crypto & Capital Gains", GroupName: "Work & Finance", SortOrder: 66},
	{Slug: "piggy-bank", Label: "Savings & Deposits", GroupName: "Work & Finance", SortOrder: 67},
	{Slug: "rotate-ccw", Label: "Returns & Refunds", GroupName: "Work & Finance", SortOrder: 68},
	{Slug: "tag", Label: "General & Sales", GroupName: "Work & Finance", SortOrder: 69},

	// Family & Pets (70..75)
	{Slug: "paw-print", Label: "Pets & Grooming", GroupName: "Family & Pets", SortOrder: 70},
	{Slug: "bone", Label: "Pet Food & Treats", GroupName: "Family & Pets", SortOrder: 71},
	{Slug: "gift", Label: "Gifts & Celebrations", GroupName: "Family & Pets", SortOrder: 72},
	{Slug: "heart-handshake", Label: "Charity & Donations", GroupName: "Family & Pets", SortOrder: 73},
	{Slug: "users", Label: "Family & Community", GroupName: "Family & Pets", SortOrder: 74},
	{Slug: "baby", Label: "Kids & Baby", GroupName: "Family & Pets", SortOrder: 75},

	// Work & Finance (76)
	{Slug: "scale", Label: "Balance & Adjustment", GroupName: "Work & Finance", SortOrder: 76},
}

// CommonCategoriesCatalog defines the 24 Common Top-Level Categories (17 EXPENSE + 7 INCOME)
// and 77 Common Subcategories (60 EXPENSE + 17 INCOME) seeded globally with user_id IS NULL.
var CommonCategoriesCatalog = []CommonCategorySeed{
	// EXPENSE (16)
	{
		Slug:  "common-exp-groceries-market",
		Name:  "Groceries & Market",
		Type:  models.CategoryExpense,
		Icon:  "shopping-cart",
		Color: "emerald",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-groceries-market-supermarket", Name: "Supermarket", Icon: "shopping-cart", Color: "emerald"},
			{Slug: "common-exp-groceries-market-fresh-produce", Name: "Fresh Produce & Market", Icon: "apple", Color: "emerald"},
			{Slug: "common-exp-groceries-market-bakery-pastry", Name: "Bakery & Pastry", Icon: "croissant", Color: "emerald"},
			{Slug: "common-exp-groceries-market-drinks-water", Name: "Drinks & Water", Icon: "cup-soda", Color: "emerald"},
		},
	},
	{
		Slug:  "common-exp-dining-food-delivery",
		Name:  "Dining & Food Delivery",
		Type:  models.CategoryExpense,
		Icon:  "utensils",
		Color: "orange",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-dining-food-delivery-restaurants", Name: "Restaurants & Dining Out", Icon: "utensils", Color: "orange"},
			{Slug: "common-exp-dining-food-delivery-cafes-coffee", Name: "Cafes & Coffee", Icon: "coffee", Color: "orange"},
			{Slug: "common-exp-dining-food-delivery-wolt-bolt", Name: "Food Delivery (Wolt / Bolt)", Icon: "bike", Color: "orange"},
			{Slug: "common-exp-dining-food-delivery-fast-food", Name: "Fast Food & Street Food", Icon: "pizza", Color: "orange"},
		},
	},
	{
		Slug:  "common-exp-housing-home",
		Name:  "Housing & Home",
		Type:  models.CategoryExpense,
		Icon:  "home",
		Color: "indigo",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-housing-home-rent-mortgage", Name: "Rent / Mortgage", Icon: "key", Color: "indigo"},
			{Slug: "common-exp-housing-home-utilities", Name: "Utilities (Electric, Gas, Water)", Icon: "zap", Color: "indigo"},
			{Slug: "common-exp-housing-home-building-hoa", Name: "Building Maintenance & HOA", Icon: "building", Color: "indigo"},
			{Slug: "common-exp-housing-home-furniture-decor", Name: "Furniture, Decor & Supplies", Icon: "lamp", Color: "indigo"},
			{Slug: "common-exp-housing-home-repairs-cleaning", Name: "Home Repairs & Cleaning", Icon: "hammer", Color: "indigo"},
		},
	},
	{
		Slug:  "common-exp-communications-digital",
		Name:  "Communications & Digital",
		Type:  models.CategoryExpense,
		Icon:  "phone",
		Color: "cyan",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-communications-digital-mobile-carrier", Name: "Mobile Carrier & Top-Up", Icon: "smartphone", Color: "cyan"},
			{Slug: "common-exp-communications-digital-home-internet-tv", Name: "Home Internet & TV", Icon: "wifi", Color: "cyan"},
			{Slug: "common-exp-communications-digital-cloud-apps", Name: "Cloud, Apps & Software", Icon: "cloud", Color: "cyan"},
		},
	},
	{
		Slug:  "common-exp-bills-fees-write-offs",
		Name:  "Bills, Fees & Write-Offs",
		Type:  models.CategoryExpense,
		Icon:  "receipt",
		Color: "slate",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-bills-fees-write-offs-bank-card-fees", Name: "Bank & Card Fees", Icon: "credit-card", Color: "slate"},
			{Slug: "common-exp-bills-fees-write-offs-commissions", Name: "Commissions & Write-Offs", Icon: "percent", Color: "slate"},
			{Slug: "common-exp-bills-fees-write-offs-taxes-gov", Name: "Taxes & Government Fees", Icon: "landmark", Color: "slate"},
			{Slug: "common-exp-bills-fees-write-offs-insurance", Name: "Insurance", Icon: "shield", Color: "slate"},
			{Slug: SlugLoanWriteOff, Name: "Loan Write-Off", Icon: "percent", Color: "slate"},
		},
	},
	{
		Slug:  "common-exp-car-auto",
		Name:  "Car & Auto",
		Type:  models.CategoryExpense,
		Icon:  "car",
		Color: "sky",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-car-auto-fuel-charging", Name: "Fuel & Charging", Icon: "fuel", Color: "sky"},
			{Slug: "common-exp-car-auto-service-parts-repair", Name: "Service, Parts & Repair", Icon: "wrench", Color: "sky"},
			{Slug: "common-exp-car-auto-parking-car-wash", Name: "Parking & Car Wash", Icon: "circle-parking", Color: "sky"},
			{Slug: "common-exp-car-auto-insurance-fines", Name: "Auto Insurance & Fines", Icon: "shield", Color: "sky"},
		},
	},
	{
		Slug:  "common-exp-transport-taxi",
		Name:  "Transport & Taxi",
		Type:  models.CategoryExpense,
		Icon:  "train",
		Color: "amber",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-transport-taxi-ride-hailing", Name: "Taxi & Ride-Hailing", Icon: "car-taxi-front", Color: "amber"},
			{Slug: "common-exp-transport-taxi-metro-bus", Name: "Metro & Bus", Icon: "train", Color: "amber"},
			{Slug: "common-exp-transport-taxi-intercity", Name: "Intercity Rail & Bus", Icon: "bus", Color: "amber"},
		},
	},
	{
		Slug:  "common-exp-clothing-shopping",
		Name:  "Clothing & Shopping",
		Type:  models.CategoryExpense,
		Icon:  "shirt",
		Color: "pink",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-clothing-shopping-everyday-wear", Name: "Clothing & Everyday Wear", Icon: "shirt", Color: "pink"},
			{Slug: "common-exp-clothing-shopping-shoes-accessories", Name: "Shoes & Accessories", Icon: "watch", Color: "pink"},
			{Slug: "common-exp-clothing-shopping-electronics-gadgets", Name: "Electronics & Gadgets", Icon: "laptop", Color: "pink"},
			{Slug: "common-exp-clothing-shopping-marketplace-home", Name: "Marketplace & Home Goods", Icon: "shopping-bag", Color: "pink"},
		},
	},
	{
		Slug:  "common-exp-personal-care-hygiene",
		Name:  "Personal Care & Hygiene",
		Type:  models.CategoryExpense,
		Icon:  "sparkles",
		Color: "violet",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-personal-care-hygiene-toiletries", Name: "Hygiene & Toiletries", Icon: "droplets", Color: "violet"},
			{Slug: "common-exp-personal-care-hygiene-haircut-salon", Name: "Haircut, Barber & Salon", Icon: "scissors", Color: "violet"},
			{Slug: "common-exp-personal-care-hygiene-cosmetics-skincare", Name: "Cosmetics & Skincare", Icon: "sparkles", Color: "violet"},
			{Slug: "common-exp-personal-care-hygiene-laundry", Name: "Laundry & Dry Cleaning", Icon: "shirt", Color: "violet"},
		},
	},
	{
		Slug:  "common-exp-health-medical",
		Name:  "Health & Medical",
		Type:  models.CategoryExpense,
		Icon:  "heart-pulse",
		Color: "rose",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-health-medical-pharmacy-medicine", Name: "Pharmacy & Medicine", Icon: "pill", Color: "rose"},
			{Slug: "common-exp-health-medical-doctor-clinic", Name: "Doctor & Clinic Visits", Icon: "stethoscope", Color: "rose"},
			{Slug: "common-exp-health-medical-dental-vision", Name: "Dental & Vision", Icon: "smile", Color: "rose"},
			{Slug: "common-exp-health-medical-lab-diagnostics", Name: "Lab Tests & Diagnostics", Icon: "thermometer", Color: "rose"},
		},
	},
	{
		Slug:  "common-exp-sports-fitness",
		Name:  "Sports & Fitness",
		Type:  models.CategoryExpense,
		Icon:  "dumbbell",
		Color: "emerald",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-sports-fitness-gym-membership", Name: "Gym & Fitness Membership", Icon: "dumbbell", Color: "emerald"},
			{Slug: "common-exp-sports-fitness-team-sports-court", Name: "Team Sports & Court Rental", Icon: "trophy", Color: "emerald"},
			{Slug: "common-exp-sports-fitness-sportswear-gear", Name: "Sportswear & Gear", Icon: "footprints", Color: "emerald"},
			{Slug: "common-exp-sports-fitness-supplements-nutrition", Name: "Supplements & Nutrition", Icon: "flame", Color: "emerald"},
		},
	},
	{
		Slug:  "common-exp-entertainment-leisure",
		Name:  "Entertainment & Leisure",
		Type:  models.CategoryExpense,
		Icon:  "film",
		Color: "violet",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-entertainment-leisure-streaming", Name: "Streaming & Subscriptions", Icon: "tv", Color: "violet"},
			{Slug: "common-exp-entertainment-leisure-movies-concerts", Name: "Movies, Concerts & Events", Icon: "ticket", Color: "violet"},
			{Slug: "common-exp-entertainment-leisure-bars-nightlife", Name: "Bars, Clubs & Nightlife", Icon: "wine", Color: "violet"},
			{Slug: "common-exp-entertainment-leisure-games-hobbies", Name: "Games & Hobbies", Icon: "gamepad-2", Color: "violet"},
		},
	},
	{
		Slug:  "common-exp-pets",
		Name:  "Pets",
		Type:  models.CategoryExpense,
		Icon:  "paw-print",
		Color: "amber",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-pets-food-treats", Name: "Pet Food & Treats", Icon: "bone", Color: "amber"},
			{Slug: "common-exp-pets-vet-vaccinations", Name: "Vet & Vaccinations", Icon: "stethoscope", Color: "amber"},
			{Slug: "common-exp-pets-grooming-supplies", Name: "Grooming, Litter & Supplies", Icon: "paw-print", Color: "amber"},
		},
	},
	{
		Slug:  "common-exp-gifts-charity",
		Name:  "Gifts & Charity",
		Type:  models.CategoryExpense,
		Icon:  "gift",
		Color: "rose",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-gifts-charity-gifts-celebrations", Name: "Gifts & Celebrations", Icon: "gift", Color: "rose"},
			{Slug: "common-exp-gifts-charity-donations", Name: "Charity & Donations", Icon: "heart-handshake", Color: "rose"},
			{Slug: "common-exp-gifts-charity-family-support", Name: "Family Support", Icon: "users", Color: "rose"},
		},
	},
	{
		Slug:  "common-exp-education-growth",
		Name:  "Education & Growth",
		Type:  models.CategoryExpense,
		Icon:  "graduation-cap",
		Color: "indigo",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-education-growth-courses-certs", Name: "Courses & Certifications", Icon: "graduation-cap", Color: "indigo"},
			{Slug: "common-exp-education-growth-books-materials", Name: "Books & Learning Materials", Icon: "book", Color: "indigo"},
			{Slug: "common-exp-education-growth-tuition-coaching", Name: "Tuition & Coaching", Icon: "school", Color: "indigo"},
		},
	},
	{
		Slug:  "common-exp-travel-vacation",
		Name:  "Travel & Vacation",
		Type:  models.CategoryExpense,
		Icon:  "plane",
		Color: "cyan",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-exp-travel-vacation-flights-tickets", Name: "Flights & Tickets", Icon: "plane", Color: "cyan"},
			{Slug: "common-exp-travel-vacation-hotels-stays", Name: "Hotels & Stays", Icon: "bed", Color: "cyan"},
			{Slug: "common-exp-travel-vacation-activities-visas", Name: "Activities, Tours & Visas", Icon: "compass", Color: "cyan"},
		},
	},

	{
		Slug:  SlugExpenseBalanceAdjustment,
		Name:  "Balance Adjustment",
		Type:  models.CategoryExpense,
		Icon:  "scale",
		Color: "slate",
	},

	// INCOME (7)
	{
		Slug:  "common-inc-salary-payroll",
		Name:  "Salary & Payroll",
		Type:  models.CategoryIncome,
		Icon:  "briefcase",
		Color: "emerald",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-inc-salary-payroll-base-salary", Name: "Base Salary", Icon: "banknote", Color: "emerald"},
			{Slug: "common-inc-salary-payroll-bonus-13th-month", Name: "Bonus & 13th Month", Icon: "award", Color: "emerald"},
			{Slug: "common-inc-salary-payroll-overtime-allowances", Name: "Overtime & Allowances", Icon: "clock", Color: "emerald"},
		},
	},
	{
		Slug:  "common-inc-freelance-business",
		Name:  "Freelance & Business",
		Type:  models.CategoryIncome,
		Icon:  "laptop",
		Color: "cyan",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-inc-freelance-business-client-projects", Name: "Client Projects & Consulting", Icon: "laptop", Color: "cyan"},
			{Slug: "common-inc-freelance-business-sales-revenue", Name: "Business & Sales Revenue", Icon: "store", Color: "cyan"},
			{Slug: "common-inc-freelance-business-royalties-digital", Name: "Royalties & Digital Products", Icon: "sparkles", Color: "cyan"},
		},
	},
	{
		Slug:  "common-inc-investments-passive",
		Name:  "Investments & Passive",
		Type:  models.CategoryIncome,
		Icon:  "trending-up",
		Color: "violet",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-inc-investments-passive-deposit-interest", Name: "Bank Deposit Interest", Icon: "landmark", Color: "violet"},
			{Slug: "common-inc-investments-passive-dividends-stocks", Name: "Dividends & Stocks", Icon: "trending-up", Color: "violet"},
			{Slug: "common-inc-investments-passive-crypto-capital-gains", Name: "Crypto & Capital Gains", Icon: "coins", Color: "violet"},
		},
	},
	{
		Slug:  "common-inc-rental-property",
		Name:  "Rental & Property",
		Type:  models.CategoryIncome,
		Icon:  "building",
		Color: "indigo",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-inc-rental-property-long-term-rent", Name: "Long-Term Rent", Icon: "home", Color: "indigo"},
			{Slug: "common-inc-rental-property-short-term-stays", Name: "Short-Term Stays", Icon: "key", Color: "indigo"},
		},
	},
	{
		Slug:  "common-inc-cashback-refunds",
		Name:  "Cashback & Refunds",
		Type:  models.CategoryIncome,
		Icon:  "percent",
		Color: "sky",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-inc-cashback-refunds-card-cashback-miles", Name: "Card Cashback & Miles", Icon: "credit-card", Color: "sky"},
			{Slug: "common-inc-cashback-refunds-purchase-returns", Name: "Purchase Returns & Refunds", Icon: "rotate-ccw", Color: "sky"},
			{Slug: "common-inc-cashback-refunds-tax-reimbursements", Name: "Tax & Expense Reimbursements", Icon: "receipt", Color: "sky"},
		},
	},
	{
		Slug:  "common-inc-gifts-other-income",
		Name:  "Gifts & Other Income",
		Type:  models.CategoryIncome,
		Icon:  "gift",
		Color: "amber",
		Subcategories: []CommonSubcategorySeed{
			{Slug: "common-inc-gifts-other-income-cash-gifts", Name: "Cash Gifts", Icon: "gift", Color: "amber"},
			{Slug: "common-inc-gifts-other-income-selling-items", Name: "Selling Personal Items", Icon: "tag", Color: "amber"},
			{Slug: "common-inc-gifts-other-income-grants-stipends", Name: "Grants, Scholarships & Stipends", Icon: "graduation-cap", Color: "amber"},
		},
	},
	{
		Slug:  SlugIncomeBalanceAdjustment,
		Name:  "Balance Adjustment",
		Type:  models.CategoryIncome,
		Icon:  "scale",
		Color: "slate",
	},
}

func upsertCommonCategory(tx *gorm.DB, slug string, name string, catType models.CategoryType, icon string, color string, parentID *uint) (models.Category, error) {
	var existing models.Category
	err := tx.Unscoped().Where("slug = ?", slug).First(&existing).Error
	if err == nil {
		sameParent := (existing.ParentID == nil && parentID == nil) ||
			(existing.ParentID != nil && parentID != nil && *existing.ParentID == *parentID)
		needsUpdate := existing.UserID != nil ||
			existing.DeletedAt.Valid ||
			existing.Name != name ||
			existing.Type != catType ||
			existing.Icon != icon ||
			existing.Color != color ||
			!existing.IsSystem ||
			!sameParent
		if needsUpdate {
			if err := tx.Unscoped().Model(&models.Category{}).Where("id = ?", existing.ID).Updates(map[string]interface{}{
				"user_id":    nil,
				"name":       name,
				"type":       catType,
				"icon":       icon,
				"color":      color,
				"parent_id":  parentID,
				"is_system":  true,
				"deleted_at": nil,
			}).Error; err != nil {
				return models.Category{}, err
			}
			existing.UserID = nil
			existing.Name = name
			existing.Type = catType
			existing.Icon = icon
			existing.Color = color
			existing.ParentID = parentID
			existing.IsSystem = true
			existing.DeletedAt = gorm.DeletedAt{}
		}
		return existing, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return models.Category{}, err
	}

	s := slug
	cat := models.Category{
		UserID:   nil,
		Slug:     &s,
		Name:     name,
		Type:     catType,
		Icon:     icon,
		Color:    color,
		ParentID: parentID,
		IsSystem: true,
	}
	if err := tx.Clauses(clause.OnConflict{
		Columns: []clause.Column{{Name: "slug"}},
		DoUpdates: clause.Assignments(map[string]interface{}{
			"user_id":    nil,
			"name":       name,
			"type":       catType,
			"icon":       icon,
			"color":      color,
			"parent_id":  parentID,
			"is_system":  true,
			"deleted_at": nil,
		}),
	}).Create(&cat).Error; err != nil {
		return models.Category{}, err
	}
	if cat.ID == 0 {
		if err := tx.Where("slug = ?", slug).First(&cat).Error; err != nil {
			return models.Category{}, err
		}
	}
	return cat, nil
}

func upsertLegacyOverride(tx *gorm.DB, uid uint, categoryID uint, customIcon *string, customColor *string, isHidden bool) error {
	var existing models.UserCategoryOverride
	err := tx.Unscoped().
		Where("user_id = ? AND category_id = ?", uid, categoryID).
		First(&existing).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		ov := models.UserCategoryOverride{
			UserID:      uid,
			CategoryID:  categoryID,
			CustomIcon:  customIcon,
			CustomColor: customColor,
			IsHidden:    isHidden,
		}
		return tx.Create(&ov).Error
	}
	if err != nil {
		return err
	}
	existing.DeletedAt = gorm.DeletedAt{}
	if customIcon != nil && existing.CustomIcon == nil {
		existing.CustomIcon = customIcon
	}
	if customColor != nil && existing.CustomColor == nil {
		existing.CustomColor = customColor
	}
	if isHidden {
		existing.IsHidden = true
	}
	return tx.Unscoped().Save(&existing).Error
}

type userCommonKey struct {
	uid        uint
	categoryID uint
}

// SeedReferenceData idempotently seeds global CategoryIcon rows, Common Category rows,
// and deduplicates any legacy per-user system categories into Common categories + overrides.
func SeedReferenceData(db *gorm.DB) error {
	return db.Transaction(func(tx *gorm.DB) error {
		// 1. Upsert all 76 DefaultCategoryIcons
		if err := tx.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "slug"}},
			DoUpdates: clause.AssignmentColumns([]string{"label", "group_name", "sort_order"}),
		}).Create(&DefaultCategoryIcons).Error; err != nil {
			return err
		}

		// 2. Upsert all 24 Common Parents and 77 Common Subcategories
		commonParents := make(map[string]models.Category, len(CommonCategoriesCatalog))
		commonChildren := make(map[string]models.Category, 80)

		parentLookupKey := func(t models.CategoryType, name string) string {
			return fmt.Sprintf("%s:%s", t, strings.ToLower(strings.TrimSpace(name)))
		}
		childLookupKey := func(parentID uint, t models.CategoryType, name string) string {
			return fmt.Sprintf("%d:%s:%s", parentID, t, strings.ToLower(strings.TrimSpace(name)))
		}

		for _, seed := range CommonCategoriesCatalog {
			parent, err := upsertCommonCategory(tx, seed.Slug, seed.Name, seed.Type, seed.Icon, seed.Color, nil)
			if err != nil {
				return err
			}
			commonParents[parentLookupKey(parent.Type, parent.Name)] = parent

			for _, sub := range seed.Subcategories {
				pid := parent.ID
				child, err := upsertCommonCategory(tx, sub.Slug, sub.Name, seed.Type, sub.Icon, sub.Color, &pid)
				if err != nil {
					return err
				}
				commonChildren[childLookupKey(parent.ID, child.Type, child.Name)] = child
			}
		}

		// 2b. Idempotently backfill is_initial_balance on legacy Initial Balance transactions.
		if err := tx.Model(&models.Transaction{}).
			Where("type = ? AND description = ? AND category_id IS NULL AND is_adjustment = ? AND is_initial_balance = ?",
				models.Income, "Initial Balance", false, false).
			Update("is_initial_balance", true).Error; err != nil {
			return err
		}

		// 3. Deduplicate any legacy per-user system categories (user_id IS NOT NULL AND is_system = true)
		var legacyCount int64
		if err := tx.Unscoped().Model(&models.Category{}).
			Where("user_id IS NOT NULL AND is_system = ?", true).
			Count(&legacyCount).Error; err != nil {
			return err
		}
		if legacyCount == 0 {
			return nil
		}

		hiddenCommonParents := make(map[userCommonKey]bool)

		// 3a. Process legacy top-level parents first
		var legacyParents []models.Category
		if err := tx.Unscoped().
			Where("user_id IS NOT NULL AND is_system = ? AND parent_id IS NULL", true).
			Order("id ASC").
			Find(&legacyParents).Error; err != nil {
			return err
		}

		for _, lp := range legacyParents {
			if lp.UserID == nil {
				continue
			}
			uid := *lp.UserID
			commonParent, matched := commonParents[parentLookupKey(lp.Type, lp.Name)]

			if lp.DeletedAt.Valid {
				if matched {
					hiddenCommonParents[userCommonKey{uid: uid, categoryID: commonParent.ID}] = true
					if err := upsertLegacyOverride(tx, uid, commonParent.ID, nil, nil, true); err != nil {
						return err
					}
					if err := tx.Unscoped().Model(&models.Category{}).
						Where("user_id = ? AND parent_id = ?", uid, lp.ID).
						Update("parent_id", commonParent.ID).Error; err != nil {
						return err
					}
				} else {
					var orphanChildIDs []uint
					if err := tx.Unscoped().Model(&models.Category{}).
						Where("user_id = ? AND parent_id = ? AND deleted_at IS NOT NULL", uid, lp.ID).
						Pluck("id", &orphanChildIDs).Error; err != nil {
						return err
					}
					if len(orphanChildIDs) > 0 {
						if err := tx.Model(&models.Transaction{}).
							Where("user_id = ? AND category_id IN ?", uid, orphanChildIDs).
							Update("category_id", nil).Error; err != nil {
							return err
						}
						if err := tx.Model(&models.RecurringTransaction{}).
							Where("user_id = ? AND category_id IN ?", uid, orphanChildIDs).
							Update("category_id", nil).Error; err != nil {
							return err
						}
						if err := tx.Unscoped().Where("id IN ?", orphanChildIDs).Delete(&models.Category{}).Error; err != nil {
							return err
						}
					}
					if err := tx.Model(&models.Category{}).
						Where("user_id = ? AND parent_id = ?", uid, lp.ID).
						Update("parent_id", nil).Error; err != nil {
						return err
					}
				}

				if err := tx.Model(&models.Transaction{}).
					Where("user_id = ? AND category_id = ?", uid, lp.ID).
					Update("category_id", nil).Error; err != nil {
					return err
				}
				if err := tx.Model(&models.RecurringTransaction{}).
					Where("user_id = ? AND category_id = ?", uid, lp.ID).
					Update("category_id", nil).Error; err != nil {
					return err
				}
				if err := tx.Unscoped().Delete(&models.Category{}, lp.ID).Error; err != nil {
					return err
				}
				continue
			}

			// Active legacy parent
			if matched {
				var customIcon, customColor *string
				if lp.Icon != "" && lp.Icon != commonParent.Icon {
					ic := lp.Icon
					customIcon = &ic
				}
				if lp.Color != "" && lp.Color != commonParent.Color {
					cl := lp.Color
					customColor = &cl
				}
				if customIcon != nil || customColor != nil {
					if err := upsertLegacyOverride(tx, uid, commonParent.ID, customIcon, customColor, false); err != nil {
						return err
					}
				}

				if err := tx.Model(&models.Transaction{}).
					Where("user_id = ? AND category_id = ?", uid, lp.ID).
					Update("category_id", commonParent.ID).Error; err != nil {
					return err
				}
				if err := tx.Model(&models.RecurringTransaction{}).
					Where("user_id = ? AND category_id = ?", uid, lp.ID).
					Update("category_id", commonParent.ID).Error; err != nil {
					return err
				}
				if err := tx.Unscoped().Model(&models.Category{}).
					Where("user_id = ? AND parent_id = ?", uid, lp.ID).
					Update("parent_id", commonParent.ID).Error; err != nil {
					return err
				}
				if err := tx.Unscoped().Delete(&models.Category{}, lp.ID).Error; err != nil {
					return err
				}
			} else {
				// User renamed/customized this legacy system parent -> convert in place to Personal
				if err := tx.Model(&models.Category{}).
					Where("id = ?", lp.ID).
					Updates(map[string]interface{}{
						"is_system": false,
						"slug":      nil,
					}).Error; err != nil {
					return err
				}
			}
		}

		// 3b. Process remaining legacy subcategories
		var legacyChildren []models.Category
		if err := tx.Unscoped().
			Where("user_id IS NOT NULL AND is_system = ? AND parent_id IS NOT NULL", true).
			Order("id ASC").
			Find(&legacyChildren).Error; err != nil {
			return err
		}

		for _, lc := range legacyChildren {
			if lc.UserID == nil || lc.ParentID == nil {
				continue
			}
			uid := *lc.UserID
			commonChild, matched := commonChildren[childLookupKey(*lc.ParentID, lc.Type, lc.Name)]

			if lc.DeletedAt.Valid {
				if matched && !hiddenCommonParents[userCommonKey{uid: uid, categoryID: *lc.ParentID}] {
					if err := upsertLegacyOverride(tx, uid, commonChild.ID, nil, nil, true); err != nil {
						return err
					}
				}
				if err := tx.Model(&models.Transaction{}).
					Where("user_id = ? AND category_id = ?", uid, lc.ID).
					Update("category_id", nil).Error; err != nil {
					return err
				}
				if err := tx.Model(&models.RecurringTransaction{}).
					Where("user_id = ? AND category_id = ?", uid, lc.ID).
					Update("category_id", nil).Error; err != nil {
					return err
				}
				if err := tx.Unscoped().Delete(&models.Category{}, lc.ID).Error; err != nil {
					return err
				}
				continue
			}

			// Active legacy child
			if matched {
				var customIcon, customColor *string
				if lc.Icon != "" && lc.Icon != commonChild.Icon {
					ic := lc.Icon
					customIcon = &ic
				}
				if lc.Color != "" && lc.Color != commonChild.Color {
					cl := lc.Color
					customColor = &cl
				}
				if customIcon != nil || customColor != nil {
					if err := upsertLegacyOverride(tx, uid, commonChild.ID, customIcon, customColor, false); err != nil {
						return err
					}
				}

				if err := tx.Model(&models.Transaction{}).
					Where("user_id = ? AND category_id = ?", uid, lc.ID).
					Update("category_id", commonChild.ID).Error; err != nil {
					return err
				}
				if err := tx.Model(&models.RecurringTransaction{}).
					Where("user_id = ? AND category_id = ?", uid, lc.ID).
					Update("category_id", commonChild.ID).Error; err != nil {
					return err
				}
				if err := tx.Unscoped().Delete(&models.Category{}, lc.ID).Error; err != nil {
					return err
				}
			} else {
				// User renamed/customized this legacy subcategory -> convert in place to Personal
				if err := tx.Model(&models.Category{}).
					Where("id = ?", lc.ID).
					Updates(map[string]interface{}{
						"is_system": false,
						"slug":      nil,
					}).Error; err != nil {
					return err
				}
			}
		}

		return nil
	})
}
