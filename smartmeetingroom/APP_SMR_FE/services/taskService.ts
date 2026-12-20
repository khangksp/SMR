import { apiDelete, apiGet, apiPatch, apiPut, apiUpload } from '@/utils/apiClient';
import { MeetingTask, TaskStatus } from '@/types';

/** Việc mình là người thực hiện (R) hoặc chịu trách nhiệm (A) — GET /tasks/mine. */
export async function getMyTasks(statuses?: TaskStatus[]): Promise<MeetingTask[]> {
  return apiGet<MeetingTask[]>('/tasks/mine', statuses?.length ? { trang_thai: statuses.join(',') } : undefined);
}

/** Mọi việc của các cuộc họp mình làm Chủ trì / Thư ký (để theo dõi, gia hạn) — GET /tasks/managed. */
export async function getManagedTasks(): Promise<MeetingTask[]> {
  return apiGet<MeetingTask[]>('/tasks/managed');
}

/** Việc của một cuộc họp: ai cũng thấy việc mình được giao; Chủ trì/Thư ký thấy cả cuộc họp. */
export async function getMeetingTasks(meetingId: number): Promise<MeetingTask[]> {
  return apiGet<MeetingTask[]>(`/meetings/${meetingId}/tasks`);
}

/** Chủ trì / Thư ký đặt, gia hạn hoặc bỏ thời hạn (`thoi_han` "YYYY-MM-DD" hoặc null) — PUT /tasks/<id>/deadline.
 *  BE chặn khi chính họ là R/A của việc và khi hạn trước hôm nay. */
export async function updateTaskDeadline(id: number, thoi_han: string | null, ly_do?: string): Promise<MeetingTask> {
  return apiPut<MeetingTask>(`/tasks/${id}/deadline`, { thoi_han, ly_do: ly_do || undefined });
}

/** Đổi trạng thái: Chưa làm → Đang làm → Hoàn thành — PATCH /tasks/<id>. */
export async function updateTaskStatus(id: number, trang_thai: TaskStatus): Promise<MeetingTask> {
  return apiPatch<MeetingTask>(`/tasks/${id}`, { trang_thai });
}

/** Gửi ảnh minh chứng (chỉ R/A) — POST /tasks/<id>/evidence, multipart `files`. */
export async function addTaskEvidence(id: number, photos: { uri: string; name: string; type: string }[]): Promise<MeetingTask> {
  const form = new FormData();
  photos.forEach((p) => form.append('files', p as unknown as Blob));
  return apiUpload<MeetingTask>(`/tasks/${id}/evidence`, form);
}

export async function deleteTaskEvidence(id: number, evidenceId: number): Promise<MeetingTask> {
  return apiDelete<MeetingTask>(`/tasks/${id}/evidence/${evidenceId}`);
}
