export interface AiDisclosure {
  status: "CONFIRMED" | "DECLARED" | "SUSPECTED" | "NON_AI";
  text: string;
}
export interface Drama {
  id: string;
  title: string;
  description?: string;
  coverUrl: string;
  contentType: string;
  episodeCount: number;
  freeEpisodeCount?: number;
  serialStatus: string;
  aiDisclosure: AiDisclosure;
}
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}
export interface Episode {
  isFree: boolean;
  creditCost: number;
  id: string;
  episodeNo: number;
  title: string;
  durationMs: number;
  status: string;
}
export interface PlaySession {
  playSessionId: string;
  sessionToken: string | null;
  sessionOrder: string;
  historyEpoch: string | null;
  manifestUrl: string;
  expiresAt: string;
  deliveryVersion: string;
  resumePositionMs: number;
  aiDisclosure: AiDisclosure;
}
export interface User {
  id: string;
  nickname: string;
  historyEpoch: string;
  personalizedRecommendations?: boolean;
  optionalAnalytics?: boolean;
}
export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: User;
}
export interface NumberPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
export interface ResumeInfo {
  episodeId: string;
  episodeNo: number;
  positionMs: number;
  durationMs: number;
  completed: boolean;
  playEpisodeId: string;
  playEpisodeNo: number;
}
export interface DramaDetail {
  card: Drama;
  serialStatus: string;
  description: string;
  isFavorite: boolean;
  resume?: ResumeInfo | null;
  unlockedEpisodeNos?: number[];
}
export interface HistoryItem extends ResumeInfo {
  drama: Drama;
  updatedAt: string;
}
export { ApiError } from "./errors";

export { TokenClient } from "./token-client";
export type { TokenPair } from "./token-client";
export { safeLogText, safeLogValue, logBody, logUrl } from "./debug-logs";
export type { NetworkLog } from "./debug-logs";

export type TaskRules = {
  days: number;
  dailyPoints: number;
  completionPoints: number;
  consecutive: boolean;
  categoryGoal: number;
  episodeGoal: number;
  secondsGoal: number;
  minPercent: number;
  participationPoints: number;
  tiers: { through: number; points: number }[];
};
export type TaskSpec = {
  id: string;
  type: "CHECKIN" | "VIDEO";
  title: string;
  iconUrl: string | null;
  startsAt: string;
  endsAt: string;
  rules: TaskRules;
  active: boolean;
  offline: boolean;
  settled: boolean;
};
export type ViewerTask = TaskSpec & {
  joined: boolean;
  completed: boolean;
  awarded: boolean;
  reward: number;
  daysDone: number;
  signedToday: boolean;
  categories: number;
  episodes: number;
  watchMs: number;
  score: number;
  rank: number | null;
  dates?: string[];
  leaders?: { name: string; score: number; me: boolean }[];
};
