# Contributing & Team Setup Guide

Welcome to the **SmartSociety** engineering workspace. This repository is configured for multi-developer collaboration across your company team.

---

## 1. Local Developer Onboarding

### Prerequisites
- **Node.js >= 22.5** (Node 24 LTS recommended)
- **Git**
- **Optional for full-stack production emulation:** Docker Desktop (runs PostgreSQL 16 + Redis 7 via `docker compose up --build`)

### First-Time Local Setup (SQLite + In-Memory Dev Mode)
```bash
# 1. Clone the repository
git clone <YOUR_GITHUB_REPO_URL>
cd capstone2

# 2. Install root, server, and client dependencies
npm run install:all

# 3. Create local environment config
cp server/.env.example server/.env

# 4. Seed sample societies and accounts
npm run seed

# 5. Start API (:5000) and Vite React UI (:5173)
npm run dev
```

### Full Production Stack (PostgreSQL + Redis + Docker)
```bash
docker compose up --build
```
Set real secrets (`JWT_SECRET`, `CLIENT_ORIGIN`, `SMTP_*`, `RAZORPAY_*`) via `.env` or your container orchestrator before deploying live.

---

## 2. Branch & Pull Request Workflow (For Employees)

Never push commits directly to `main`. Every change goes through a feature branch and Pull Request:

```bash
# Sync latest main
git checkout main
git pull origin main

# Create a scoped branch
git checkout -b feature/your-task-name   # or fix/bug-name

# Work cleanly, then verify before committing
npm test
npm run build

# Commit and push your branch
git add -A
git commit -m "Describe the change clearly"
git push -u origin feature/your-task-name
```

Open a Pull Request into `main` on GitHub. Automated **SmartSociety CI** checks (`npm test`, `npm run build`, and `npm audit`) will run automatically on every PR.

---

## 3. Code Rules to Remember

- **API Validation Parity:** Every `/api/*` route must have a strict schema in `server/src/security/validation.js`.
- **PostgreSQL + SQLite Portability:** Use helpers from `server/src/db.js` (`nowIso`, `daysAgoIso`, `dateOnlyStr`, `dayRangeIso`). Do not use SQLite-only `datetime()`, `strftime()`, or `julianday()`.
- **Multi-Society Isolation:** Always scope queries and media access by `req.user.society_id`.
- **Secrets:** Never commit `.env`, API keys, or local database files (`server/data/`, `server/uploads/`).

---

## 4. Recommended GitHub Admin Settings (Company / Team Governance)

Once pushed to a **Private** repository (ideally inside a GitHub Organization):
1. **Settings → Collaborators and teams:** Create a team (e.g. `engineering`) and assign **Write** access so employees can push feature branches and open PRs without changing repo settings.
2. **Settings → Branches → Branch protection rules (`main`):**
   - Enable **Require a pull request before merging** (at least 1 approval).
   - Enable **Require status checks to pass before merging** (`test-build-audit` from `SmartSociety CI`).
   - Enable **Do not allow bypassing the above settings** (or restrict direct pushes to admins only).
3. **Settings → Security → Secret scanning & Dependabot alerts:** Keep enabled for automated leak & vulnerability alerts.
