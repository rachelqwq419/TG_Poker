const TOKEN_TTL_SEC = 12 * 60 * 60; // 12 hours

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signPokerParams(
  secret: string,
  room: string,
  uid: string,
  ts: number
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const msg = `${room}:${uid}:${ts}`;
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(msg)
  );
  return toHex(sig);
}

export async function verifyPokerRequest(
  url: URL,
  secret?: string
): Promise<{
  ok: boolean;
  room: string;
  uid: string;
  uname: string;
  error?: string;
}> {
  const room = url.searchParams.get("room") || "";
  const uid = url.searchParams.get("uid") || "";
  const uname = url.searchParams.get("uname") || `Player_${uid.slice(-4)}`;
  const tsStr = url.searchParams.get("ts") || "";
  const sig = url.searchParams.get("sig") || "";

  if (!room || !uid) {
    return { ok: false, room, uid, uname, error: "缺少 room 或 uid 參數" };
  }

  // If no signing secret is configured (local dev), allow unsigned access
  if (!secret) {
    return { ok: true, room, uid, uname };
  }

  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || !sig) {
    return { ok: false, room, uid, uname, error: "缺少安全簽章，請從群組重新點擊 Play 進入" };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > TOKEN_TTL_SEC) {
    return { ok: false, room, uid, uname, error: "遊戲連結已過期，請在群組重新點擊 Play" };
  }

  const expected = await signPokerParams(secret, room, uid, ts);
  if (!timingSafeEqual(expected, sig)) {
    return { ok: false, room, uid, uname, error: "簽章驗證失敗" };
  }

  return { ok: true, room, uid, uname };
}
