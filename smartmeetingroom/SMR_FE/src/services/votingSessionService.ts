import { request } from "@/api/client";
import type { VotingResults, VotingSession } from "@/types";

export const votingSessionService = {
  list(meetingId: number) {
    return request<VotingSession[]>({
      method: "GET",
      url: `/meetings/${meetingId}/voting-sessions`,
    });
  },

  create(meetingId: number, tieuDe: string, cacLuaChon: string[], thoiLuongGiay?: number) {
    return request<VotingSession>({
      method: "POST",
      url: `/meetings/${meetingId}/voting-sessions`,
      data: { tieu_de: tieuDe, cac_lua_chon: cacLuaChon, thoi_luong_giay: thoiLuongGiay },
    });
  },

  getResults(meetingId: number, sessionId: number) {
    return request<VotingResults>({
      method: "GET",
      url: `/meetings/${meetingId}/voting-sessions/${sessionId}/results`,
    });
  },

  vote(meetingId: number, sessionId: number, luaChon: string) {
    return request<VotingResults>({
      method: "POST",
      url: `/meetings/${meetingId}/voting-sessions/${sessionId}/vote`,
      data: { lua_chon: luaChon },
    });
  },

  close(meetingId: number, sessionId: number) {
    return request<VotingResults>({
      method: "POST",
      url: `/meetings/${meetingId}/voting-sessions/${sessionId}/close`,
    });
  },
};
