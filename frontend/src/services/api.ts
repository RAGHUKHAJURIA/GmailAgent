import axios from 'axios';
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1',
  withCredentials: true,
  timeout: 75000,
});
let csrfToken = '';
export const setCsrf = (token: string) => {
  csrfToken = token;
};
api.interceptors.request.use((config) => {
  if (config.method && config.method !== 'get') config.headers.set('X-CSRF-Token', csrfToken);
  return config;
});
api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (
      axios.isAxiosError(error) &&
      error.response?.status === 401 &&
      error.config?.url !== '/auth/me'
    )
      window.dispatchEvent(new Event('session-expired'));
    return Promise.reject(error);
  },
);
export async function get<T>(path: string): Promise<T> {
  return (await api.get<{ success: true; data: T }>(path)).data.data;
}
export async function mutate<T>(
  method: 'post' | 'patch' | 'delete',
  path: string,
  data?: unknown,
): Promise<T> {
  return (await api.request<{ success: true; data: T }>({ method, url: path, data })).data.data;
}
export function errorMessage(error: unknown) {
  return axios.isAxiosError(error)
    ? (error.response?.data?.error?.message ?? 'Unable to connect to the server. Please try again.')
    : error instanceof Error
      ? error.message
      : 'Something went wrong';
}
