---
name: pr-review-gate
description: >-
  Two-axis pre-commit and pre-push code review gate for Pontaj Digital
  (inspired by mattpocock/skills and obra/superpowers). Use before committing or
  pushing changes to review Spec/Correctness, Repo Standards, Worker Protection,
  and DB compatibility.
---

# Pre-Push Review Gate (Two-Axis Review)

Run this checklist before any `git commit` or `git push`.

## Axis 1 — Spec & Correctness
1. **Reproduce & Verify:** Did you reproduce the bug or verify the requirement with a real check (FastAPI `TestClient`, schema query, or Puppeteer audit) after your final edit?
2. **Edge Cases:** Are empty/whitespace inputs, `null` DB fields, paginated `{ users / sites }` vs array responses, and trailing slashes (`redirect_slashes=False` in `backend/main.py`) handled?
3. **Clean State:** Did you delete any temporary test records created in Supabase by their exact UUID, leaving zero test artifacts in the live DB?

## Axis 2 — Repo Standards & Production Safety
1. **Surgical Diff:** Inspect `git diff --stat` and `git diff`. Are unrelated files (like old `patch_ui.js` / `tahoe-skin.css` working-tree changes) excluded from staging?
2. **Worker Flow Protection:** Verify `auth.py`, `clockin.py`, `Login.jsx`, `ClockInPage.jsx`, `authStore.js`, and `api.js` were not broken, and run read-only `GET` checks with a real active worker token (`/api/sites/`, `/api/clockin/status`, `/api/teams/my-team`, `/api/alerts/active`, `/api/timesheets/`).
3. **Shared DB Compatibility:** If `backend/app/models.py` or `_run_migrations` changed, verify `inspect(engine)` shows zero missing columns/type mismatches and confirm migrations do not break the currently deployed Render code.
4. **Build & Viewport Proof:** Confirm `cd frontend && npm run build` passes and `.agents/skills/mobile-webapp-testing/scripts/audit_viewports.mjs` reports zero errors.
