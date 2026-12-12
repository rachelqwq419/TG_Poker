import type { Env } from "./env";
import { verifyPokerRequest } from "./auth";
import { getCoinBalance } from "./coinClient";
export { PokerRoom } from "./roomDO";

let cachedBotId: string | null = null;

async function getVeraBotId(env: Env): Promise<string | null> {
  if (cachedBotId) return cachedBotId;
  if (!env.TELEGRAM_TOKEN) return null;
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/getMe`,
      { signal: AbortSignal.timeout(5000) }
    );
    const data = (await res.json()) as any;
    if (data?.ok && data?.result?.id) {
      cachedBotId = String(data.result.id);
      return cachedBotId;
    }
  } catch {
    // Ignore
  }
  return null;
}

async function proxyTelegramAvatar(
  env: Env,
  userId: string,
  uname: string
): Promise<Response> {
  const fallback = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
    uname
  )}&backgroundColor=1e3a5f&textColor=ffffff`;

  if (!/^\d+$/.test(userId)) {
    return Response.redirect(fallback, 302);
  }

  // Primary: fetch via production @Vera_Project_bot proxy so all group members' avatars resolve
  try {
    const veraRes = await fetch(
      `https://vera-bot.rachelqwq419.workers.dev/api/tg-avatar/${encodeURIComponent(
        userId
      )}?uname=${encodeURIComponent(uname)}`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (veraRes.ok && veraRes.headers.get("content-type")?.startsWith("image/")) {
      return new Response(veraRes.body, {
        headers: {
          "Content-Type": veraRes.headers.get("content-type") || "image/jpeg",
          "Cache-Control": "public, max-age=3600",
        },
      });
    }
  } catch {
    // Fall through to local token fallback
  }

  if (!env.TELEGRAM_TOKEN) {
    return Response.redirect(fallback, 302);
  }

  try {
    const res1 = await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/getUserProfilePhotos`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: Number(userId), limit: 1 }),
        signal: AbortSignal.timeout(5000),
      }
    );
    const data1 = (await res1.json()) as any;
    const fileId = data1?.result?.photos?.[0]?.[0]?.file_id;
    if (!data1?.ok || !fileId) {
      return Response.redirect(fallback, 302);
    }

    const res2 = await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/getFile`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file_id: fileId }),
        signal: AbortSignal.timeout(5000),
      }
    );
    const data2 = (await res2.json()) as any;
    const filePath = data2?.result?.file_path;
    if (!data2?.ok || !filePath) {
      return Response.redirect(fallback, 302);
    }

    const imgRes = await fetch(
      `https://api.telegram.org/file/bot${env.TELEGRAM_TOKEN}/${filePath}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!imgRes.ok) {
      return Response.redirect(fallback, 302);
    }

    return new Response(imgRes.body, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return Response.redirect(fallback, 302);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({ status: "ok", service: "tg-poker" });
    }

    if (url.pathname.startsWith("/ws/")) {
      const auth = await verifyPokerRequest(url, env.POKER_SIGNING_SECRET);
      if (!auth.ok) {
        return new Response(auth.error || "Unauthorized", { status: 401 });
      }
      const roomId = decodeURIComponent(url.pathname.slice(4)) || auth.room;
      const stub = env.POKER_ROOM.get(env.POKER_ROOM.idFromName(roomId));
      return stub.fetch(request);
    }

    if (url.pathname === "/api/balance") {
      const auth = await verifyPokerRequest(url, env.POKER_SIGNING_SECRET);
      if (!auth.ok) {
        return Response.json({ error: auth.error }, { status: 401 });
      }
      const balance = await getCoinBalance(env, auth.uid);
      return Response.json({ balance });
    }

    if (url.pathname === "/api/vera-avatar") {
      const botId = await getVeraBotId(env);
      return proxyTelegramAvatar(env, botId || "vera", "Vera");
    }

    if (url.pathname.startsWith("/api/avatar/")) {
      const userId = decodeURIComponent(url.pathname.slice("/api/avatar/".length));
      const uname = url.searchParams.get("uname") || "Player";
      return proxyTelegramAvatar(env, userId, uname);
    }

    return env.ASSETS.fetch(request);
  },
};
