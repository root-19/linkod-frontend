import AsyncStorage from '@react-native-async-storage/async-storage';

// Hosted backend. Works on any device/network without extra setup.
// For local development against `php artisan serve --host=0.0.0.0 --port=8000`,
// swap this for your PC's Wi-Fi IP (check with `ipconfig`), e.g.
// 'http://192.168.1.8:8000/api'.
const API_BASE_URL = 'https://app-notify.thejust10academy.com/api';

/** Abort requests that hang (captive portals, dead Wi-Fi) instead of spinning forever. */
const REQUEST_TIMEOUT_MS = 15000;

/** AsyncStorage key holding {token, user} so the session survives restarts. */
const SESSION_KEY = 'auth_session';

export type User = {
  id: number;
  name: string;
  email: string;
};

type ApiResponse = {
  success: boolean;
  message?: string;
  errors?: Record<string, string[]>;
  user?: User;
  token?: string;
};

type AuthResponse = ApiResponse & {
  user: User;
  token: string;
};

type BatchResponse = ApiResponse & {
  saved?: number;
};

type NotificationsPage = ApiResponse & {
  data: Array<Record<string, unknown>>;
  current_page: number;
  last_page: number;
  total: number;
};

/** Item shape accepted by POST /notifications and /notifications/batch. */
export type NotificationPayload = {
  packageName: string;
  appName: string;
  title?: string;
  text?: string;
  postTime: number;
};

type StoredSession = {token: string; user: User};

/**
 * Thrown for every failed request. `status` is the HTTP status, or 0 when the
 * server could not be reached at all (offline, DNS, timeout).
 */
export class ApiError extends Error {
  status: number;
  errors?: Record<string, string[]>;

  constructor(
    message: string,
    status: number,
    errors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }

  /** True when the request never got an HTTP response. */
  get isNetworkError(): boolean {
    return this.status === 0;
  }
}

/** First field-level validation message, e.g. "The email has already been taken." */
function firstFieldError(
  errors?: Record<string, string[]>,
): string | undefined {
  if (!errors) {
    return undefined;
  }
  for (const messages of Object.values(errors)) {
    if (Array.isArray(messages) && messages.length > 0) {
      return messages[0];
    }
  }
  return undefined;
}

/** Server limits; clamping client-side keeps one odd row from failing a batch. */
const MAX_NAME_LENGTH = 255;
const MAX_BODY_LENGTH = 65535;
const MAX_POST_TIME = 2147483647000;

function toBody(n: NotificationPayload) {
  const postTime = Math.round(Number(n.postTime));
  return {
    package_name: n.packageName.slice(0, MAX_NAME_LENGTH),
    app_name: (n.appName || n.packageName).slice(0, MAX_NAME_LENGTH),
    title: n.title ? n.title.slice(0, MAX_BODY_LENGTH) : null,
    text: n.text ? n.text.slice(0, MAX_BODY_LENGTH) : null,
    post_time: Number.isFinite(postTime)
      ? Math.min(Math.max(postTime, 0), MAX_POST_TIME)
      : Date.now(),
  };
}

class ApiService {
  private token: string | null = null;
  private unauthorizedHandler: (() => void) | null = null;

  setToken(token: string) {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  clearToken() {
    this.token = null;
  }

  /**
   * Called when an authenticated request comes back 401 (token revoked or
   * expired). App.tsx uses it to return to the Login screen.
   */
  setUnauthorizedHandler(handler: (() => void) | null) {
    this.unauthorizedHandler = handler;
  }

  // ---- Session persistence -------------------------------------------------

  /** Starts a session: keeps the token in memory and persists it with the user. */
  async setSession(token: string, user: User): Promise<void> {
    this.token = token;
    try {
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify({token, user}));
    } catch (error) {
      console.warn('Failed to persist session:', error);
    }
  }

