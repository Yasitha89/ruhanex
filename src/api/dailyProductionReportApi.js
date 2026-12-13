import axios from 'axios';
import { API_BASE_URL } from './constants.js';

export async function getDailyProductionReport(date, signal) {
  const { data } = await axios.get(`${API_BASE_URL}/api/reports/daily-production`, {
    withCredentials: true, params: { date }, signal, timeout: 60000,
  });
  if (data?.success !== true || data.date !== date || !data.totals ||
      !['glaze', 'kilns', 'keda'].every(key => Array.isArray(data.lines?.[key]))) {
    throw new Error(data?.error || 'Invalid daily report response.');
  }
  return data;
}
