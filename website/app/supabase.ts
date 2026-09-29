import { createClient } from "@supabase/supabase-js";

const supabaseUrl = "https://aanlrvuwtmunkbmejoeg.supabase.co";
const supabasePublishableKey = "sb_publishable_peC3YWZqVIEWev77cuN4xw_EcfjLn23";

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    autoRefreshToken: true,
    detectSessionInUrl: false,
    persistSession: true,
  },
});
