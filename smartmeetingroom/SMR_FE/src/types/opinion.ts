import type { User } from "./user";

export interface Opinion {
  id: number;
  meeting_id: number;
  user_id: number;
  document_id: number | null;
  noi_dung: string;
  created_at: string;
  user: User | null;
}

export interface CreateOpinionPayload {
  noi_dung: string;
  document_id?: number;
}
