// Configuración de sincronización.
// - Vacío  → MODO DEMO: datos solo en este navegador (para probar).
// - Lleno  → MODO SINCRONIZADO con Supabase: ambas ven lo mismo en todos los dispositivos.
//
// Dónde encontrar los valores: Supabase → tu proyecto → Project Settings → API
//   supabaseUrl      = "Project URL"
//   supabaseAnonKey  = clave "anon / public" (o "publishable")
// La clave anon es pública por diseño: la seguridad la dan las políticas RLS de supabase/schema.sql.
// NUNCA pongas aquí la clave "service_role" / "secret".
window.APP_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  // Avisos push con la app cerrada (opcional): clave PÚBLICA generada con
  // `node scripts/generar-claves-vapid.mjs`. La clave privada va SOLO en los secretos de Supabase.
  vapidPublicKey: '',
};
