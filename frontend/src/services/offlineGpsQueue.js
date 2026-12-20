import { apiRequest } from './api.js';

const QUEUE_KEY = 'campusride_offline_gps_queue';
const MAX_QUEUE_SIZE = 200;

export function getQueuedGpsPoints() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueGpsPoint(point) {
  const queue = getQueuedGpsPoints();
  queue.push(point);
  const trimmed = queue.slice(-MAX_QUEUE_SIZE);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(trimmed));
  return trimmed.length;
}

export function clearQueuedGpsPoints() {
  localStorage.removeItem(QUEUE_KEY);
}

export async function flushGpsQueue() {
  const queue = getQueuedGpsPoints();
  if (!queue.length) return { syncedCount: 0 };

  const res = await apiRequest('/tracking/sync-batch', {
    method: 'POST',
    body: { updates: queue },
  });
  clearQueuedGpsPoints();
  return res;
}
