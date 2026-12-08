// Stateful Supabase (Auth + PostgREST) mock for Playwright. Mirrors real response shapes.
import fs from 'fs';
const PLANS = JSON.parse(fs.readFileSync(new URL('./plans.json', import.meta.url)));
const REF = 'xtumewhjfajrwgadzysi';
export const BASE = `https://${REF}.supabase.co`;
const uuid = () => crypto.randomUUID();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function createMock(opts = {}) {
  const st = {
    opts, users: {}, currentUserId: null, profiles: {}, businesses: {}, members: [], invitations: [],
    expenses: [], calls: [], refreshes: 0, sessionTtl: opts.sessionTtl ?? 3600,
  };
  const now = () => Math.floor(Date.now() / 1000);
  const userObj = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email,
    email_confirmed_at: u.confirmed ? new Date().toISOString() : null, confirmed_at: u.confirmed ? new Date().toISOString() : null,
    user_metadata: u.meta, app_metadata: { provider: 'email', providers: ['email'] },
    identities: [{ id: u.id, user_id: u.id, provider: 'email', identity_data: { email: u.email, sub: u.id } }],
    created_at: u.created, updated_at: u.created });
  const session = (u) => { const exp = now() + st.sessionTtl; return {
    access_token: ['e30', b64({ sub: u.id, email: u.email, role: 'authenticated', exp }), 'sig'].join('.'),
    refresh_token: 'r-' + uuid(), expires_in: st.sessionTtl, expires_at: exp, token_type: 'bearer', user: userObj(u) }; };
  const createUser = (email, password, meta, confirmed) => {
    const id = uuid(); const lang = ['es','en','pt','fr','it','de','nl','ht'].includes(meta?.language) ? meta.language : 'es';
    st.users[email] = { id, email, password, meta: meta || {}, confirmed, created: new Date().toISOString() };
    // handle_new_user trigger
    st.profiles[id] = { id, display_name: meta?.display_name || '', avatar_url: null, language: lang, notification_preference: true,
      display_preferences: {}, onboarding_step: 1, onboarding_completed: false, onboarding_data: {}, first_steps_dismissed: false, first_steps_explored_ai: false };
    return st.users[email];
  };
  st.createUser = createUser;
  st.signInAs = (email) => { const u = st.users[email]; st.currentUserId = u.id; return session(u); };
  const userById = (id) => Object.values(st.users).find((u) => u.id === id);
  const entitlements = (bid, role) => ({ businessId: bid, role, canManageSubscription: role === 'owner',
    subscription: { businessId: bid, planCode: 'pro', planName: 'Pro', status: 'trialing', isLegacyMigration: false, isWriteAllowed: true,
      isReadOnly: false, canManageSubscription: role === 'owner', trialUsed: true, trialEndsAt: new Date(Date.now() + 6 * 864e5).toISOString(), trialDaysRemaining: 6 },
    usage: { businessId: bid, products: { used: 0, limit: 1000, unlimited: false, remaining: 1000, overLimit: false },
      teamMembers: { used: 1, limit: 2, unlimited: false, remaining: 1, overLimit: false }, aiQueries: { used: 0, limit: 500, unlimited: false, remaining: 500, overLimit: false } },
    features: PLANS[1].features, isWriteAllowed: true, isReadOnly: false, isLegacyMigration: false, requiresPlanSelection: false });

  st.handler = async (route) => {
    const req = route.request(); const url = new URL(req.url()); const path = url.pathname; const method = req.method();
    let body = null; try { body = req.postDataJSON(); } catch { body = null; }
    st.calls.push({ method, path, search: url.search });
    const json = (status, data, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(data) });
    const fault = opts.fault?.(path, method, st);
    if (fault === 'abort') return route.abort('internetdisconnected');
    if (typeof fault === 'number') await new Promise((r) => setTimeout(r, fault));
    if (fault && typeof fault === 'object') return json(fault.status, fault.body);
    const objectWanted = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
    const me = st.currentUserId;

    // ---------------- Auth ----------------
    if (path === '/auth/v1/signup') {
      const email = body.email; const existing = st.users[email];
      if (existing) { // Supabase with confirmations ON: obfuscated user, no identities, no email sent
        return json(200, { id: uuid(), aud: 'authenticated', role: '', email, user_metadata: {}, app_metadata: {}, identities: [], created_at: new Date().toISOString() });
      }
      const autoconfirm = opts.autoconfirm ?? false;
      const u = createUser(email, body.password, body.data, autoconfirm);
      if (!autoconfirm) return json(200, userObj(u));
      st.currentUserId = u.id; return json(200, session(u));
    }
    if (path === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type');
      if (grant === 'refresh_token') { st.refreshes++; const u = userById(me); return u ? json(200, session(u)) : json(400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }); }
      const u = st.users[body.email];
      if (!u || u.password !== body.password) return json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      if (!u.confirmed) return json(400, { code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
      st.currentUserId = u.id; return json(200, session(u));
    }
    if (path === '/auth/v1/user' && method === 'GET') { const u = userById(me); return u ? json(200, userObj(u)) : json(401, { msg: 'invalid JWT' }); }
    if (path === '/auth/v1/user' && method === 'PUT') { const u = userById(me); if (body.password) u.password = body.password; return json(200, userObj(u)); }
    if (path === '/auth/v1/recover' || path === '/auth/v1/resend' || path === '/auth/v1/otp') return json(200, {});
    if (path === '/auth/v1/logout') { st.currentUserId = null; return route.fulfill({ status: 204, body: '' }); }
    if (path.startsWith('/auth/v1/authorize')) return route.fulfill({ status: 200, contentType: 'text/html', body: '<html>oauth</html>' });

    // ---------------- REST ----------------
    const table = path.replace('/rest/v1/', '');
    const prof = st.profiles[me];
    if (table === 'profiles') {
      if (method === 'PATCH') Object.assign(prof, body);
      return objectWanted ? json(200, prof) : json(200, prof ? [prof] : []);
    }
    if (table === 'business_members') return json(200, st.members.filter((m) => m.user_id === me));
    if (table === 'businesses') {
      const id = (url.searchParams.get('id') || '').replace('eq.', ''); const b = st.businesses[id];
      if (method === 'PATCH' && b) Object.assign(b, body);
      return objectWanted ? json(b ? 200 : 406, b || { code: 'PGRST116' }) : json(200, b ? [b] : []);
    }
    if (table === 'expenses' && method === 'POST') {
      const row = { ...body, id: body.id || uuid(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      st.expenses.push(row); return json(201, objectWanted ? row : [row]);
    }
    if (table === 'expenses') return json(200, st.expenses);
    if (table === 'rpc/upsert_onboarding_business') {
      st.upserts = (st.upserts || 0) + 1;
      let bid = body.p_business_id || prof.onboarding_data?.businessId || Object.values(st.businesses).find((b) => b.onboarding_user_id === me)?.id;
      if (!bid) {
        bid = uuid();
        st.businesses[bid] = { id: bid, created_by: me, onboarding_user_id: me, created_at: new Date().toISOString(), language: prof.language, tax_enabled: false };
        st.members.push({ id: uuid(), business_id: bid, user_id: me, role: 'owner', created_at: new Date().toISOString() });
      }
      Object.assign(st.businesses[bid], { name: body.p_name, business_type: body.p_business_type, country: body.p_country, currency: (body.p_currency || 'DOP').toUpperCase(), timezone: body.p_timezone, focus_areas: body.p_focus_areas });
      prof.onboarding_step = Math.max(prof.onboarding_step, 3);
      prof.onboarding_data = { ...prof.onboarding_data, businessId: bid, businessName: body.p_name, currency: st.businesses[bid].currency, timezone: body.p_timezone, country: body.p_country };
      return json(200, { business: st.businesses[bid], membership: st.members.find((m) => m.business_id === bid && m.user_id === me) });
    }
    if (table === 'rpc/accept_pending_invitations') {
      let n = 0; const u = userById(me);
      for (const inv of st.invitations.filter((i) => i.email === u.email && i.status === 'pending')) {
        st.members.push({ id: uuid(), business_id: inv.business_id, user_id: me, role: inv.role, created_at: new Date().toISOString() }); inv.status = 'accepted'; n++;
      }
      return json(200, { acceptedCount: n, failedCount: 0, failures: [] });
    }
    if (table === 'rpc/get_subscription_plans') return json(200, PLANS);
    if (table === 'rpc/get_business_entitlements' || table === 'rpc/start_business_trial') {
      const bid = body.p_business_id; const m = st.members.find((x) => x.business_id === bid && x.user_id === me);
      if (table === 'rpc/start_business_trial') st.trialStarts = (st.trialStarts || 0) + 1;
      return json(200, m ? entitlements(bid, m.role) : null);
    }
    if (table === 'rpc/get_unread_notifications_count' || table === 'rpc/accept_pending_invitations') return json(200, 0);
    if (table === 'rpc/get_notification_preferences') return json(200, { businessId: body?.p_business_id, role: 'owner' });
    if (table.startsWith('rpc/')) return json(200, []);
    return json(200, objectWanted ? {} : []);
  };
  return st;
}
