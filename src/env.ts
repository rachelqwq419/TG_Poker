export interface Env {
  POKER_ROOM: DurableObjectNamespace;
  ASSETS: Fetcher;
  COIN_API_URL: string;
  COIN_API_KEY: string;
  BOT_WALLET_ID: string;
  TELEGRAM_TOKEN?: string;
  POKER_SIGNING_SECRET?: string;
}
