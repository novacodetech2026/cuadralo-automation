import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) {
    return json({ error: 'SERVER_CONFIG_ERROR' }, 500);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json({ error: 'UNAUTHORIZED' }, 401);
  }

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser();

  if (userError || !user) {
    return json({ error: 'UNAUTHORIZED' }, 401);
  }

  const adminClient = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Check eligibility via user context first, then execute atomic preparation as service_role
  const { data: eligibility, error: eligibilityError } = await userClient.rpc(
    'get_account_deletion_eligibility'
  );
  if (eligibilityError) {
    return json({ error: 'DELETION_CHECK_FAILED' }, 500);
  }
  if (eligibility && eligibility.canDelete === false) {
    return json(
      {
        error: 'OWNER_HAS_OTHER_MEMBERS',
        blockingBusinesses: eligibility.blockingBusinesses ?? [],
      },
      409
    );
  }

  // Re-verify inside transactional private function before deleting Auth account
  const { data: prepData, error: prepError } = await adminClient
    .schema('private')
    .rpc('prepare_account_deletion', { p_user_id: user.id });

  if (prepError) {
    const msg = prepError.message ?? '';
    if (msg.includes('OWNER_HAS_OTHER_MEMBERS')) {
      return json({ error: 'OWNER_HAS_OTHER_MEMBERS' }, 409);
    }
    return json({ error: 'ACCOUNT_CLEANUP_FAILED' }, 500);
  }

  const { error: deleteUserError } = await adminClient.auth.admin.deleteUser(user.id);
  if (deleteUserError) {
    return json({ error: 'AUTH_DELETE_FAILED' }, 500);
  }

  return json({
    ok: true,
    deletedBusinessIds: prepData?.deletedBusinessIds ?? [],
  });
});
