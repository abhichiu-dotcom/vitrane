/**
 * Turns a password into the key that is sent instead of it. 600,000 rounds of PBKDF2 make every guess slow, and they
 * run here, on the player's own computer. The name goes in as well, so the same password gives everyone a different key.
 */
export async function keyFor(name: string, password: string) {
  if (!globalThis.crypto?.subtle) throw new Error("insecure"); const text = new TextEncoder(), raw = await crypto.subtle.importKey("raw", text.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: text.encode("vitrane:" + name.toLowerCase()), iterations: 600_000 }, raw, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export const LONG = 8;
/** What is wrong with a new password, or an empty string. */
export const weak = (name: string, p: string) => (p.length < LONG ? `Use at least ${LONG} characters.` : p.length > 200 ? "That's too long." : p.toLowerCase().includes(name.toLowerCase()) && name ? "Don't put your username in it." : /^(.)\1+$/.test(p) || /^(12345678|123456789|password|password1|qwertyui|qwerty123|11111111|iloveyou|vitrane\d*)$/i.test(p) ? "That one is too easy to guess." : "");
