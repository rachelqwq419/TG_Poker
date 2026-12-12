export type Suit = "s" | "h" | "d" | "c";
export type RankChar =
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "T"
  | "J"
  | "Q"
  | "K"
  | "A";

export type Card = `${RankChar}${Suit}`;

export type GameMode = "cash" | "practice";

export type Street =
  | "waiting"
  | "preflop"
  | "flop"
  | "turn"
  | "river"
  | "showdown";

export type PlayerActionType = "fold" | "check" | "call" | "raise" | "allin";

export interface TableConfig {
  mode: GameMode;
  smallBlind: number;
  bigBlind: number;
  minBuyIn: number;
  maxBuyIn: number;
  maxSeats: number; // 6
  turnTimeoutSec: number; // 25
}

export interface PlayerSeat {
  seatIndex: number; // 0 .. maxSeats - 1
  userId: string;
  name: string;
  photoUrl: string;
  isBot: boolean;
  stack: number; // Current unbet chips on table
  betThisStreet: number; // Chips put in during current street
  totalContributed: number; // Total chips put in this hand (for side pots)
  holeCards: Card[]; // Server holds actual cards; masked in client view
  folded: boolean;
  allIn: boolean;
  actedThisStreet: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  sittingOut: boolean; // Waiting for next hand or leaving after hand
  pendingLeave: boolean;
  ready: boolean;
  lastInteractionAt?: number;
  consecutiveTimeouts?: number;
  afkWarned?: boolean;
  lastActionText?: string;
}

export interface SidePot {
  amount: number;
  eligibleUserIds: string[];
}

export interface HandWinnerInfo {
  userId: string;
  name: string;
  amount: number;
  handName: string;
  bestFive: Card[];
  potIndex: number;
}

export interface TableState {
  roomId: string;
  handNumber: number;
  config: TableConfig;
  street: Street;
  seats: (PlayerSeat | null)[];
  deck: Card[];
  communityCards: Card[];
  dealerSeat: number;
  sbSeat: number;
  bbSeat: number;
  actionSeat: number | null;
  turnDeadline: number | null;
  currentBet: number; // Highest bet on current street
  minRaiseIncrement: number; // Minimum increment for next raise
  pot: number; // Total chips in all pots + current street bets
  winners: HandWinnerInfo[];
  logs: string[];
  veraQuote: string | null;
  lastEventText?: string | null;
  countdownType?: "start" | "next" | null;
  countdownDeadline?: number | null;
}

export interface PublicPlayerView {
  seatIndex: number;
  userId: string;
  name: string;
  photoUrl: string;
  isBot: boolean;
  stack: number;
  betThisStreet: number;
  totalContributed: number;
  holeCards: (Card | "hidden")[];
  folded: boolean;
  allIn: boolean;
  connected: boolean;
  sittingOut: boolean;
  ready: boolean;
  lastActionText?: string;
}

export interface PublicTableView {
  roomId: string;
  handNumber: number;
  config: TableConfig;
  street: Street;
  seats: (PublicPlayerView | null)[];
  communityCards: Card[];
  dealerSeat: number;
  sbSeat: number;
  bbSeat: number;
  actionSeat: number | null;
  turnDeadline: number | null;
  currentBet: number;
  minRaiseTo: number;
  pot: number;
  winners: HandWinnerInfo[];
  logs: string[];
  veraQuote: string | null;
  lastEventText: string | null;
  countdownType: "start" | "next" | null;
  countdownDeadline: number | null;
  myHandName: string | null;
  mySeatIndex: number | null;
}
