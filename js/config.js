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
  supabaseUrl: 'https://guyclmdwodxolpfungjj.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd1eWNsbWR3b2R4b2xwZnVuZ2pqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4MzUwNTIsImV4cCI6MjExMTQxMTA1Mn0.V1s-2s7WMr_Of5F1M_xyHmrR1e9P9McBnqMgW8EVSeg',
  // Avisos push con la app cerrada (opcional): clave PÚBLICA generada con
  // `node scripts/generar-claves-vapid.mjs`. La clave privada va SOLO en los secretos de Supabase.
  vapidPublicKey: 'BFlp6wFY2oH1d7o2bbAp0arCoRnBhyAi4odmIG-6kWI0PXA9FTMJhfeVaV8aVEBkMCISzv9uGVYCuBiIZGDrTIo',
};
