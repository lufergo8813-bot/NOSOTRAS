// Verifica el cifrado Web Push contra el vector oficial del RFC 8291 (Apéndice A) y la firma VAPID.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b64u, encryptPayload, vapidAuthorization, generateVapidKeys } from '../supabase/functions/_shared/webpush.js';

test('cifrado aes128gcm idéntico al vector del RFC 8291', async () => {
  const body = await encryptPayload({
    payload: b64u.dec('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24'),
    uaPublic: b64u.dec('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'),
    authSecret: b64u.dec('BTBZMqHH6r4Tts7J_aSIgg'),
    salt: b64u.dec('DGv6ra1nlYgDCS1FRnbzlw'),
    serverKeys: {
      publicRaw: b64u.dec('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'),
      privateRaw: b64u.dec('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
    },
  });
  const header = b64u.dec('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const ciphertext = b64u.dec('8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ');
  assert.equal(body.length, 86 + ciphertext.length);
  assert.deepEqual(body.slice(0, 86), header.slice(0, 86));
  assert.deepEqual(body.slice(86), ciphertext);
  // Cuerpo completo publicado en la sección 5 del RFC
  assert.equal(b64u.enc(body),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('JWT VAPID firmado y verificable', async () => {
  const keys = await generateVapidKeys();
  assert.equal(b64u.dec(keys.publicKey).length, 65);
  assert.equal(b64u.dec(keys.privateKey).length, 32);
  const auth = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', { ...keys, subject: 'mailto:test@example.com' });
  const [, jwt, k] = auth.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, keys.publicKey);
  const [h, c, s] = jwt.split('.');
  const claims = JSON.parse(new TextDecoder().decode(b64u.dec(c)));
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.ok(claims.exp > Date.now() / 1000);
  const pub = await crypto.subtle.importKey('raw', b64u.dec(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64u.dec(s), new TextEncoder().encode(`${h}.${c}`));
  assert.ok(ok);
});
