import axios from "axios";
import { API_BASE_URL } from "./constants";

const api = axios.create({
  withCredentials: true,
  baseURL: API_BASE_URL,
});

export const getProductionLiveSummary = async (line) => {
  const response = await api.get("/api/production/live-summary", {
    params: { line },
  });

  return response.data;
};

export const getProductionShiftQuality = async ({
  line,
  date,
  shift,
  signal,
}) => {
  const response = await api.get("/api/production/shift-quality", {
    params: { line, date, shift },
    signal,
    timeout: 30000,
  });
  return response.data;
};

export const getProductionQualityTrend = async ({
  line,
  date,
  shift,
  signal,
}) => {
  const response = await api.get("/api/production/quality-trend", {
    params: { line, date, shift, interval: "10m" },
    signal,
    timeout: 30000,
  });
  return response.data;
};

export const getProductionMonthlySummary = async (line, month) => {
  const response = await api.get("/api/production/monthly-summary", {
    params: { line, month },
  });

  return response.data;
};

export const getProductionBreakdownReport = async ({
  category,
  lines,
  fromDate,
  toDate,
  fromTime,
  toTime,
}) => {
  const response = await api.get("/api/production/breakdown-report", {
    params: {
      category,
      lines: lines.join(","),
      ...(fromTime && toTime ? { fromTime, toTime } : { fromDate, toDate }),
    },
    timeout: 60000,
  });
  return response.data;
};

export const getProductionShiftCountSeries = async ({
  line,
  date,
  shift,
  after,
}) => {
  const params = { line, date, shift };

  if (after) {
    params.after = after;
  }

  const response = await api.get("/api/production/shift-count-series", {
    params,
  });

  return response.data;
};

export const getProductionShiftStoppages = async ({ line, date, shift }) => {
  const response = await api.get("/api/production/shift-stoppages", {
    params: { line, date, shift },
  });

  return response.data;
};

export const getProductionShiftSummary = async ({ line, date, shift }) => {
  const response = await api.get("/api/production/shift-summary", {
    params: { line, date, shift },
  });

  return response.data;
};

export const updateProductionDowntimeReason = async ({
  id,
  date,
  shift,
  line,
  stopStart_ts,
  reason,
  machine,
  downtimeType,
  plannedCategory,
  downtimeCode,
}) => {
  const response = await api.post(
    "/api/update-downtime-reason",
    {
      id,
      date,
      shift,
      line,
      stopStart_ts,
      reason,
      machine,
      downtimeType,
      plannedCategory,
      downtimeCode,
    },
    { params: { line } },
  );

  return response.data;
};

export const getProductionMachines = async ({ line, search = "" }) => {
  const response = await api.get("/api/production/machines", {
    params: {
      line,
      search,
    },
  });

  return response.data;
};
