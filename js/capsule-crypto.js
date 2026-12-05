// Cifrado de la cápsula del tiempo en el propio móvil (Web Crypto).
// - Código de recuperación aleatorio (80 bits) que solo conoce la participante.
// - Clave AES-GCM 256 derivada con PBKDF2-SHA256 (250.000 iteraciones).
// - Al servidor solo llega el texto cifrado y un hash de búsqueda derivado del
//   código (no sirve para descifrar).

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin O/0/I/1
const ITER = 250000;

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function newRecoveryCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const chars = [...bytes].map((b) => ALPHABET[b % 32]).join("");
  return "CF-" + chars.match(/.{4}/g).join("-");
}

export function normalizeCode(code) {
  const raw = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^CF/, "");
  return raw.length === 16 ? "CF-" + raw.match(/.{4}/g).join("-") : null;
}

export async function lookupHash(code) {
  const data = new TextEncoder().encode("cebolla-frita-lookup:" + code);
  const h = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function deriveKey(code, salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function sealCapsule(code, payload) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(code, salt);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
  return { ciphertext: b64(ct), iv: b64(iv), salt: b64(salt), lookup: await lookupHash(code) };
}

export async function openCapsule(code, { ciphertext, iv, salt }) {
  const key = await deriveKey(code, unb64(salt));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ciphertext));
  return JSON.parse(new TextDecoder().decode(pt));
}
