---
name: fintech-best-practices
description: Battle-tested personal finance domain, API, and Web/Mobile UX patterns from top apps (YNAB, Copilot Money, Monarch, Wise, Revolut, Cash App). Load when designing or reviewing ledger logic, multi-currency FX, recurring rules, dashboards, or mobile/web finance flows.
---

# Fintech Best Practices (Web + Mobile)

Use these patterns when designing, implementing, or reviewing features for **Finance Manager**. They distill proven conventions from YNAB, Lunch Money, Copilot Money, Monarch Money, Wise, Revolut, Cash App, and Apple Wallet.

## 1. Zero-Based / Safe-to-Spend Accounting (YNAB & Lunch Money)

- **Separate Storage from Purpose:**
  - **Accounts** (`CASH`, `CARD`) represent *where money physically sits*.
  - **Targets** (`SAVING`, `PURCHASE`) represent *what money is reserved for*.
  - Formula: `Available Money = Total Actual Money (Accounts) - Total Assigned Money (Targets)`.
- **Handle Over-Allocated States Explicitly (`Available Money < 0`):**
  - Never fail silently or hide negative available balance.
  - Display a clear warning/danger indicator with an actionable next step (e.g., *"Over-allocated by 120.00 ₼ — reduce a target allocation or add income"*).
- **Transfers Are Net-Worth Neutral:**
  - Account-to-account and account-to-target `TRANSFER` entries must never inflate income or expense totals.
  - Style transfers neutrally (indigo/slate badge + directional icon) to distinguish them cleanly from `INCOME` (emerald) and `EXPENSE` (rose/slate).
- **Auditability Over Silent Mutation:**
  - Derived balances must always equal the sum of ledger transactions.
  - Prefer compensating adjustment transactions or explicitly scoped edits over mutating cached balance columns.

## 2. Multi-Currency Wallets & FX (Wise & Revolut)

- **Store Native Currency First:**
  - Always persist `amount` and `currency` (`AZN`, `USD`, `EUR`) in the transaction's original currency.
- **Snapshot Cross-Currency Transfers:**
  - When transferring across currencies (e.g., `Account A [USD]` -> `Account B [AZN]`), record both source/destination amounts or an immutable `exchangeRate` snapshot at execution time so historical balances never shift when spot rates change.
- **Transparent Dashboard Conversion:**
  - Convert per-account and per-target balances into the selected `baseCurrency` using spot FX rates for the summary view.
  - Display the active base currency and rate source/timestamp (when live rates are introduced) so users trust the math.
- **Minor-Unit Precision:**
  - Treat currencies at 2 decimal places (`qəpik` / `cents`). Store amounts as `DECIMAL(12,2)` (or integer minor units) and apply consistent rounding at FX conversion boundaries.

## 3. High-Trust Financial UI Hierarchy (Copilot Money & Monarch Money)

- **Hero Metric + Transparent Formula:**
  - Give **Available Money** the strongest visual hierarchy on the overview screen.
  - Immediately below it, show the transparent breakdown: `Actual Cash − Assigned to Targets = Available`.
- **Actionable Pending Recurring Inbox:**
  - Surface pending recurring items (`GET /api/v1/finance/recurring/pending`) as a prominent, actionable review banner (e.g., *"2 recurring items ready to confirm"*).
  - Support 1-click confirm, and ideally allow adjusting the actual amount before posting (e.g., variable utility bills).
- **Typography, Scannability & Feedback:**
  - Mandatory `font-variant-numeric: tabular-nums` on every monetary value so digits align cleanly in tables, lists, and KPI cards.
  - Use explicit sign prefixes (`+1,200.00 ₼`, `−45.50 $`) and `Intl.NumberFormat` formatting.
  - Show skeleton loaders instead of jarring full-page spinners/layout shifts.
  - Use inline validation and toast/banner messages; never rely on `window.alert()` or `window.confirm()`.

## 4. Mobile vs. Web Platform Ergonomics (Cash App, Apple Wallet & Copilot iOS)

- **Mobile — The "5-Second Expense Rule":**
  - The primary thumb-zone action opens a bottom sheet with the numeric keypad focused immediately, defaulting to the user's most-used account and currency.
  - Keep bottom tab navigation to **4–5 tabs max** (e.g., `Overview`, `Transactions`, `Targets`, `Accounts` / `Settings`).
  - Support biometric lock (`FaceID` / `TouchID`) and a quick "hide balances" privacy toggle for public spaces.
  - Store auth tokens in hardware-backed storage (`expo-secure-store`), never unencrypted storage or `localStorage`.
  - Send `Idempotency-Key` UUID headers on `POST` mutations (transactions, recurring confirmations) so spotty cellular retries never double-post ledger entries.
- **Web — Deep Review & Planning:**
  - Multi-column responsive dashboard grid with quick filters/search across transaction history.
  - Keyboard-friendly workflows (`Esc` closes modals, clear focus rings, logical tab order).
  - Rich CSS glassmorphism (`backdrop-filter: blur(16px)`) is appropriate on Web. On Mobile (especially Android), prefer elevated layered dark surfaces (`#0f172a` / `#1e293b` with subtle `1px` borders) to preserve smooth 60fps scrolling.

## 5. Recurring Transaction Edge Cases

- **Month-End Day Clamping:**
  - A rule scheduled for day `31` must clamp safely to the last valid day of shorter months (`Feb 28/29`, `Apr/Jun/Sep/Nov 30`).
- **Idempotent Confirmation:**
  - Confirming a pending recurring rule must execute inside a single DB transaction that verifies the rule has not already been confirmed for that billing period before inserting the ledger `Transaction` and advancing `NextRunDate` / `LastConfirmed`.
- **Skipped / Missed Periods:**
  - Define clearly whether overdue unconfirmed months stay queued one-by-one or surface as a grouped pending list; never silently drop or duplicate occurrences.

## 6. Category & Subcategory Taxonomy (Monarch, Copilot & Lunch Money)

- **Unified Self-Referential Model (`max depth = 1`):**
  - Model subcategories as first-class `Category` rows using a nullable `ParentID` referencing another top-level `Category` of the same `Type` (`EXPENSE` or `INCOME`).
  - Cap hierarchy depth at **1 level** (Parent Category → Optional Subcategory). `Transaction.CategoryID` and `RecurringTransaction.CategoryID` point cleanly to either level, allowing both broad and granular tagging while keeping analytics rollups trivial (`parent + children`).
- **Cross-Platform Vector Icons & Semantic Colors:**
  - Store curated vector icon slugs (e.g., `utensils`, `shopping-cart`, `car`, `fuel`) and semantic color tokens (`emerald`, `sky`, `violet`, `amber`, `rose`, `indigo`, `cyan`, `orange`, `pink`, `slate`) so Web (`lucide-react`) and Mobile render identical visual cues.
- **Keep Transfers Uncategorized:**
  - Net-worth neutral `TRANSFER` and virtual target `ASSIGN` entries must remain uncategorized so internal movements never distort spending or income breakdowns.
- **Non-Destructive Deletion:**
  - Deleting a category or parent category must nullify `category_id = NULL` on linked transactions and recurring rules inside an atomic DB transaction before soft-deleting the category (and its child subcategories). Never delete historical ledger rows.

## 7. Delivery & Git Discipline

- Every new feature, fix, or refactor MUST start on a dedicated new git branch (`feat/<topic>`, `fix/<topic>`, `chore/<topic>`).
- NEVER run `git commit` or `git push` without explicit user permission in the current turn. Always leave verified work uncommitted for review first.
