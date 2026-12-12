import type { Env } from "./env";

export async function getCoinBalance(env: Env, userId: string): Promise<number> {
  if (!env.COIN_API_URL || !env.COIN_API_KEY) return 0;
  const url = `${env.COIN_API_URL.replace(/\/$/, "")}/get?key=${encodeURIComponent(userId)}`;
  try {
    const res = await fetch(url, {
      headers: { "X-API-Key": env.COIN_API_KEY },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return 0;
    const text = await res.text();
    try {
      const data = JSON.parse(text);
      if (typeof data === "number") return Math.floor(data);
      if (data && typeof data === "object") {
        const val = data.balance ?? data.coin ?? data.data ?? 0;
        return Math.floor(Number(val) || 0);
      }
      return Math.floor(Number(data) || 0);
    } catch {
      return Math.floor(Number(text) || 0);
    }
  } catch (err) {
    console.error("[CoinAPI] getCoinBalance error:", err);
    return 0;
  }
}

export async function transferCoin(
  env: Env,
  fromUid: string,
  toUid: string,
  amount: number
): Promise<boolean> {
  const intAmount = Math.floor(amount);
  if (intAmount <= 0) return true;
  if (!fromUid || !toUid || !env.COIN_API_URL || !env.COIN_API_KEY) {
    return false;
  }

  const url = `${env.COIN_API_URL.replace(/\/$/, "")}/transfer`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": env.COIN_API_KEY,
      },
      body: JSON.stringify({
        from: String(fromUid),
        to: String(toUid),
        amount: intAmount,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      console.error(`[CoinAPI] transfer HTTP ${res.status}:`, await res.text());
      return false;
    }

    const text = await res.text();
    try {
      const json = JSON.parse(text);
      if (
        json &&
        typeof json === "object" &&
        json.code !== 200 &&
        json.code !== "200" &&
        !json.success &&
        !json.ok
      ) {
        console.error("[CoinAPI] transfer rejected:", text);
        return false;
      }
    } catch {
      // Non-JSON 200 OK
    }
    return true;
  } catch (err) {
    console.error("[CoinAPI] transferCoin error:", err);
    return false;
  }
}
