import axios, { AxiosError, type AxiosRequestConfig } from "axios";

import type { ApiError, ApiSuccess } from "@/types";

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:5000/api/v1";

/**
 * Phiên đăng nhập web nằm trong cookie HttpOnly do máy chủ đặt (JS không đọc được token → mã độc chèn vào trang
 * không lấy trộm được phiên). JS chỉ đọc cookie csrf_* (không phải token) để gửi lại trong header X-CSRF-TOKEN cho
 * các yêu cầu ghi — trang lạ không đọc được cookie này nên không giả được yêu cầu.
 */
const CSRF_HEADER = "X-CSRF-TOKEN";
const CLIENT_HEADERS = { "X-SMR-Client": "web" };

function readCookie(name: string): string | null {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

function dropCookie(name: string) {
  document.cookie = `${name}=; Max-Age=0; path=/`;
}

// ---- Trang họp nhúng trong app điện thoại (WebView, xem MeetingCallPage): không có cookie, app đưa ACCESS token
// của nó vào (trước khi trang chạy) → giữ trong bộ nhớ, xoá khỏi localStorage ngay; hết hạn thì xin app token mới.
let embeddedToken: string | null = null;
const inApp = typeof window !== "undefined" && !!window.ReactNativeWebView;

function takeEmbeddedToken() {
  try {
    embeddedToken = localStorage.getItem("smr_access_token") ?? embeddedToken;
    localStorage.removeItem("smr_access_token");
  } catch {
    // trình duyệt chặn localStorage → coi như app chưa đưa token
  }
}
if (inApp) takeEmbeddedToken();

/** Máy chậm: app đưa token vào SAU khi trang đã chạy → chờ thêm thay vì hiện trang đăng nhập trong app. */
export async function waitForEmbeddedToken(ms = 8000) {
  for (const end = Date.now() + ms; inApp && !embeddedToken && Date.now() < end; ) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    takeEmbeddedToken();
  }
}

export function setEmbeddedToken(token: string | null) {
  embeddedToken = token;
}

/** Token do app đưa vào (chỉ khi chạy nhúng trong app); web thường luôn là null. */
export function getEmbeddedToken(): string | null {
  return embeddedToken;
}

/** Header đăng nhập cho thư viện tự gọi mạng (pdf.js): chỉ cần khi nhúng trong app; web dùng cookie. */
export function authHeaders(): Record<string, string> | undefined {
  return embeddedToken ? { Authorization: `Bearer ${embeddedToken}` } : undefined;
}

/** Còn phiên đăng nhập (cookie gia hạn còn hạn) — chỉ để biết có nên thử khôi phục phiên, không dùng phân quyền. */
export function hasSession(): boolean {
  return !!(
    embeddedToken ||
    readCookie("csrf_refresh_token") ||
    readCookie("csrf_access_token") ||
    readLegacyRefreshToken()
  );
}

/** Xoá dấu vết phiên phía trình duyệt (cookie HttpOnly do máy chủ xoá khi đăng xuất). */
export function clearLocalSession() {
  dropCookie("csrf_access_token");
  dropCookie("csrf_refresh_token");
  clearLegacyTokens();
}

// ---- Phiên kiểu cũ: token lưu trong localStorage (trước 07/12). Chỉ đọc để chuyển sang cookie một lần rồi xoá.
const LEGACY_ACCESS_KEY = "smr_access_token";
const LEGACY_REFRESH_KEY = "smr_refresh_token";

function readLegacyRefreshToken(): string | null {
  try {
    return localStorage.getItem(LEGACY_REFRESH_KEY);
  } catch {
    return null;
  }
}

function clearLegacyTokens() {
  try {
    localStorage.removeItem(LEGACY_ACCESS_KEY);
    localStorage.removeItem(LEGACY_REFRESH_KEY);
  } catch {
    /* trình duyệt chặn localStorage */
  }
}

/** Phiên cũ trong localStorage → đổi sang cookie (máy chủ đặt cookie, không trả token). Trả về true nếu thành công. */
export async function migrateLegacySession(): Promise<boolean> {
  const legacy = readLegacyRefreshToken();
  if (!legacy) return false;
  // Đã có phiên cookie (tab khác chuyển rồi) → token cũ còn sót chỉ là rác: bỏ, đừng đem đi gia hạn
  if (readCookie("csrf_refresh_token")) {
    clearLegacyTokens();
    return true;
  }
  try {
    await axios.post(`${API_BASE_URL}${REFRESH_URL}`, null, {
      headers: { Authorization: `Bearer ${legacy}`, ...CLIENT_HEADERS },
      withCredentials: true,
      timeout: 15000,
    });
    clearLegacyTokens();
    return true;
  } catch (err) {
    const status = (err as AxiosError).response?.status;
    if (status === 401 || status === 403 || status === 422) clearLegacyTokens();
    return false;
  }
}

export class ApiClientError extends Error {
  status: number;
  /** Mã lỗi từ BE (vd "NOT_MEETING_PARTICIPANT", "SEAT_TAKEN"); "NETWORK_ERROR" khi không kết nối được. */
  code: string;

