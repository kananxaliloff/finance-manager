---
name: git-workflow
description: Mandatory Git branching, secret-safety, and commit-approval rules for Finance Manager. Always load before starting a new feature/fix, creating branches, staging files, committing, or pushing.
---

# Git Workflow & Approval Policy

Every agent operating in **Finance Manager** must follow this workflow without exception.

## 1. Always Start on a New Branch

Before editing code for **any** new feature, bug fix, refactor, or configuration change:

1. Check the current branch and working tree (`git status -s; git branch --show-current`).
2. Create and switch to a dedicated descriptive branch:
   - New feature: `feat/<short-kebab-topic>` (e.g., `feat/categories`, `feat/mobile-auth`)
   - Bug fix: `fix/<short-kebab-topic>` (e.g., `fix/recurring-clamping`)
   - Tooling / docs / chore: `chore/<short-kebab-topic>` (e.g., `chore/eslint-config`)
3. Never implement new work directly on `main`, and never append an unrelated task onto an already-finished feature branch.

## 2. Never Commit or Push Without Explicit User Permission

- **Hard Gate:** NEVER execute `git commit`, `git commit --amend`, or `git push` unless the user **explicitly** authorizes it in the current request (e.g., *"commit and push"*).
- When a task is complete and verified, leave changes **uncommitted** in the working tree on the task's branch and present a clear summary so the user can review the diff first.
- Subagents (`backend-engineer`, `frontend-web`, `mobile-engineer`, `ui-ux`, etc.) must **never** commit or push on their own.

## 3. Pre-Commit Safety Checklist (Only After Approval)

When the user explicitly asks to commit:

1. Run `git status -s` and `git diff --cached --name-status` after staging.
2. Verify **no secrets** (`.env`, `backend/.env`, tokens, keys) or compiled binaries (`.exe`, `dist/`, `node_modules/`) are staged.
3. Never run blind `git add .` if unrelated user WIP files exist — stage intended paths explicitly.
4. Use a concise Conventional Commit message (`feat:`, `fix:`, `chore:`, `docs:`).
5. Push only if the user explicitly asked to push.
