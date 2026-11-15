import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    );

    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Invalid session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const chKey = Deno.env.get('COMPANIES_HOUSE_API_KEY');
    const ghPat = Deno.env.get('GITHUB_PAT') || Deno.env.get('GITHUB_TOKEN');
    const adzunaId = Deno.env.get('ADZUNA_APP_ID');
    const adzunaKey = Deno.env.get('ADZUNA_APP_KEY');
    const serperKey = Deno.env.get('SERPER_API_KEY');

    // Optional live GitHub rate-limit check
    let githubRemaining: number | undefined = undefined;
    if (ghPat) {
      const ghRes = await fetch('https://api.github.com/rate_limit', {
        headers: {
          Authorization: `Bearer ${ghPat}`,
          'User-Agent': 'Expertism-UK-Connector',
        },
      });
      if (ghRes.ok) {
        const ghJson = await ghRes.json();
        githubRemaining = ghJson?.resources?.graphql?.remaining;
      }
    }

    const health = {
      companiesHouse: {
        configured: Boolean(chKey),
        status: chKey ? 'CONNECTED' : 'MISSING_KEY',
      },
      github: {
        configured: Boolean(ghPat),
        status: ghPat ? 'ACTIVE' : 'MISSING_KEY',
        rateLimitRemaining: githubRemaining,
      },
      adzuna: {
        configured: Boolean(adzunaId && adzunaKey),
        status: adzunaId && adzunaKey ? 'ACTIVE' : 'OPTIONAL_UNSET',
      },
      serper: {
        configured: Boolean(serperKey),
        status: serperKey ? 'ACTIVE' : 'OPTIONAL_UNSET',
      },
    };

    return new Response(JSON.stringify({ health }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