  constructor(message: string, status: number, code = "INTERNAL_ERROR") {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

// App.tsx đăng ký handler này lúc khởi động để 401 tự động đưa user về trang login,
// tránh client.ts (tầng thấp, không có router) phải phụ thuộc ngược vào React tree.
let unauthorizedHandler: () => void = () => {
  window.location.href = "/login";
};

export function setUnauthorizedHandler(handler: () => void) {
  unauthorizedHandler = handler;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  withCredentials: true,
  headers: CLIENT_HEADERS,
});

apiClient.interceptors.request.use((config) => {
  if (embeddedToken) {
    config.headers.set("Authorization", `Bearer ${embeddedToken}`);
    return config;
  }
  const method = (config.method ?? "get").toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    const csrf = readCookie("csrf_access_token");
    if (csrf) config.headers.set(CSRF_HEADER, csrf);
  }
  return config;
});

const REFRESH_URL = "/auth/refresh";

// Nhiều request cùng dính 401 (vd mở trang chi tiết gọi 8 API song song) thì chỉ gọi refresh 1 lần,
// các request còn lại chờ chung promise rồi gọi lại.
let refreshPromise: Promise<boolean> | null = null;

async function postRefresh(): Promise<boolean> {
  try {
    await axios.post(`${API_BASE_URL}${REFRESH_URL}`, null, {
      headers: { [CSRF_HEADER]: readCookie("csrf_refresh_token") ?? "", ...CLIENT_HEADERS },
      withCredentials: true,
      timeout: 15000,
    });
    return true;
  } catch (err) {
    // Chỉ xoá phiên khi máy chủ nói rõ phiên không còn dùng được. Lỗi tạm (502 lúc máy chủ khởi động lại, mất
    // mạng) thì giữ phiên để lần sau gia hạn lại — trước đây build lại Docker là bị đăng xuất.
    const status = (err as AxiosError).response?.status;
    if (status === 401 || status === 403 || status === 422) clearLocalSession();
    return false;
  }
}

/** Gia hạn phiên (cookie). Mỗi lần gia hạn máy chủ thu hồi cookie gia hạn cũ, nên nhiều tab cùng gia hạn một lúc
 * sẽ làm tab chậm hơn bị đăng xuất — xếp hàng giữa các tab bằng Web Locks; tab tới sau thấy cookie phiên đã đổi
 * (tab khác vừa gia hạn) thì dùng luôn. Trả về false nếu phải đăng nhập Google lại. */
export async function refreshAccessToken(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  if (!readCookie("csrf_refresh_token")) {
    return migrateLegacySession();
  }
  const before = readCookie("csrf_access_token");
  const run = async () => {
    const now = readCookie("csrf_access_token");
    if (now && now !== before) return true;
    return postRefresh();
  };
  refreshPromise = (navigator.locks ? navigator.locks.request("smr_auth_refresh", run) : run()).finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiError>) => {
    if (error.response) {
      const body = error.response.data;
      const message = body?.message || "Đã xảy ra lỗi không xác định.";
      const config = error.config as (AxiosRequestConfig & { _retried?: boolean }) | undefined;

      if (error.response.status === 401 && config && !config._retried && !config.url?.includes(REFRESH_URL)) {
        // Access token hết hạn → thử gia hạn 1 lần rồi gọi lại đúng request đó.
        if (!embeddedToken && (await refreshAccessToken())) {
          config._retried = true;
          // cookie phiên mới tự đi kèm; CSRF đổi theo phiên mới → interceptor request đặt lại khi gọi lại
          return apiClient.request(config);
        }
        // nhúng trong app: xin app token mới; web còn cookie gia hạn = lỗi tạm thời → giữ phiên, chỉ báo lỗi
        if (embeddedToken || !hasSession()) unauthorizedHandler();
      } else if (error.response.status === 401) {
        clearLocalSession();
        unauthorizedHandler();
      }
      return Promise.reject(new ApiClientError(message, error.response.status, body?.code));
    }
    return Promise.reject(new ApiClientError("Không thể kết nối tới máy chủ.", 0, "NETWORK_ERROR"));
  },
);

/** Gọi API và unwrap thẳng `data` từ envelope `{status, data, status_code}` — throw ApiClientError khi lỗi. */
export async function request<T>(config: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.request<ApiSuccess<T>>(config);
  return response.data.data;
}

/** Tải 1 file cần đăng nhập (endpoint GET file của tài liệu/góp ý/ghi âm — không phải JSON envelope) rồi tự lưu
 * về máy, giữ tên tệp tiếng Việt từ Content-Disposition. */
export async function downloadFile(url: string, fallbackFilename: string): Promise<void> {
  const response = await apiClient.get(url, { responseType: "blob" });
  const disposition = response.headers["content-disposition"] as string | undefined;
  // Ưu tiên filename*=UTF-8''… (tên có dấu tiếng Việt); filename=… chỉ là bản ASCII dự phòng
  const utf8 = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  let filename = disposition?.match(/filename="?([^";]+)"?/)?.[1] ?? fallbackFilename;
  if (utf8) {
    try {
      filename = decodeURIComponent(utf8);
    } catch {
      /* giữ bản ASCII */
    }
  }

  const blobUrl = window.URL.createObjectURL(response.data as Blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
}

/** Lấy blob URL để phát/hiển thị inline (vd audio player) — nhớ revokeObjectURL khi component unmount. */
export async function fetchFileBlobUrl(url: string): Promise<string> {
  const response = await apiClient.get(url, { responseType: "blob" });
  return window.URL.createObjectURL(response.data as Blob);
}
