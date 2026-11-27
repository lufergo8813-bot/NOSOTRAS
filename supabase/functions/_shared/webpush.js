// Web Push sin dependencias (solo WebCrypto): funciona en Supabase Edge (Deno) y en Node 18+.
// - Cifrado del mensaje: RFC 8291 (aes128gcm) — verificado con el vector de prueba del RFC.
// - Identificación del servidor: VAPID, RFC 8292 (JWT firmado con ES256).

const te = new TextEncoder();

export const b64u = {
  enc(bytes) {
    let s = '';
    for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  },
};

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

/** HKDF-SHA256 (extract + un bloque de expand; suficiente para longitudes ≤ 32). */
async function hkdf(salt, ikm, info, length) {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}

/** Importa una clave privada P-256 a partir de la pública sin comprimir (65 bytes) y d (32 bytes). */
export function importPrivateKey(publicRaw, dRaw, algorithm) {
  const jwk = {
    kty: 'EC', crv: 'P-256', ext: true,
    x: b64u.enc(publicRaw.slice(1, 33)), y: b64u.enc(publicRaw.slice(33, 65)), d: b64u.enc(dRaw),
  };
  const usages = algorithm === 'ECDSA' ? ['sign'] : ['deriveBits'];
  return crypto.subtle.importKey('jwk', jwk, { name: algorithm, namedCurve: 'P-256' }, false, usages);
}

/**
 * Cifra el contenido para un navegador (RFC 8291). `serverKeys` y `salt` solo se pasan en pruebas;
 * en uso normal se generan nuevos en cada envío.
 */
export async function encryptPayload({ payload, uaPublic, authSecret, serverKeys, salt }) {
  salt = salt || crypto.getRandomValues(new Uint8Array(16));
  let asPublic;
  let asPrivate;
  if (serverKeys) {
    asPublic = serverKeys.publicRaw;
    asPrivate = await importPrivateKey(serverKeys.publicRaw, serverKeys.privateRaw, 'ECDH');
  } else {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    asPrivate = kp.privateKey;
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivate, 256));

  const ikm = await hkdf(authSecret, shared, concat(te.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);

  const key = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const plaintext = concat(payload, new Uint8Array([2])); // 0x02 = último (y único) registro
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plaintext));

  const rs = new Uint8Array([0, 0, 16, 0]); // tamaño de registro 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, ciphertext);
}

/** Encabezado Authorization de VAPID para un endpoint concreto. */
export async function vapidAuthorization(endpoint, { publicKey, privateKey, subject }, ttlSeconds = 12 * 3600) {
  const header = b64u.enc(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u.enc(te.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    sub: subject || 'mailto:avisos@example.com',
  })));
  const key = await importPrivateKey(b64u.dec(publicKey), b64u.dec(privateKey), 'ECDSA');
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64u.enc(sig)}, k=${publicKey}`;
}

/**
 * Envía una notificación. `subscription` = { endpoint, p256dh, auth } (como se guarda en la tabla).
 * Devuelve { ok, status, gone } — gone=true significa que la suscripción ya no existe y debe borrarse.
 */
export async function sendWebPush(subscription, message, vapid, { ttl = 86400, urgency = 'high', topic } = {}) {
  const body = await encryptPayload({
    payload: te.encode(JSON.stringify(message)),
    uaPublic: b64u.dec(subscription.p256dh),
    authSecret: b64u.dec(subscription.auth),
  });
  const headers = {
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(ttl),
    Urgency: urgency,
    Authorization: await vapidAuthorization(subscription.endpoint, vapid),
  };
  if (topic) headers.Topic = String(topic).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
  const res = await fetch(subscription.endpoint, { method: 'POST', headers, body });
  return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 };
}

/** Genera un par de claves VAPID (formato estándar base64url: pública 65 bytes, privada 32 bytes). */
export async function generateVapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return { publicKey: b64u.enc(publicRaw), privateKey: jwk.d };
}
