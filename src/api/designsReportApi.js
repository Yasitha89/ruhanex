import axios from 'axios';
import { API_BASE_URL } from './constants.js';

export async function getDesignsReport(month, signal) {
  const { data } = await axios.get(`${API_BASE_URL}/api/reports/designs`, {
    withCredentials: true, params: { month }, signal, timeout: 30000,
  });
  if (data?.success !== true || data.month !== month || !data.totals || !Array.isArray(data.sizes)) {
    throw new Error(data?.error || 'Invalid Designs Report response.');
  }
  return data;
}
