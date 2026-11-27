---
name: pontaj-ui-apple-vercel
description: >-
  UI/UX design, CSS, and iOS Safari mobile ergonomics skill for Pontaj Digital,
  combining Apple Human Interface Guidelines (Tahoe aesthetic), Vercel Web
  Interface Guidelines, and Anthropic frontend-design standards. Use whenever
  creating, modifying, or reviewing React components, CSS, Tailwind classes,
  modals, forms, tables, or responsive mobile/admin views.
---

# Pontaj Digital UI — Apple HIG + Vercel Web Guidelines

> **Companion Design & Audit Skill:** Always apply `.agents/skills/apple-design-skill/SKILL.md` (`dickwu/apple-design-skill` 8 principles, 5 lenses, Dual-Track Liquid Glass model, numeric contrast/touch/Dynamic Type thresholds, and Reduced Transparency/High Contrast rules) alongside this checklist.

## 1. iOS Safari & Mobile Ergonomics (Mandatory)
- **Zero Auto-Zoom Without Breaking Accessibility:** Keep `<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />` (never `user-scalable=no` or `maximum-scale=1.0`). Ensure `<input>`, `<select>`, and `<textarea>` compute to `>= 16px` (`max(1rem, 1em)`) on mobile/coarse pointers.
- **Touch Targets & Tap Latency:** Interactive controls on touch devices (navigation items, form inputs/buttons, modal actions) must be at least `44×44px` (`min-block-size: 44px`). Always enable `touch-action: manipulation` on interactive controls.
- **Safe Areas:** Fixed top/bottom bars (such as `EmployeeLayout.jsx` bottom nav) must pad with `env(safe-area-inset-bottom, 0px)` and `html` must set `scroll-padding-bottom` so focused inputs stay above fixed bars.
- **Modal Scroll Containment:** Apply `overscroll-behavior: contain` on modal backdrops and scrollable dialog bodies (`fixed inset-0` + `overflow-y-auto`). Support `Escape` to dismiss, `role="dialog"`, `aria-modal="true"`, and never mutate `<html>`/`<body>` `overflow: hidden` to lock scroll.

## 2. Multilingual & Responsive Layout (5 Locales: `ro`, `en`, `de`, `fr`, `hu`)
- Always verify text expansion for German (`de`), Hungarian (`hu`), and French (`fr`) strings.
- Put `min-w-0` (`min-inline-size: 0`) on flex/grid children holding text alongside buttons or icons so long translations wrap instead of forcing horizontal page overflow at `320px` (`iPhone SE`).
- Never use `overflow-x: hidden` on `html`/`body` to mask layout bugs—fix the overflowing element instead.
- Never truncate headings with ellipses unnecessarily; use `text-wrap: balance` on short headings (`h1, h2, h3`) and `text-wrap: pretty` on body copy.

## 3. Apple HIG / macOS Tahoe Visual Craft
- **Typography & Numerics:** Use the native Apple system font stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", system-ui, sans-serif`). Always use `tabular-nums` (`font-variant-numeric: tabular-nums`) on times, hours, employee codes, dates, prices, counts, and table cells.
- **Hierarchy & Surfaces:** Prefer crisp low-opacity borders (`rgba(15, 23, 42, 0.08)` in light mode, `rgba(255, 255, 255, 0.08)` in dark mode), clean whitespace, and consistent corner radii (`rounded-xl`, `rounded-2xl`, `rounded-full` for pills) rather than heavy shadows or arbitrary `!important` overrides.
- **Forms & Autofill:** Pair every control with a visible `<label for="...">`, set proper `autocomplete`, `inputmode` (`numeric` for PINs), `enterkeyhint`, and `autocorrect="off" autocapitalize="none" spellcheck="false"` for employee codes/emails/IDs. Keep `:focus-visible` outlines clear.
- **Reduced Motion:** Only apply spatial transitions/animations (`fadeIn`, `slideUp`, `scaleIn`, `scroll-behavior: smooth`) inside `@media (prefers-reduced-motion: no-preference)`. Never use `animation-duration: 0.01ms` hacks.

## 4. Verification
After UI changes:
1. Run `cd frontend && npm run build`.
2. Run the automated Puppeteer audit (see `mobile-webapp-testing` skill) across `320px`, `375px`, `390px`, `430px`, and `1440px` viewports.
