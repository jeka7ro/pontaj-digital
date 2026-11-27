import puppeteer from 'puppeteer';

const BASE_URL = process.env.AUDIT_URL || 'http://localhost:5173';

const VIEWPORTS = [
  { name: 'iPhone SE (320)', width: 320, height: 568, isMobile: true, hasTouch: true },
  { name: 'iPhone Mini (375)', width: 375, height: 812, isMobile: true, hasTouch: true },
  { name: 'iPhone 16 (390)', width: 390, height: 844, isMobile: true, hasTouch: true },
  { name: 'iPhone Pro Max (430)', width: 430, height: 932, isMobile: true, hasTouch: true },
  { name: 'Desktop (1440)', width: 1440, height: 900, isMobile: false, hasTouch: false },
];

const PUBLIC_ROUTES = ['/login', '/admin/login'];
const AUTH_EMPLOYEE_ROUTES = ['/', '/timesheets/new', '/sesizari', '/emergencies', '/material-requests'];
const AUTH_ADMIN_ROUTES = ['/admin/dashboard', '/admin/teams', '/admin/alerts'];

async function createTokensIfAvailable() {
  // Optional: only used if backend/.env and python3 are available locally
  if (process.env.SKIP_AUTH_AUDIT === '1') return {};
  try {
    const { execFileSync } = await import('node:child_process');
    const py = `
import json
from sqlalchemy import text
from app.database import engine
from app.api.admin_auth import create_access_token as create_admin_token
from app.auth import create_access_token as create_emp_token

with engine.connect() as conn:
    emp = conn.execute(text("SELECT u.id, u.full_name, u.employee_code, r.code as role_code, r.name as role_name FROM users u JOIN roles r ON u.role_id = r.id WHERE u.is_active = true AND r.code = 'WORKER' LIMIT 1")).mappings().first()
    adm = conn.execute(text("SELECT id, email, full_name, role, is_super_admin FROM admins WHERE is_active = true LIMIT 1")).mappings().first()

out = {}
if emp:
    out['emp'] = {
        'token': create_emp_token({'sub': emp['id']}),
        'user': {'id': emp['id'], 'full_name': emp['full_name'], 'employee_code': emp['employee_code'], 'role': {'code': emp['role_code'], 'name': emp['role_name']}}
    }
if adm:
    out['adm'] = {
        'token': create_admin_token({'sub': adm['id'], 'email': adm['email'], 'role': adm['role'], 'is_super_admin': bool(adm['is_super_admin'])}),
        'admin': {'id': adm['id'], 'email': adm['email'], 'full_name': adm['full_name'], 'role': adm['role'], 'is_super_admin': bool(adm['is_super_admin'])}
    }
print(json.dumps(out))
`;
    const raw = execFileSync('python3', ['-c', py], {
      cwd: 'backend',
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    return JSON.parse(raw.split('\n').pop());
  } catch (err) {
    console.warn('⚠️  Skipping authenticated routes (could not generate local tokens):', err.message);
    return {};
  }
}

async function auditPage(page, route, vp, opts = {}) {
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];

  const onConsole = (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      // Ignore expected 404 when worker has no timesheet today
      if (!txt.includes('404')) consoleErrors.push(txt);
    }
  };
  const onPageError = (err) => pageErrors.push(err.message);
  const onResponse = (res) => {
    if (res.status() >= 500 || (res.status() >= 400 && !res.url().includes('/timesheets/today'))) {
      httpErrors.push(`${res.status()} ${res.url()}`);
    }
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('response', onResponse);

  try {
    await page.setViewport({
      width: vp.width,
      height: vp.height,
      isMobile: vp.isMobile,
      hasTouch: vp.hasTouch,
      deviceScaleFactor: vp.isMobile ? 2 : 1,
    });

    await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('#root > *', { timeout: 10000 }).catch(() => {});
    await page.waitForFunction(
      () => !document.querySelector('.animate-spin'),
      { timeout: 6000 }
    ).catch(() => {});
    await new Promise((r) => setTimeout(r, 500));

    // Optional modal interaction check for /admin/teams
    let modalCheck = null;
    if (opts.openTeamsModal && route === '/admin/teams') {
      const clicked = await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Echipă Nouă')
        );
        if (btn) {
          btn.click();
          return true;
        }
        return false;
      });
      if (clicked) {
        await new Promise((r) => setTimeout(r, 300));
        modalCheck = await page.evaluate(() => {
          const overlay = document.querySelector('.fixed.inset-0');
          if (!overlay) return { opened: false };
          const panel = overlay.firstElementChild;
          const rect = panel ? panel.getBoundingClientRect() : null;
          const ovStyle = getComputedStyle(overlay);
          const panelStyle = panel ? getComputedStyle(panel) : null;
          return {
            opened: true,
            overlayOverscroll: ovStyle.overscrollBehaviorY || ovStyle.overscrollBehavior,
            panelOverscroll: panelStyle ? (panelStyle.overscrollBehaviorY || panelStyle.overscrollBehavior) : null,
            fitsWidth: rect ? rect.width <= window.innerWidth + 1 : false,
            fitsHeight: rect ? rect.height <= window.innerHeight + 1 : false,
          };
        });
      }
    }

    const metrics = await page.evaluate((isMobile) => {
      const rootOverflow = document.documentElement.scrollWidth - window.innerWidth;
      const smallInputs = [];
      const smallTargets = [];

      if (isMobile) {
        const controls = document.querySelectorAll('input, select, textarea');
        for (const el of controls) {
          if (el.type === 'checkbox' || el.type === 'radio' || el.type === 'file' || el.type === 'hidden') continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const fs = parseFloat(cs.fontSize);
          if (fs < 16) {
            smallInputs.push({
              tag: el.tagName.toLowerCase(),
              placeholder: el.getAttribute('placeholder') || el.name || '',
              fontSize: fs,
            });
          }
          if (rect.height < 44) {
            smallTargets.push({
              tag: el.tagName.toLowerCase(),
              text: el.getAttribute('placeholder') || el.tagName,
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            });
          }
        }

        const primaryBtns = document.querySelectorAll('form button[type="submit"], nav a, nav button');
        for (const el of primaryBtns) {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.height < 44 || rect.width < 44) {
            smallTargets.push({
              tag: el.tagName.toLowerCase(),
              text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30),
              width: Math.round(rect.width),
              height: Math.round(rect.height),
            });
          }
        }
      }

      const viewportMeta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '';
      return {
        rootOverflow,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        viewportMeta,
        smallInputs,
        smallTargets,
      };
    }, vp.isMobile);

    return {
      route,
      viewport: vp.name,
      consoleErrors,
      pageErrors,
      httpErrors,
      modalCheck,
      ...metrics,
    };
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    page.off('response', onResponse);
  }
}

