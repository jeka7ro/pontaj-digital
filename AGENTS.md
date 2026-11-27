# Pontaj Digital — Workspace Engineering Rules (`AGENTS.md`)

> Integrated standards from **Karpathy Guidelines**, **Superpowers**, **Apple HIG**, **Vercel Web Interface Guidelines**, **Anthropic Webapp Testing**, and **Matt Pocock Skills**, combined with strict local safety rules in `AGENT_RULES.md`.

---

## 0. Workspace & Git Safety (Non-Negotiable)
- **Workspace Exclusivity:** Read, write, and execute commands **strictly inside** this repository root (`pontaj_digital`) and its subdirectories. Never access parent or sibling directories.
- **No Unapproved Push:** Never run `git push` or force-push to remote without explicit user approval. Never run `git add -A` when unrelated working-tree edits exist—stage only verified task files.
- **Protect Live Workers & Shared Supabase DB:**
  - `backend/.env` connects to the shared PostgreSQL database used in production. Never delete or mutate production worker/timesheet rows during testing; delete only synthetic test records created by your test (by exact UUID in a `finally` block).
  - Do **not** alter `backend/app/api/auth.py`, `backend/app/api/clockin.py`, `frontend/src/pages/Login.jsx` auth submission, `frontend/src/pages/employee/ClockInPage.jsx` clock-in logic, `frontend/src/store/authStore.js`, or `frontend/src/lib/api.js` without explicit request and full regression proof.
  - Keep database migrations idempotent (`IF NOT EXISTS`, `begin_nested()` savepoints in PostgreSQL) and backward-compatible with currently deployed Render code.

---

## 1. Karpathy Guidelines (Behavioral Core)
1. **Think Before Coding:**
   - Do not assume silently. State assumptions, schema constraints, and trade-offs explicitly.
   - When multiple valid architectures or interpretations exist, present them concisely before making sweeping changes.
2. **Simplicity First:**
   - Write the minimum clean code that solves the exact problem. Avoid speculative abstractions, unused config flags, or single-use wrappers.
   - Never create one-off root `patch_*.py` / `patch_*.js` scripts that regex-rewrite unrelated UI files.
3. **Surgical Changes:**
   - Touch only the lines and files strictly required by the task. Leave adjacent working code, comments, and unrelated styles intact.
   - Remove only dead imports/variables introduced by your own change.
4. **Goal-Driven Execution:**
   - Convert every request into concrete, verifiable checks (`1. [Change] -> verify: [command/assertion]`) and iterate until all checks pass.

---

## 2. Superpowers Iron Laws (Debugging & Completion)
1. **Systematic Debugging — *NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST*:**
   - Before editing code for any bug, inspect the actual database schema/data, server logs, API response payloads, and frontend state flow to prove the root cause.
2. **Verification Before Completion — *NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE*:**
   - Never claim a fix works from memory or prior runs. After the final edit, run fresh verification:
     - Backend changes: FastAPI `TestClient` / Python assertion checks (plus read-only worker `GET` regression suite).
     - Frontend changes: `cd frontend && npm run build` AND headless mobile/desktop viewport verification via `.agents/skills/mobile-webapp-testing/scripts/audit_viewports.mjs`.

---

## 3. UI & Mobile Standards (Apple HIG + Vercel Web Guidelines)
- Load `.agents/skills/apple-tahoe-tenant-design/SKILL.md`, `.agents/skills/apple-design-skill/SKILL.md`, and `.agents/skills/pontaj-ui-apple-vercel/SKILL.md` before any frontend UI/CSS task.
- Respect the Dual-Track Material Model (`ui-glass-sidebar` / `ui-glass-toolbar` only on floating chrome/sticky headers/nav bars/popovers; crisp opaque neutral `ui-card` / `ui-sheet` on data content with zero bluish dark cards), dynamic `--tenant-accent` via `applyTenantTheme()`, `>= 4.5:1` text contrast (`>= 3:1` large text/UI boundaries), `prefers-reduced-transparency`, `prefers-contrast`, and `8pt` grid discipline.
- All mobile form controls (`<input>`, `<select>`, `<textarea>`) must compute to `>= 16px` (`max(1rem, 1em)`) on touch devices to prevent iOS Safari auto-zoom; never block accessibility pinch-zoom (`user-scalable=no`).
- Use `min-width: 0` on flex/grid text columns so all 5 locales (`ro`, `en`, `de`, `fr`, `hu`) wrap or truncate cleanly without horizontal overflow down to `320px`.
- Respect `env(safe-area-inset-*)`, `overscroll-behavior: contain` in modals, `touch-action: manipulation`, `tabular-nums` on numbers/codes/hours, and `@media (prefers-reduced-motion: no-preference)`.
