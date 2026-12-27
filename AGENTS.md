# Finance Manager — Workspace Rules

These shared rules apply to every agent operating in this repository across Backend, Web, and Mobile.

## 1. Project Identity & Core Financial Invariant

Finance Manager is a pure ledger-based personal finance application that tracks **Actual Money** versus **Available Money**:

```text
Available Money = Total Actual Money (Accounts) - Total Assigned Money (Targets)
```

- **Pure Ledger Source of Truth:** Account balances and target allocations are **always derived from ledger transactions** (`INCOME`, `EXPENSE`, `TRANSFER`). Never treat cached balance fields as independent mutable counters.
- **Multi-Currency Native:** Default base currency is `AZN`, alongside `USD` and `EUR`. Store transactions in their native currency and convert only at defined FX boundaries.
- **Explicit Recurring Confirmation:** Monthly recurring rules require explicit user confirmation (`pending` -> `confirm`) before writing a ledger transaction. Never silently auto-mutate balances without an audit trail.

## 2. Multi-Platform Directory Ownership

Respect strict ownership boundaries so specialists can work in parallel without merge conflicts:

| Path | Stack / Role | Owner |
| --- | --- | --- |
| `backend/` | Go 1.26, Gin, GORM, PostgreSQL 16 REST API (`/api/v1/...`) serving **both** Web and Mobile | `backend-engineer` |
| `frontend/` | React 19, Vite, `react-router-dom`, `lucide-react`, Vanilla CSS (`src/index.css`) | `frontend-web` |
| `mobile/` *(planned)* | React Native + Expo mobile client sharing API contracts and design identity | `mobile-engineer` |
| `packages/shared/` *(optional future)* | Shared API DTO types, currency formatters, and validation helpers | Coordinated by `tech-lead` |
| `.agents/` | Custom agent definitions (`.agents/agents/`) and progressive skills (`.agents/skills/`) | `tech-lead` |
| `frontend/src/index.css` & design specs | Unified dark glassmorphism tokens and cross-platform UX specifications | `ui-ux` (shared with `frontend-web`) |

Never edit files outside your assigned directory unless explicitly instructed by the user or `tech-lead`.

## 3. Multi-Agent Workflow & Handoff Protocol

1. **Phase 1 — Discovery & Spec:**
   - `tech-lead` consults `domain-expert` for ledger math, multi-currency FX edge cases, recurring rules, and real-app patterns.
   - Load the `fintech-best-practices` skill (`.agents/skills/fintech-best-practices/SKILL.md`) whenever designing or reviewing financial mechanics, API contracts, or UX flows.
   - `tech-lead` consults `ui-ux` to align Web and Mobile user flows, visual states (`loading`, `empty`, `error`, `over-allocated`), and shared design tokens.
2. **Phase 2 — API Contract Lock:**
   - Before parallel coding begins, `tech-lead` locks the exact contract: endpoint path, HTTP method, auth requirement, request/response JSON shapes, status codes, and error codes.
3. **Phase 3 — Parallel Implementation:**
   - `backend-engineer` (`backend/`), `frontend-web` (`frontend/`), and `mobile-engineer` (`mobile/`) implement simultaneously within their own directories.
4. **Phase 4 — Audit & Verification:**
   - `tech-lead` invokes `code-reviewer` (strictly read-only static/security/ledger audit plus build/lint/vet checks) before reporting completion.
   - When the web app is running locally, use the built-in `browser` subagent to visually verify key flows.

## 4. Non-Negotiable Engineering Standards

- **Strict Tenant Isolation (Prevent IDOR):** Every backend query and mutation MUST filter by the authenticated `user_id` AND verify that every referenced `sourceAccountId`, `destinationAccountId`, or `targetId` belongs to `user_id`.
- **Atomic Database Writes & Money Precision:** Wrap multi-step ledger writes in GORM transactions (`database.DB.Transaction(...)`) so errors always roll back cleanly. Store monetary amounts as `DECIMAL(12,2)` (or integer minor units) and avoid floating-point drift.
- **Mobile + Web Ready APIs:** Keep `/api/v1` stateless with Bearer JWT authentication. Support token refresh flows, pagination on transaction lists, `Idempotency-Key` headers for retry-safe mobile mutations, ISO-8601 UTC timestamps, and structured JSON errors (`{ "error": "...", "code": "..." }`).
- **Fintech UI Polish:** Apply `font-variant-numeric: tabular-nums` to all monetary figures, format currencies consistently via `Intl.NumberFormat`, maintain WCAG AA contrast on dark surfaces, show inline validation/error states, and never use `window.alert()` for user-facing errors.
- **Secrets & Environment Safety:** Never commit, log, or print secret values from `.env` files.

## 5. Git Branching & Commit Policy (Mandatory)

- **New Branch Per Task:** Every new feature, bug fix, refactor, or change MUST start on a dedicated new git branch (`feat/<topic>`, `fix/<topic>`, `chore/<topic>`). Never implement new tasks directly on `main` or append unrelated tasks onto a completed branch.
- **Never Commit or Push Without Explicit Permission:** NEVER run `git commit`, `git commit --amend`, or `git push` unless the user explicitly gives permission in the current request. Always leave finished, verified changes uncommitted in the working tree for user review first.
