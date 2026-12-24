import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL } from './config';
import { ApiResponse, ApiErrorResponse } from '@/types';

/** Lỗi API có mã máy đọc được (BE helpers/errors.py) — `code` là "NETWORK_ERROR" khi không kết nối được. */
export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'INTERNAL_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const TOKEN_KEY = 'access_token';
const REFRESH_TOKEN_KEY = 'refresh_token';

// Handler điều hướng khi gặp lỗi 401 Unauthorized (hết hạn token)
let onUnauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorizedHandler(handler: () => void) {
  onUnauthorizedHandler = handler;
}

export async function getAuthToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch (error) {
    console.error('[API Client] Lỗi đọc token từ SecureStore:', error);
    return null;
  }
}

export async function setAuthToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } catch (error) {
    console.error('[API Client] Lỗi lưu token vào SecureStore:', error);
  }
}

export async function removeAuthToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch (error) {
    console.error('[API Client] Lỗi xóa token khỏi SecureStore:', error);
  }
}

export async function getRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  } catch (error) {
    console.error('[API Client] Lỗi đọc refresh token:', error);
    return null;
  }
}

export async function setRefreshToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
  } catch (error) {
    console.error('[API Client] Lỗi lưu refresh token:', error);
  }
}

export async function removeRefreshToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  } catch (error) {
    console.error('[API Client] Lỗi xóa refresh token:', error);
  }
}

export async function clearTokens(): Promise<void> {
  await Promise.all([removeAuthToken(), removeRefreshToken()]);
}

const REFRESH_ENDPOINT = '/auth/refresh';

// Nhiều request cùng dính 401 (mở chi tiết cuộc họp gọi ~10 API song song) → chỉ refresh 1 lần,
// các request khác chờ chung promise rồi retry với access token mới.
let refreshPromise: Promise<string | null> | null = null;

/**
 * Đổi refresh token lấy cặp token mới (BE xoay vòng: refresh cũ bị thu hồi ngay).
 * Trả về access token mới, hoặc null nếu không thể gia hạn → phải đăng nhập Google lại.
 */
export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const refreshToken = await getRefreshToken();
    if (!refreshToken) return null;
    try {
      const res = await fetch(`${API_BASE_URL}${REFRESH_ENDPOINT}`, {
        method: 'POST',
        headers: { Accept: 'application/json', Authorization: `Bearer ${refreshToken}` },
      });
      const json = await res.json().catch(() => null);
      // Chỉ xoá phiên khi máy chủ NÓI RÕ refresh token không còn dùng được (401/403/422). Lỗi tạm thời —
      // máy chủ đang khởi động lại (502/503 từ gateway), lỗi 500 — thì GIỮ token, lần sau thử lại. Trước
      // đây mọi lỗi đều xoá phiên: build lại Docker vài giây là điện thoại bị đăng xuất.
      if (res.status === 401 || res.status === 403 || res.status === 422) {
        console.warn('🔒 [API Client] Refresh token hết hạn/bị thu hồi → cần đăng nhập lại');
        await clearTokens();
        return null;
      }
      if (!res.ok || !json?.data?.access_token) {
        console.warn(`[API Client] Gia hạn token tạm lỗi (HTTP ${res.status}) — giữ phiên, thử lại sau`);
        return null;
      }
      await setAuthToken(json.data.access_token);
      await setRefreshToken(json.data.refresh_token);
      console.log('🔄 [API Client] Đã gia hạn access token');
      return json.data.access_token as string;
    } catch (error) {
      console.error('[API Client] Lỗi gọi refresh:', error);
      return null; // lỗi mạng: giữ token, lần sau thử lại
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined | null>;
  skipAuth?: boolean;
  /** Thời gian chờ tối đa (ms). Mặc định 15 giây; gửi tệp 3 phút, vì bản ghi âm dài trên mạng yếu gửi lâu hơn 15 giây. */
  timeoutMs?: number;
  /** Nội bộ: request này là lần gọi lại sau khi refresh token — không refresh thêm lần nữa. */
  _retried?: boolean;
}

/**
 * Hàm gọi API chung tự động gắn Token, xử lý envelope và bắt lỗi
 */
