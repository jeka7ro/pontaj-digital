---
name: apple-design-skill
description: Apple Human Interface Guidelines & macOS Tahoe Liquid Glass design and 5-lens audit framework (based on dickwu/apple-design-skill). Use whenever designing, reviewing, or auditing UI surfaces, contrast, dynamic type, touch targets, navigation chrome, or Liquid Glass translucency in Pontaj Digital.
---

# Apple Design Skill (`dickwu/apple-design-skill` Integration)

Design, implement, and audit interfaces using Apple Human Interface Guidelines (HIG) across **Eight Design Principles**, **Five Audit Lenses**, the **Dual-Track Material Model** (Liquid Glass vs. Content Layer), and strict **numeric accessibility thresholds**.

---

## 1. Eight Apple Design Principles

1. **Purpose** — Every element serves clear utility; strip decorative clutter and redundant chrome so construction workers and admins complete tasks immediately.
2. **Agency** — Keep the user in control: reversible actions, explicit confirmation before destructive operations, never hijack scroll or auto-submit unexpectedly.
3. **Responsibility** — Protect user privacy, battery, accessibility settings (`prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-contrast`), and assistive technology semantics.
4. **Familiarity** — Follow platform conventions (iOS Safari touch ergonomics, macOS Tahoe sidebar + sticky inspector/header bars, standard iconography paired with accessible labels).
5. **Flexibility** — Adapt gracefully across viewports (`320px` iPhone SE → `1440px` desktop), text scaling (`text-scale: scale`), dark/light appearance, and 5 locales (`ro`, `en`, `de`, `fr`, `hu`).
6. **Simplicity** — Reduce cognitive load through clear visual hierarchy, progressive disclosure, grouped controls, and scannable `tabular-nums` alignment.
7. **Craft** — Align spacing to an **`8pt` grid** (`4pt` micro-adjustments only where optical balance requires), crisp `1px` hairline separators, consistent border radii, and intentional depth.
8. **Delight** — Subtle, hardware-respectful motion (springs/transitions gated behind `prefers-reduced-motion: no-preference`) and tactile feedback (`touch-action: manipulation`, focus rings).

---

## 2. Numeric Accessibility & Ergonomic Thresholds

| Metric | Mobile / Touch (`pointer: coarse` / `<768px`) | Desktop / Pointer |
| :--- | :--- | :--- |
| **Text contrast (`<= 17pt`)** | **≥ 4.5:1** | **≥ 4.5:1** |
| **Large/bold text (`>= 18pt` or bold `>= 14pt`) & UI boundaries/icons** | **≥ 3:1** | **≥ 3:1** |
| **Control touch/click target** | **≥ 44×44 pt** default (`28×28 pt` absolute minimum) | **≥ 28×28 pt** default (`20×20 pt` absolute minimum) |
| **Typography floor (Dynamic Type)** | **`17pt`** default body / **`11pt`** absolute minimum (`>= 16px` on form inputs to stop iOS Safari auto-zoom) | **`13pt`** default body / **`10pt`** absolute minimum |
| **Spacing rhythm** | **`8pt` grid** (`8 / 16 / 24 / 32 px`) | **`8pt` grid** (`8 / 16 / 24 / 32 px`) |

---

## 3. Dual-Track Material Model (Liquid Glass vs. Content Layer)

Strictly separate **Navigation / Floating Controls** from **Scrollable Content Surfaces**:

1. **Liquid Glass Track (Floating Chrome & Controls ONLY):**
   - Reserved exclusively for persistent chrome and transient overlays floating over content: bottom tab bar (`EmployeeLayout`), sticky admin header & sidebar controls (`AdminDashboard`), sticky table headers (`DataTable`), modals (`DialogOverlay`), and floating toast notifications (`ToastOverlay`).
   - Uses translucent background (`rgba` / `color-mix`), `backdrop-filter: blur(20px) saturate(180%)`, subtle hairline edge (`rgba(255,255,255,0.22)` / `rgba(15,23,42,0.08)`), and soft elevation shadow.
   - **Clear vs. Tinted Balance:** Ensure underlying text or colors never drop interactive labels below **`4.5:1`** contrast (`3:1` for boundaries/icons). Tint translucent surfaces (`white/82` light, `slate-900/82` dark) when content scrolls directly behind controls.
   - **Mandatory Fallbacks:**
     - `@media (prefers-reduced-transparency: reduce)`: Replace backdrop blur/translucency with opaque high-contrast backgrounds (`backdrop-filter: none`).
     - `@media (prefers-contrast: more)`: Strengthen borders (`>= 1px` visible divider) and foreground/background contrast.
     - `@media (forced-colors: active)`: Map borders/surfaces/text cleanly to CSS system colors (`Canvas`, `CanvasText`, `ButtonText`, `Highlight`).

2. **Content Layer Track (Cards, Forms, Tables, Lists):**
   - Never apply heavy glass blur behind primary form inputs, long data tables, or reading cards—keep content layers crisp, neutral, and opaque (`--apple-surface`, `--apple-surface-secondary`) so text, badges, and status colors stay razor-sharp.

---

## 4. Five Audit Lenses

Evaluate any screen or component through these 5 lenses in order:

1. **Accessibility *(Blocking)*** — Contrast (`4.5:1` / `3:1`), target sizes (`44×44` mobile / `28×28` desktop), semantic landmarks (`<nav aria-label>`, `<th scope="col">`, `tabindex="0"` scrollable regions, `role="dialog"`, `role="status"`), visible `:focus-visible` `outline`, non-`title` accessible names, Reduced Transparency / Reduced Motion / High Contrast compliance.
2. **Platform Conventions** — Native iOS Safari / macOS Tahoe behavior: `color-scheme: light dark`, `viewport-fit=cover` + `env(safe-area-inset-*)`, `16px+` mobile inputs, standard placement of Back/Close/Primary actions.
3. **Visual Design & Craft** — Dual-Track Liquid Glass discipline, `8pt` grid alignment, hairline separators, `tabular-nums` alignment on timesheets/PINs/totals, balanced density without crowding.
4. **Interaction** — Immediate press/focus feedback, `touch-action: manipulation`, modal `overscroll-behavior: contain`, keyboard navigation (Tab/Escape), zero horizontal overflow down to `320px`.
5. **Content & Writing** — Clear Romanian/localized microcopy (`ro`/`en`/`de`/`fr`/`hu`), concise action verbs ("Salvează", "Anulează", "Creează"), no raw JSON/UUID leaks in UI alerts/toasts.

---

## 5. Standard Apple Design Audit Report Format

When performing an audit, structure the report using these 6 sections:

1. **Summary** — 2–3 sentences, overall rating (`Excellent` / `Good` / `Needs work` / `Critical issues`), and single unifying thesis.
2. **Critical Findings** *(Blocking issues — e.g., contrast < `4.5:1`, missing accessible names, broken mobile targets, unreadable text over glass)*:
   - **What** failed + **Why** (citing principle/lens + rule threshold) + **Fix** (concrete code change).
3. **Improvements** — Prioritized as **High** / **Medium** / **Low**.
4. **Craft Notes** — Spacing (`8pt`), typography hierarchy, hairline alignment, `tabular-nums`, glass tinting refinements.
5. **What Works** — Verified strengths to preserve untouched.
6. **Platform Notes** — Specific behavior on iOS Safari touch devices vs. macOS/Desktop viewports.
