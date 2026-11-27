---
name: mobile-webapp-testing
description: >-
  Headless Chrome (Puppeteer) verification skill for Pontaj Digital. Emulates
  iPhone SE (320px), iPhone Mini (375px), iPhone 16 (390px), Pro Max (430px),
  and Desktop (1440px) viewports, opens key pages and modals, and mathematically
  measures overflow, input font sizes, touch targets, and console/network errors
  before reporting completion.
---

# Mobile & Desktop Webapp Testing (Puppeteer)

Use this skill whenever frontend UI, CSS, modals, forms, or layout changes are made, or before claiming UI verification is complete.

## Prerequisites
- Local servers running inside this workspace:
  - Backend: `http://localhost:6001`
  - Frontend: `http://localhost:5173`
- Puppeteer is installed at the repository root (`node_modules/puppeteer`).

## Automated Viewport & DOM Measurement Script
Run the bundled audit script from the repository root:

```bash
node .agents/skills/mobile-webapp-testing/scripts/audit_viewports.mjs
```

Optional environment variables:
- `AUDIT_URL` (defaults to `http://localhost:5173`)
- `AUDIT_ROUTES` (comma-separated routes, e.g. `/login,/admin/login`)

## What the Audit Verifies Mathematically
For each emulated device viewport (`320x568`, `375x812`, `390x844`, `430x932`, `1440x900`):
1. **Runtime Health:** Zero uncaught `pageerror` exceptions, zero console errors, zero HTTP responses `>= 500` (and flags unexpected `4xx` on UI assets/APIs).
2. **Horizontal Overflow:** `document.documentElement.scrollWidth <= window.innerWidth` (no horizontal scroll bleed).
3. **iOS Safari Auto-Zoom Prevention (`width <= 768px`):** Every visible `<input>` (non-checkbox/radio/file), `<select>`, and `<textarea>` has computed `fontSize >= 16px`.
4. **Touch Targets (`width <= 768px`):** Primary form inputs/selects/textareas, submit buttons, and bottom navigation links satisfy `height >= 44px` via `getBoundingClientRect()`.
5. **Text & Modal Integrity:** Checks `overscroll-behavior: contain` when `fixed inset-0` modals are opened and verifies modal content stays within viewport bounds.
