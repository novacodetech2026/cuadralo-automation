// Auth/onboarding E2E against a stateful Supabase mock (same response shapes as Supabase Auth/PostgREST).
// Run: start the app with `npx vite --port 3000` (VITE_SUPABASE_URL=https://xtumewhjfajrwgadzysi.supabase.co,
// VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_isolated_test_fixture), then `node tests/e2e/auth/run.mjs`.
import { chromium } from 'playwright';
import { createMock, BASE } from './mock.mjs';
const APP = process.env.APP_URL || 'http://127.0.0.1:3000/';
const results = [];
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const VPS = { mobile: { width: 390, height: 844 }, desktop: { width: 1366, height: 860 } };

async function open(mockOpts = {}, { vp = 'mobile', lang = 'es', session = null, hash = '', setup = null } = {}) {
  const mock = createMock(mockOpts);
  if (setup) hash = setup(mock) || hash;
  const ctx = await b.newContext({ viewport: VPS[vp] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => mock.pageErrors = [...(mock.pageErrors || []), e.message]);
  await page.addInitScript(({ lang }) => { try { localStorage.setItem('cuadralo.language', lang); } catch {} }, { lang });
  if (session) await page.addInitScript((s) => localStorage.setItem('sb-xtumewhjfajrwgadzysi-auth-token', JSON.stringify(s)), session);
  await page.route(`${BASE}/**`, mock.handler);
  await page.route('https://fonts.googleapis.com/**', (r) => r.abort());
  await page.goto(APP + hash);
  return { page, mock, ctx };
}
async function record(name, fn) {
  globalThis.__name=name;
  if (only && !only.some((o) => name.startsWith(o))) return;
  try { const detail = await fn(); results.push({ name, ok: true, detail }); console.log('PASS', name, detail ?? ''); }
  catch (e) { results.push({ name, ok: false, detail: e.message }); console.log('FAIL', name, '-', e.message.split('\n')[0]); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
async function gotoSignup(page) { await page.locator('#auth-email').waitFor(); await page.getByRole('button', { name: /crear cuenta|create account/i }).first().click(); await page.locator('#auth-display-name').waitFor(); }
async function fillSignup(page, email, pass = 'Cuadralo#2026x') { await page.fill('#auth-display-name', 'Ana QA'); await page.fill('#auth-email', email); await page.fill('#auth-password', pass); }
const submit = (page) => page.locator('form button[type=submit]').first();
const alertText = async (page) => (await page.locator('[role=alert]').first().innerText({ timeout: 8000 })).trim();

async function completeOnboarding(page, mock, { doubleClick = false, reloadAfterStep2 = false } = {}) {
  const log=(m)=>process.env.DEBUG&&console.log('  ..',m);
  log('wait step1'); await page.locator('#onboarding-display-name').waitFor({ timeout: 15000 }); log('step1');
  await submit(page).click();
  await page.locator('#onboarding-business-name').waitFor(); log('step2');
  await page.fill('#onboarding-business-name', 'Colmado QA');
  await page.locator('form button[aria-pressed]').first().click();
  if (doubleClick) await submit(page).dblclick(); else await submit(page).click();
  log('submitted2'); await page.locator('form button[aria-pressed]').first().waitFor(); log('step3');
  await page.waitForTimeout(300);
  if (reloadAfterStep2) { await page.reload(); await page.waitForTimeout(1500); }
  // step 3 (focus) – may already be current after reload
  for (let guard = 0; guard < 6; guard++) {
    if (await page.getByRole('button', { name: /comenzar prueba|iniciar prueba|start free trial|prueba gratuita/i }).count()) break;
    const pressed = page.locator('form button[aria-pressed]');
    if (await pressed.count()) {
      const already = await page.locator('form button[aria-pressed=true]').count();
      if (!already) await pressed.last().click();
    }
    log('loop '+guard); await submit(page).click({timeout:5000}); await page.waitForTimeout(400);
  }
  await page.getByRole('button', { name: /comenzar prueba|iniciar prueba|start free trial|prueba gratuita/i }).first().click();
  // Default step-4 choice is "add first product": the app lands on the product form.
  await page.getByRole('button', { name: /^inicio$/i }).first().waitFor({ timeout: 15000 });
  mock.landedOn = (await page.getByText(/nuevo producto/i).count()) ? 'agregar-producto' : 'inicio';
  await page.getByRole('button', { name: /^inicio$/i }).first().click();
  await page.locator('[data-perf-bar]').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(300);
}

for (const vp of ['mobile', 'desktop']) {
  await record(`signup-full-${vp}`, async () => {
    const { page, mock, ctx } = await open({ autoconfirm: true }, { vp });
    await gotoSignup(page); await fillSignup(page, `new-${vp}@example.invalid`);
    await submit(page).click();
    await completeOnboarding(page, mock, { doubleClick: true });
    const bizCount = Object.keys(mock.businesses).length; const upserts = mock.upserts;
    const biz = Object.values(mock.businesses)[0];
    assert(bizCount === 1, `businesses=${bizCount}`);
    assert(upserts === 1, `upsert calls=${upserts} (double click)`);
    assert(mock.profiles[Object.values(mock.users)[0].id].onboarding_completed === true, 'onboarding not completed');
    assert(await page.getByText('Colmado QA').first().isVisible(), 'dashboard not shown');
    // first operation: register an expense
    await page.getByRole('button', { name: /registrar gasto/i }).first().click();
    await page.fill('#expense-amount', '125.50'); await page.fill('#expense-description', 'Bolsas');
    await page.locator('form button[type=submit]').last().click(); await page.waitForTimeout(800);
    assert(mock.expenses.length === 1 && Number(mock.expenses[0].amount) === 125.5, `expenses=${JSON.stringify(mock.expenses)}`);
    await page.reload(); await page.waitForTimeout(1500);
    const stillIn = await page.getByText('Colmado QA').first().isVisible().catch(() => false);
    assert(stillIn, 'session not persisted after reload');
    await page.screenshot({ path: `/tmp/cuadralo-e2e-${vp}-dashboard.png` });
    await ctx.close();
    return `landed=${mock.landedOn} business=${biz.name}/${biz.currency}/${biz.timezone}/lang=${biz.language} trialStarts=${mock.trialStarts ?? 0} upserts=${upserts} expense=ok reload=ok errors=${(mock.pageErrors||[]).length}`;
  });
}

await record('signup-needs-confirmation', async () => {
  const { page, mock, ctx } = await open({ autoconfirm: false });
  await gotoSignup(page); await fillSignup(page, 'confirm@example.invalid'); await submit(page).click();
  await page.getByText('confirm@example.invalid').first().waitFor({ timeout: 8000 });
  const txt = (await page.locator('main, body').first().innerText()).slice(0, 400).replace(/\n+/g, ' | ');
  await ctx.close(); return txt.slice(0, 160);
});

await record('signup-duplicate-email', async () => {
  const { page, mock, ctx } = await open({ autoconfirm: false });
  mock.createUser('dup@example.invalid', 'Cuadralo#2026x', {}, true);
  await gotoSignup(page); await fillSignup(page, 'dup@example.invalid'); await submit(page).click();
  const msg = await alertText(page); await ctx.close();
  assert(/ya existe/i.test(msg), `got: ${msg}`); return msg;
});

await record('login-unconfirmed', async () => {
  const { page, mock, ctx } = await open();
  mock.createUser('pending@example.invalid', 'Cuadralo#2026x', {}, false);
  await page.fill('#auth-email', 'pending@example.invalid'); await page.fill('#auth-password', 'Cuadralo#2026x'); await submit(page).click();
  const msg = await alertText(page); await ctx.close(); assert(/confirm/i.test(msg), msg); return msg;
});

await record('network-down-on-signup', async () => {
  const { page, ctx } = await open({ fault: (p) => p === '/auth/v1/signup' ? 'abort' : null });
  await gotoSignup(page); await fillSignup(page, 'net@example.invalid'); await submit(page).click();
  const msg = await alertText(page); await ctx.close(); assert(/conexi/i.test(msg), msg); return msg;
});

await record('slow-network-double-submit', async () => {
  const { page, mock, ctx } = await open({ autoconfirm: false, fault: (p) => p === '/auth/v1/signup' ? 2500 : null });
  await gotoSignup(page); await fillSignup(page, 'slow@example.invalid');
  await submit(page).click(); await page.waitForTimeout(150);
  const disabled = await submit(page).isDisabled(); await submit(page).click({ force: true }).catch(() => {});
  await page.getByText('slow@example.invalid').first().waitFor({ timeout: 8000 });
  const n = mock.calls.filter((c) => c.path === '/auth/v1/signup').length; await ctx.close();
  assert(n === 1, `signup requests=${n}`); return `button disabled while waiting=${disabled}, requests=${n}`;
});

await record('rate-limit', async () => {
  const { page, ctx } = await open({ fault: (p) => p === '/auth/v1/signup' ? { status: 429, body: { error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' } } : null });
  await gotoSignup(page); await fillSignup(page, 'rl@example.invalid'); await submit(page).click();
  const msg = await alertText(page); await ctx.close(); return msg;
});

await record('interrupted-onboarding-resume', async () => {
  const { page, mock, ctx } = await open({ autoconfirm: true });
  await gotoSignup(page); await fillSignup(page, 'resume@example.invalid'); await submit(page).click();
  await completeOnboarding(page, mock, { reloadAfterStep2: true });
  const n = Object.keys(mock.businesses).length; await ctx.close();
  assert(n === 1, `businesses=${n}`); assert(mock.members.length === 1, `members=${mock.members.length}`);
  return `businesses=${n} members=${mock.members.length} upserts=${mock.upserts}`;
});

await record('invited-employee-skips-onboarding', async () => {
  const { page, mock, ctx } = await open({});
  const owner = mock.createUser('owner@example.invalid', 'x', {}, true);
  const bid = crypto.randomUUID();
  mock.businesses[bid] = { id: bid, name: 'Tienda Invitante', currency: 'DOP', timezone: 'America/Santo_Domingo', language: 'es', created_by: owner.id };
  mock.members.push({ id: crypto.randomUUID(), business_id: bid, user_id: owner.id, role: 'owner', created_at: new Date().toISOString() });
  mock.invitations.push({ business_id: bid, email: 'emp@example.invalid', role: 'employee', status: 'pending' });
  mock.createUser('emp@example.invalid', 'Cuadralo#2026x', {}, true);
  await page.fill('#auth-email', 'emp@example.invalid'); await page.fill('#auth-password', 'Cuadralo#2026x'); await submit(page).click();
  await page.getByText('Tienda Invitante').first().waitFor({ timeout: 10000 });
  const onboardingShown = await page.locator('#onboarding-business-name, #onboarding-display-name').count();
  const n = Object.keys(mock.businesses).length; await ctx.close();
  assert(onboardingShown === 0 && n === 1 && !mock.upserts, `onboarding=${onboardingShown} businesses=${n} upserts=${mock.upserts}`);
  return 'landed in inviter workspace as employee, no business created';
});

await record('password-recovery', async () => {
  const { page, mock, ctx } = await open({}, { setup: (m) => {
    m.createUser('reset@example.invalid', 'Old#Pass2026x', {}, true);
    const s = m.signInAs('reset@example.invalid');
    return `#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&expires_at=${s.expires_at}&token_type=bearer&type=recovery`;
  } });
  await page.locator('#reset-password').waitFor({ timeout: 10000 });
  await page.fill('#reset-password', 'New#Pass2026x'); await page.fill('#reset-password-confirm', 'New#Pass2026x'); await submit(page).click();
  await page.waitForTimeout(1500);
  const changed = mock.users['reset@example.invalid'].password === 'New#Pass2026x';
  const leftForm = (await page.locator('#reset-password').count()) === 0;
  const hashCleared = !(await page.evaluate(() => location.hash)).includes('access_token');
  await ctx.close();
  assert(changed && leftForm, `changed=${changed} leftForm=${leftForm}`);
  return `password updated, recovery form closed, token removed from URL=${hashCleared}`;
});

await record('forgot-password-request', async () => {
  const { page, mock, ctx } = await open();
  await page.getByRole('button', { name: /olvidaste|forgot/i }).first().click();
  await page.fill('#forgot-email', 'reset@example.invalid'); await submit(page).click(); await page.waitForTimeout(800);
  const call = mock.calls.find((c) => c.path === '/auth/v1/recover'); await ctx.close();
  assert(call, 'no /recover call'); return 'recover requested';
});

for (const provider of ['google', 'apple']) await record(`oauth-${provider}-redirect`, async () => {
  const { page, mock, ctx } = await open();
  const nav = page.waitForRequest((r) => r.url().includes('/auth/v1/authorize'), { timeout: 8000 });
  await page.getByRole('button', { name: new RegExp(provider, 'i') }).first().click();
  const req = await nav; const u = new URL(req.url()); await ctx.close();
  assert(u.searchParams.get('provider') === provider, u.search);
  return `provider=${u.searchParams.get('provider')} redirect_to=${u.searchParams.get('redirect_to')}`;
});

await record('token-refresh-keeps-screen', async () => {
  const { page, mock, ctx } = await open({ autoconfirm: true, sessionTtl: 100 });
  await gotoSignup(page); await fillSignup(page, 'refresh@example.invalid'); await submit(page).click();
  await completeOnboarding(page, mock);
  await page.getByRole('button', { name: /registrar gasto/i }).first().click();
  await page.fill('#expense-description', 'Texto a medio escribir');
  const before = mock.refreshes;
  await page.waitForFunction(() => true); await page.waitForTimeout(40000); // auto-refresh fires when <90s remain
  const after = mock.refreshes;
  const value = await page.locator('#expense-description').inputValue().catch(() => '(field gone)');
  await ctx.close();
  assert(after > before, `no refresh happened (${before}->${after})`);
  assert(value === 'Texto a medio escribir', `field after refresh: ${value}`);
  return `refreshes ${before}->${after}, draft kept`;
});

// Error messages in the 8 languages
const LANGS = ['es', 'en', 'pt', 'fr', 'it', 'de', 'nl', 'ht'];
for (const lang of LANGS) await record(`i18n-errors-${lang}`, async () => {
  const mod = await import(`../../../src/i18n/locales/${lang}.ts`); const dict = mod.default ?? mod[lang] ?? Object.values(mod)[0];
  const expect = { cred: dict.errors.invalidCredentials, dup: dict.errors.userAlreadyExists, net: dict.errors.offline, unconf: dict.errors.emailNotConfirmed };
  const got = {};
  { const { page, mock, ctx } = await open({}, { lang }); mock.createUser('dup@example.invalid', 'Cuadralo#2026x', {}, true); mock.createUser('p@example.invalid', 'Cuadralo#2026x', {}, false);
    await page.fill('#auth-email', 'dup@example.invalid'); await page.fill('#auth-password', 'Wrong#Pass2026x'); await submit(page).click(); got.cred = await alertText(page);
    await page.fill('#auth-email', 'p@example.invalid'); await page.fill('#auth-password', 'Cuadralo#2026x'); await submit(page).click(); await page.waitForTimeout(400); got.unconf = await alertText(page);
    await page.getByRole('button', { name: dict.auth.signUpTab }).first().click(); await fillSignup(page, 'dup@example.invalid'); await submit(page).click(); await page.waitForTimeout(400); got.dup = await alertText(page);
    await ctx.close(); }
  { const { page, ctx } = await open({ fault: (p) => p === '/auth/v1/token' ? 'abort' : null }, { lang });
    await page.fill('#auth-email', 'x@example.invalid'); await page.fill('#auth-password', 'Cuadralo#2026x'); await submit(page).click(); got.net = await alertText(page); await ctx.close(); }
  const bad = Object.keys(expect).filter((k) => !got[k].includes(expect[k]));
  assert(bad.length === 0, bad.map((k) => `${k}: got "${got[k]}"`).join('; '));
  return Object.values(got).map((v) => v.split('\n')[0]).join(' · ');
});

console.log(`\nSUMMARY ${results.filter((r) => r.ok).length}/${results.length} passed`);
await b.close();