  /** Restores a stored session into memory. Returns null if there is none. */
  async restoreSession(): Promise<StoredSession | null> {
    try {
      const raw = await AsyncStorage.getItem(SESSION_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as StoredSession;
      if (!parsed?.token || !parsed?.user) {
        return null;
      }
      this.token = parsed.token;
      return parsed;
    } catch (error) {
      console.warn('Failed to restore session:', error);
      return null;
    }
  }

  /** Updates the cached user without touching the token. */
  async updateStoredUser(user: User): Promise<void> {
    if (!this.token) {
      return;
    }
    await this.setSession(this.token, user);
  }

  /** Forgets the session locally. Does not touch notification history. */
  async clearSession(): Promise<void> {
    this.token = null;
    try {
      await AsyncStorage.removeItem(SESSION_KEY);
    } catch (error) {
      console.warn('Failed to clear session:', error);
    }
  }

  // ---- Transport -----------------------------------------------------------

  private async request<T extends ApiResponse>(
    endpoint: string,
    options: RequestInit = {},
  ): Promise<T> {
    const sentWithToken = !!this.token;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(this.token ? {Authorization: `Bearer ${this.token}`} : {}),
      ...((options.headers as Record<string, string> | undefined) ?? {}),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let response: Response;
    let raw: string;
    try {
      response = await fetch(`${API_BASE_URL}${endpoint}`, {
        ...options,
        headers,
        signal: controller.signal,
      });
      raw = await response.text();
    } catch (error: any) {
      throw new ApiError(
        error?.name === 'AbortError'
          ? 'The server took too long to respond. Please try again.'
          : 'Could not reach the server. Check your internet connection.',
        0,
      );
    } finally {
      clearTimeout(timer);
    }

    // Parse defensively: a proxy or PHP error page is HTML, not JSON.
    let data: T | null = null;
    if (raw) {
      try {
        data = JSON.parse(raw) as T;
      } catch {
        data = null;
      }
    }

    if (response.status === 401 && sentWithToken) {
      // Token revoked/expired: drop the session and let the app go to Login.
      await this.clearSession();
      this.unauthorizedHandler?.();
    }

    if (!response.ok || !data || data.success === false) {
      const message =
        firstFieldError(data?.errors) ||
        data?.message ||
        (data
          ? `Request failed (HTTP ${response.status}).`
          : `Unexpected response from the server (HTTP ${response.status}).`);
      throw new ApiError(message, response.status, data?.errors);
    }

    return data;
  }

  // ---- Auth ----------------------------------------------------------------

  async register(
    name: string,
    email: string,
    password: string,
    passwordConfirmation: string,
  ): Promise<AuthResponse> {
    return this.request<AuthResponse>('/register', {
      method: 'POST',
      body: JSON.stringify({
        name,
        email,
        password,
        password_confirmation: passwordConfirmation,
      }),
    });
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    return this.request<AuthResponse>('/login', {
      method: 'POST',
      body: JSON.stringify({email, password}),
    });
  }

  /**
   * Ends the session. The local session is cleared first so logout always
   * works offline; revoking the token on the server is best-effort.
   */
  async logout(): Promise<void> {
    const token = this.token;
    await this.clearSession();
    if (!token) {
      return;
    }
    try {
      await this.request<ApiResponse>('/logout', {
        method: 'POST',
        headers: {Authorization: `Bearer ${token}`},
      });
    } catch {
      // Ignored: the token is already forgotten locally.
    }
  }

  async getMe(): Promise<ApiResponse> {
    return this.request<ApiResponse>('/me');
  }

  async changePassword(
    currentPassword: string,
    password: string,
    passwordConfirmation: string,
  ): Promise<ApiResponse> {
    return this.request<ApiResponse>('/password', {
      method: 'PUT',
      body: JSON.stringify({
        current_password: currentPassword,
        password,
        password_confirmation: passwordConfirmation,
      }),
    });
  }

  /** Permanently deletes the account server-side, then forgets the session. */
  async deleteAccount(password: string): Promise<ApiResponse> {
    const response = await this.request<ApiResponse>('/account', {
      method: 'DELETE',
      body: JSON.stringify({password}),
    });
    await this.clearSession();
    return response;
  }

  // ---- Notifications -------------------------------------------------------

  async saveNotification(
    notification: NotificationPayload,
  ): Promise<ApiResponse> {
    return this.request<ApiResponse>('/notifications', {
      method: 'POST',
      body: JSON.stringify(toBody(notification)),
    });
  }

  /** Saves up to 100 notifications in one call (the server's limit). */
  async saveNotificationsBatch(
    notifications: NotificationPayload[],
  ): Promise<BatchResponse> {
    return this.request<BatchResponse>('/notifications/batch', {
      method: 'POST',
      body: JSON.stringify({notifications: notifications.map(toBody)}),
    });
  }

  async getNotifications(
    params: {perPage?: number; packageName?: string} = {},
  ): Promise<NotificationsPage> {
    const query: string[] = [];
    if (params.perPage) {
      query.push(`per_page=${params.perPage}`);
    }
    if (params.packageName) {
      query.push(`package_name=${encodeURIComponent(params.packageName)}`);
    }
    return this.request<NotificationsPage>(
      `/notifications${query.length ? `?${query.join('&')}` : ''}`,
    );
  }
}

export const apiService = new ApiService();
