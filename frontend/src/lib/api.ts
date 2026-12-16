import axios from 'axios';

const API_BASE = import.meta.env.VITE_API_URL || '';

export const api = axios.create({
  baseURL: API_BASE ? `${API_BASE}/api` : '/api',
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
