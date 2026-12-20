import type { TrangThaiPhienBieuQuyet } from "./enums";

export interface VotingSession {
  id: number;
  meeting_id: number;
  tieu_de: string;
  cac_lua_chon: string[];
  trang_thai: TrangThaiPhienBieuQuyet;
  thoi_luong_giay: number;
  started_at: string;
  ended_at: string | null;
  created_by: number | null;
}

export interface Vote {
  id: number;
  voting_session_id: number;
  user_id: number;
  lua_chon: string;
  voted_at: string;
}

export interface VotingResults {
  session: VotingSession;
  tally: Record<string, number>;
  total_votes: number;
}
