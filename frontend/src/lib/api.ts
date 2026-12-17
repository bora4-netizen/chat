import axios from 'axios';

const RAW_API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

// Shared API base URL including the /api prefix. Use this for both axios and fetch/SSE calls.
export const API_BASE_URL = RAW_API_BASE ? `${RAW_API_BASE}/api` : '/api';

export const api = axios.create({
  baseURL: API_BASE_URL,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('bora_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export function getAssetUrl(path?: string | null) {
  if (!path) return null;
  if (path.startsWith('http')) return path;
  const base = import.meta.env.VITE_API_URL || '';
  return `${base}${path}`;
}
