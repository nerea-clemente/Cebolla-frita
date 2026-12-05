// Configuración pública de Supabase.
// La "anon key" es pública por diseño: la seguridad la ponen las reglas RLS
// y las funciones del servidor (supabase/schema.sql). NUNCA pongas aquí la
// "service_role key" ni contraseñas.
window.CF_CONFIG = {
  supabaseUrl: "",       // p. ej. "https://vtnpnrgoyfekulearpzu.supabase.co/rest/v1/  "
  supabaseAnonKey: "sb_publishable_BvixUayApPA9YkImPvF7og_aGtnJIJK"    // Project Settings → API → anon public
};
