import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.112.0';
import { createSignupEmailHandler } from './handler.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
Deno.serve(createSignupEmailHandler({
  rpc: (name, args) => admin.rpc(name, args),
  apiKey: () => Deno.env.get('RESEND_API_KEY'),
  fetch,
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
}));