export async function apiFetch<T>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const { params, skipAuth = false, headers = {}, _retried = false, timeoutMs, ...customOptions } = options;

  // 1. Dựng URL kèm query params nếu có
  let fullUrl = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
  if (params) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        searchParams.append(key, String(value));
      }
    });
    const queryString = searchParams.toString();
    if (queryString) {
      fullUrl += `${fullUrl.includes('?') ? '&' : '?'}${queryString}`;
    }
  }

  // 2. Chuẩn bị Header
  const reqHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...(headers as Record<string, string>),
  };

  // Token gửi kèm request này — lúc nhận 401 so với phiên hiện tại (xem bước 3)
  let sentToken: string | null = null;
  if (!skipAuth) {
    sentToken = await getAuthToken();
    if (sentToken) {
      reqHeaders['Authorization'] = `Bearer ${sentToken}`;
    }
  }

  // Nếu body không phải FormData thì mặc định Content-Type là JSON
  if (customOptions.body && !(customOptions.body instanceof FormData)) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  const method = customOptions.method || 'GET';
  const startTime = Date.now();
  console.log(`📡 [API ->] ${method} ${fullUrl}`);

  // Có thời gian chờ để app không xoay vô tận khi server không phản hồi
  const controller = new AbortController();
  const waitMs = timeoutMs ?? (customOptions.body instanceof FormData ? 180_000 : 15_000);
  const timeoutId = setTimeout(() => controller.abort(), waitMs);

  try {
    const response = await fetch(fullUrl, {
      ...customOptions,
      headers: reqHeaders,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const duration = Date.now() - startTime;
    console.log(`📥 [API <-] ${method} ${fullUrl} [Status ${response.status}] (${duration}ms)`);

    // 3. 401 → thử gia hạn bằng refresh token rồi gọi lại đúng request này 1 lần; hết cách thì
    //    xoá phiên và đưa về màn hình đăng nhập.
    //    Chỉ xử lý khi request mang ĐÚNG phiên đang dùng: request gửi lúc đã đăng xuất (không token) hoặc
    //    của phiên cũ trả 401 muộn (vừa đăng xuất rồi đăng nhập tài khoản khác) thì bỏ qua — trước đây
    //    chúng xoá luôn phiên vừa đăng nhập và đẩy thêm lần chuyển về màn đăng nhập chồng lên nhau.
    if (response.status === 401 && !skipAuth) {
      const current = await getAuthToken();
      if (!_retried && !endpoint.includes(REFRESH_ENDPOINT)) {
        if (current && current !== sentToken) {
          return apiFetch<T>(endpoint, { ...options, _retried: true }); // phiên đã đổi: gọi lại bằng phiên mới
        }
        if (sentToken) {
          const newToken = await refreshAccessToken();
          if (newToken) {
            return apiFetch<T>(endpoint, { ...options, _retried: true });
          }
        }
      }
      // Gia hạn lỗi TẠM (máy chủ đang khởi động lại, mất mạng) thì refresh token vẫn còn → giữ phiên, chỉ báo
      // lỗi request này; lần gọi sau tự gia hạn lại. Chỉ khi refresh token đã bị xoá (máy chủ nói thu hồi)
      // mới về màn hình đăng nhập.
      if (sentToken && sentToken === (await getAuthToken()) && !(await getRefreshToken())) {
        console.warn('⚠️ [API Client] 401 không gia hạn được → xoá phiên, về màn hình đăng nhập');
        await clearTokens();
        onUnauthorizedHandler?.();
      }
    }

    // 4. Parse JSON response
    const jsonResult = await response.json().catch(() => null);

    if (!response.ok) {
      const errorData = jsonResult as (ApiErrorResponse & { code?: string }) | null;
      const errorMsg = errorData?.message || `Lỗi máy chủ (${response.status})`;
      console.error(`❌ [API Error] HTTP ${response.status} tại ${endpoint}:`, errorMsg);
      if (jsonResult) {
        console.error('📋 Chi tiết phản hồi:', JSON.stringify(jsonResult, null, 2));
      }
      throw new ApiError(errorMsg, response.status, errorData?.code);
    }

    // 5. Unwrap dữ liệu từ envelope chuẩn { status: 'success', data: T, status_code: 200 }
    if (jsonResult && jsonResult.status === 'success') {
      return jsonResult.data as T;
    }

    // Trường hợp API trả trực tiếp data mà không bọc envelope (fallback an toàn)
    return jsonResult as T;
  } catch (error: any) {
    clearTimeout(timeoutId);
    const duration = Date.now() - startTime;
    if (error.name === 'AbortError') {
      console.error(`⏱️ [API Timeout] Request ${method} ${fullUrl} đã bị ngắt sau ${waitMs / 1000} giây (Không nhận được phản hồi từ Server SMR).`);
      throw new ApiError(
        'Máy chủ phản hồi quá lâu. Vui lòng kiểm tra kết nối mạng rồi thử lại.',
        0,
        'NETWORK_ERROR'
      );
    }
    console.error(`❌ [API Failed] ${method} ${fullUrl} (${duration}ms) -> Lỗi:`, error.message);
    // fetch báo mất mạng bằng TypeError tiếng Anh ("Network request failed")
    if (error instanceof TypeError) throw new ApiError('Không kết nối được máy chủ. Vui lòng kiểm tra mạng.', 0, 'NETWORK_ERROR');
    throw error;
  }
}

// ==========================================
// Các helper method tiện dụng
// ==========================================

export async function apiGet<T>(endpoint: string, params?: Record<string, any>): Promise<T> {
  return apiFetch<T>(endpoint, { method: 'GET', params });
}

export async function apiPost<T>(endpoint: string, body?: any): Promise<T> {
  return apiFetch<T>(endpoint, {
    method: 'POST',
    body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
  });
}

export async function apiPut<T>(endpoint: string, body?: any): Promise<T> {
  return apiFetch<T>(endpoint, {
    method: 'PUT',
    body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
  });
}

export async function apiPatch<T>(endpoint: string, body?: any): Promise<T> {
  return apiFetch<T>(endpoint, { method: 'PATCH', body: JSON.stringify(body ?? {}) });
}

export async function apiDelete<T>(endpoint: string): Promise<T> {
  return apiFetch<T>(endpoint, { method: 'DELETE' });
}

export async function apiUpload<T>(endpoint: string, formData: FormData): Promise<T> {
  return apiFetch<T>(endpoint, {
    method: 'POST',
    body: formData,
  });
}
