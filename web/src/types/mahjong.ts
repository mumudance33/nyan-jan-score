export type PlayerCount = 3 | 4;
export type Wind = 'E' | 'S' | 'W' | 'N';
export type MatchStatus = 'IN_PROGRESS' | 'FINISHED';
export type HalfGameStatus = 'IN_PROGRESS' | 'SETTLED';

export type SanmaRule = 'Kansai' | 'Kanto' | 'NoTsumoLoss';
export type KyotakuSettlement = 'TOP_TAKES_ALL' | 'FORFEIT' | 'DISTRIBUTE_EVENLY';
export type TieRule = 'ATAMAHANE' | 'SPLIT';
export type PointRounding = 'FIVE_CUT_SIX_UP' | 'TENTH_POINT';

export interface ChonboRule {
  type: 'MANGAN' | 'FIXED';
  fixedPayment: number;
}

export interface GameRules {
  playerCount: PlayerCount;
  initialPoints: number;
  returnPoints: number;
  uma: number[];
  hasOka: boolean;
  honbaPoints: number;
  notenPenaltyTotal: number;
  sanmaRule: SanmaRule;
  westExtension: boolean;
  westExtensionTarget: number;
  hasTobi: boolean;
  agariYame: boolean;
  tenpaiYame: boolean;
  kyotakuSettlement: KyotakuSettlement;
  tieRule: TieRule;
  pointRounding: PointRounding;
  chonbo: ChonboRule;
}

export interface Player {
  id: string;
  name: string;
}

export interface RoundPlayer extends Player {
  score: number;
}

export interface RoundState {
  playerCount: PlayerCount;
  players: RoundPlayer[];
  /** Player index who is currently East/dealer. */
  dealerIndex: number;
  /** 0 = East, 1 = South, 2 = West. */
  roundWind: 0 | 1 | 2;
  /** 1-based hand number within the prevailing wind. */
  roundNumber: number;
  honba: number;
  kyotaku: number;
  declaredRiichiPlayerIds?: string[];
  ended: boolean;
  endReason?: 'TOBI' | 'AGARI_YAME' | 'TENPAI_YAME' | 'WEST_TARGET' | 'WEST_END' | 'SOUTH_END';
}

export interface ManualCorrection {
  scores?: Record<string, number>;
  honba?: number;
  kyotaku?: number;
  dealerIndex?: number;
  roundWind?: RoundState['roundWind'];
  roundNumber?: number;
}

export interface Match {
  id: string;
  title: string;
  status: MatchStatus;
  createdAt: string;
  updatedAt: string;
  rules: GameRules;
  players: Player[];
  halfGames: HalfGame[];
}

export interface HalfGame {
  id: string;
  number: number;
  startedAt: string;
  status: HalfGameStatus;
  state: RoundState;
  settlement?: SettlementResult;
}

export interface WinHandValue {
  kind: 'HAN_FU' | 'LIMIT';
  han?: number;
  fu?: number;
  limit?: 'MANGAN' | 'HANEMAN' | 'BAIMAN' | 'SANBAIMAN' | 'YAKUMAN';
  yakumanMultiplier?: number;
}

export type RoundAction =
  | {
      type: 'WIN';
      method: 'RON' | 'TSUMO';
      winners: { playerId: string; value: WinHandValue }[];
      loserId?: string;
      riichiPlayerIds?: string[];
    }
  | { type: 'DRAW'; tenpaiPlayerIds: string[]; riichiPlayerIds?: string[]; dealerMoves?: boolean /* 親ノーテン時の親流れ */ }
  | {
      type: 'ABORTIVE_DRAW';
      reason: 'KYUUSHU_KYUUHAI' | 'FOUR_WINDS' | 'FOUR_RIICHI' | 'FOUR_KANS' | 'TRIPLE_RON';
      triggeringWinnerIds?: string[];
      triggeringLoserId?: string;
    }
  | { type: 'CHONBO'; playerId: string };

export interface RoundEvent {
  id: string;
  matchId: string;
  halfGameId: string;
  occurredAt: string;
  type: RoundAction['type'] | 'MANUAL_CORRECTION' | 'UNDO' | 'SETTLEMENT';
  action?: RoundAction;
  before: RoundState;
  after: RoundState;
  scoreDeltas: Record<string, number>;
  honbaDelta: number;
  kyotakuDelta: number;
  description: string;
  undoOf?: string;
}

export interface SettlementPlayerResult {
  playerId: string;
  name: string;
  finalScore: number;
  rank: number;
  scoreDiffPoints: number;
  roundingAdjustment: number;
  okaPoints: number;
  umaPoints: number;
  totalPoints: number;
}

export interface SettlementResult {
  results: SettlementPlayerResult[];
  remainingKyotaku: number;
  totalPointsBeforeZeroAdjustment: number;
  zeroSumAdjustment: number;
}
