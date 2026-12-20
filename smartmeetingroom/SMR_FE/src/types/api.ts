// Envelope response chuẩn của SMR_BE (ApiResponseHelper) — xem API_DOCS.md mục 1.1.

export interface ApiSuccess<T> {
  status: "success";
  data: T;
  status_code: number;
}

export interface ApiError {
  status: "error";
  /** Mã lỗi máy đọc được (BE helpers/errors.py) — switch theo mã này thay vì so chuỗi message. */
  code: string;
  message: string;
  status_code: number;
}

/** Envelope phân trang — khi gọi list API kèm ?page=&page_size= (BE helpers/PaginationHelper.py). */
export interface Paginated<T> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
  has_next: boolean;
}

export type ApiEnvelope<T> = ApiSuccess<T> | ApiError;

export function isApiError<T>(res: ApiEnvelope<T>): res is ApiError {
  return res.status === "error";
}
