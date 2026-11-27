// Elige el modo de datos: Supabase si está configurado en js/config.js; si no, modo demo local.
import { LocalAdapter } from './local.js';

export async function createStore() {
  const cfg = window.APP_CONFIG || {};
  let store;
  if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
    const { SupabaseAdapter } = await import('./supabase.js');
    store = new SupabaseAdapter(cfg);
  } else {
    store = new LocalAdapter();
  }
  store.init().catch((e) => { console.error(e); store.set({ ready: true, error: e.message }); });
  return store;
}