async function launchBrowser() {
  const launchArgs = ['--no-sandbox', '--disable-setuid-sandbox'];
  try {
    return await puppeteer.launch({ headless: 'new', args: launchArgs });
  } catch {
    return await puppeteer.launch({ headless: 'new', channel: 'chrome', args: launchArgs });
  }
}

async function main() {
  const tokens = await createTokensIfAvailable();
  const browser = await launchBrowser();

  const results = [];
  let failures = 0;

  const reportResult = (r) => {
    results.push(r);
    const issues = [];
    if (r.pageErrors.length) issues.push(`pageErrors=${JSON.stringify(r.pageErrors)}`);
    if (r.consoleErrors.length) issues.push(`consoleErrors=${JSON.stringify(r.consoleErrors)}`);
    if (r.httpErrors.length) issues.push(`httpErrors=${JSON.stringify(r.httpErrors)}`);
    if (r.rootOverflow > 1) issues.push(`overflow=${r.rootOverflow}px (${r.scrollWidth}>${r.innerWidth})`);
    if (r.smallInputs.length) issues.push(`smallInputs=${JSON.stringify(r.smallInputs)}`);
    if (r.smallTargets.length) issues.push(`smallTargets=${JSON.stringify(r.smallTargets)}`);
    if (r.viewportMeta.includes('user-scalable=no')) issues.push('viewportBlocksZoom');
    if (r.modalCheck && !r.modalCheck.opened) issues.push('teamsModalFailedToOpen');
    if (r.modalCheck && r.modalCheck.opened && (!r.modalCheck.fitsWidth || !r.modalCheck.fitsHeight)) {
      issues.push(`modalOverflow=${JSON.stringify(r.modalCheck)}`);
    }
    if (r.modalCheck && r.modalCheck.opened && r.modalCheck.panelOverscroll !== 'contain') {
      issues.push(`modalMissingOverscrollContain=${r.modalCheck.panelOverscroll}`);
    }

    if (issues.length) {
      failures += 1;
      console.log(`❌ [${r.viewport}] ${r.route}: ${issues.join(' | ')}`);
    } else {
      console.log(`✅ [${r.viewport}] ${r.route} (overflow=${r.rootOverflow}px${r.modalCheck ? ', modal=OK' : ''})`);
    }
  };

  try {
    await browser.defaultBrowserContext().overridePermissions(BASE_URL, ['geolocation']);
    const page = await browser.newPage();
    await page.setGeolocation({ latitude: 44.364, longitude: 25.774 });

    // 1. Public routes across all 5 viewports
    for (const vp of VIEWPORTS) {
      for (const route of PUBLIC_ROUTES) {
        reportResult(await auditPage(page, route, vp));
      }
    }

    // 2. Authenticated employee mobile viewports
    if (tokens.emp) {
      await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
      await page.evaluate((emp) => {
        localStorage.setItem(
          'auth-storage',
          JSON.stringify({ state: { user: emp.user, accessToken: emp.token, refreshToken: emp.token }, version: 0 })
        );
      }, tokens.emp);

      for (const vp of VIEWPORTS.filter((v) => v.isMobile)) {
        for (const route of AUTH_EMPLOYEE_ROUTES) {
          reportResult(await auditPage(page, route, vp));
        }
      }
    }

    // 3. Authenticated admin viewports (desktop + 390px mobile + modal check)
    if (tokens.adm) {
      await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'domcontentloaded' });
      await page.evaluate((adm) => {
        localStorage.setItem(
          'admin-storage',
          JSON.stringify({ state: { admin: adm.admin, token: adm.token }, version: 0 })
        );
      }, tokens.adm);

      for (const vp of VIEWPORTS.filter((v) => v.width === 1440 || v.width === 390)) {
        for (const route of AUTH_ADMIN_ROUTES) {
          reportResult(await auditPage(page, route, vp, { openTeamsModal: true }));
        }
      }
    }
  } finally {
    await browser.close();
  }

  if (failures > 0) {
    console.error(`\nAudit finished with ${failures} failing route/viewport checks.`);
    process.exit(1);
  }
  console.log(`\nAll ${results.length} route/viewport checks passed!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
