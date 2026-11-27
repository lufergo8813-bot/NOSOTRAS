// Genera las claves VAPID para los avisos push.  Uso:  node scripts/generar-claves-vapid.mjs
// - VAPID_PUBLIC_KEY  → js/config.js (vapidPublicKey) y secretos de Supabase
// - VAPID_PRIVATE_KEY → SOLO secretos de Supabase (nunca en el repositorio)
import { generateVapidKeys } from '../supabase/functions/_shared/webpush.js';

const { publicKey, privateKey } = await generateVapidKeys();
const cron = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log(`CRON_SECRET=${cron}`);
console.log('\nGuarda estos valores en un lugar seguro (gestor de contraseñas). No los subas a GitHub.');
