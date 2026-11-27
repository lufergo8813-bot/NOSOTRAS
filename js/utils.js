// Las utilidades viven en supabase/functions/_shared/ porque también las usan
// las funciones del servidor (avisos push y calendario). Aquí solo se re-exportan.
export * from '../supabase/functions/_shared/utils.js';
