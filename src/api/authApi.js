import axios from "axios";
import { API_BASE_URL } from "./constants.js";

const api = axios.create({ baseURL: API_BASE_URL, withCredentials: true, timeout: 20000, headers: { "X-Ruhanex-Request": "1" } });
async function request(method, path, body) {
  const { data } = await api.request({ method, url: `/api/auth${path}`, data: body });
  if (data?.success !== true) throw new Error(data?.error || "Authentication request failed.");
  return data;
}
export const loginUser = (username, password) => request("post", "/login", { username, password });
export const verifyMfaLogin = (values) => request('post', '/mfa/login', values);
export const getMfaStatus = () => request('get', '/mfa/status');
export const beginMfaSetup = (values) => request('post', '/mfa/setup', values);
export const confirmMfaSetup = (values) => request('post', '/mfa/confirm', values);
export const getSession = () => request("get", "/me");
export const logoutUser = () => request("post", "/logout");
export const changePassword = (currentPassword, newPassword) => request("post", "/password", { currentPassword, newPassword });
export const getUsers = () => request("get", "/users");
export const createUser = (values) => request("post", "/users", values);
export const deleteUser = (username) => request("delete", `/users/${encodeURIComponent(username)}`);
export const getPushPublicKey = () => request("get", "/push/public-key");
export const subscribePush = (subscription, applicationServerKey) => request("post", "/push/subscribe", { subscription, applicationServerKey });
export const unsubscribePush = (endpoint) => request("post", "/push/unsubscribe", { endpoint });
export const testPush = () => request("post", "/push/test", {});
export const getTelegramUsers = () => request("get", "/telegram-users");
export const approveTelegramUser = (chatId, ruhanexUsername) => request("post", `/telegram-users/${encodeURIComponent(chatId)}/approve`, { ruhanexUsername });
export const revokeTelegramUser = (chatId) => request("post", `/telegram-users/${encodeURIComponent(chatId)}/revoke`, {});
