import axios from "axios";
import { API_BASE_URL } from "./constants.js";

// const api = axios.create({
//   baseURL: "http://34.235.63.22:1880"
// });
const api = axios.create({
  withCredentials: true,
  baseURL: API_BASE_URL,
});

async function getMaximumDemand(period, signal) {
  const { data } = await api.get('/api/production/today-maximum-demand', { signal, timeout: 30000,
    ...(period === 'month' ? { params: { period: 'month' } } : {}) });
  if (data?.success !== true || typeof data.available !== 'boolean' || !/^\d{4}-\d{2}-\d{2}$/.test(data.date || '')) throw new Error('Invalid maximum demand response.');
  if (data.available && (typeof data.maximumAverageKva !== 'number' || !Number.isFinite(data.maximumAverageKva) || data.maximumAverageKva < 0 ||
      !Number.isFinite(Date.parse(data.maximumInterval?.from)) || !Number.isFinite(Date.parse(data.maximumInterval?.to)) ||
      Date.parse(data.maximumInterval.to) - Date.parse(data.maximumInterval.from) !== 900000)) throw new Error('Invalid maximum demand value or interval.');
  if (period === 'month' && (data.period !== 'month' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(data.month || ''))) throw new Error('Invalid monthly maximum demand response.');
  return data;
}

export const getTodayMaximumDemand = signal => getMaximumDemand('today', signal);
export const getMonthlyMaximumDemand = signal => getMaximumDemand('month', signal);

export const getEnergyMeterData = async ({ panel, deviceId }) => {
  try {
    const response = await api.get("/api/getEnergyMeterData", {
      params: {
        panel,
        device_id: deviceId,
      },
    });

    /*
     * Supports both response formats:
     *
     * 1. Raw data:
     * {
     *   device: "PM2220",
     *   ...
     * }
     *
     * 2. Wrapped data:
     * {
     *   success: true,
     *   data: {
     *     device: "PM2220",
     *     ...
     *   }
     * }
     */
    return response.data?.data ?? response.data;
  } catch (error) {
    const errorMessage =
      error.response?.data?.error ||
      error.response?.data?.message ||
      error.message ||
      "Unable to retrieve energy data.";

    throw new Error(errorMessage, { cause: error });
  }
};

/**
 * Get current, voltage, power, PF and frequency history.
 * The frontend supplies a validated aggregation interval based on
 * the selected date/time range.
 */
export const getHistoricalElectricityData = async ({
  panel,
  deviceId,
  fromTime,
  toTime,
  interval,
}) => {
  const response = await api.get("/api/getHistoricalElectricityData", {
    params: {
      panel,
      device_id: deviceId,
      from_time: fromTime,
      to_time: toTime,
      interval,
    },
  });

  return response.data;
};

/**
 * Get cumulative kWh readings grouped by the selected interval.
 *
 * interval:
 * "1h" | "6h" | "1d" | "1mo"
 */
export const getHistoricalEnergyUsage = async ({
  panel,
  deviceId,
  deviceIds,
  meters,
  fromTime,
  toTime,
  interval,
  dailyStart,
  dailyEnd,
  signal,
  timeout,
}) => {
  const hasMeters = Array.isArray(meters) && meters.length > 0;
  const hasMultipleDeviceIds = Array.isArray(deviceIds) && deviceIds.length > 0;

  const params = {
    from_time: fromTime,
    to_time: toTime,
    interval,
  };
  if (dailyStart || dailyEnd) {
    params.daily_start = dailyStart;
    params.daily_end = dailyEnd;
    params.timezone = "Asia/Colombo";
  }

  /*
   * Supported request modes
   * -----------------------
   *
   * 1. Single meter (existing API)
   *    panel=ATS1&device_id=1
   *
   * 2. Multiple meters from the same panel (existing combined API)
   *    panel=ATS1&device_ids=1,3
   *
   * 3. Multiple meters from multiple panels (future multi-panel API)
   *    meters=ATS1:1,MSB:1,GEN:2
   *
   * The panel + device_id pair is the meter's technical identity.
   * Device labels returned by the backend should only be used for display.
   */
  if (hasMeters) {
    params.meters = meters
      .map((meter) => {
        const meterPanel = meter?.panel;
        const meterDeviceId = meter?.deviceId ?? meter?.device_id;

        if (meterPanel == null || meterDeviceId == null) {
          return null;
        }

        return `${meterPanel}:${meterDeviceId}`;
      })
      .filter(Boolean)
      .join(",");

    if (!params.meters) {
      throw new Error(
        "At least one valid meter with panel and deviceId is required.",
      );
    }
  } else if (hasMultipleDeviceIds) {
    // Backward-compatible multi-device request for one panel.
    params.panel = panel;
    params.device_ids = deviceIds.join(",");
  } else {
    // Backward-compatible single-meter request.
    params.panel = panel;
    params.device_id = deviceId;
  }

  const response = await api.get("/api/getHistoricalEnergyUsage", { params, signal, ...(timeout ? { timeout } : {}) });

  return response.data;
};


/**
 * Get live / near-live electrical trend data for one or more energy meters.
 * The backend accepts panel + device_id pairs through the `meters` query
 * parameter and returns only the requested metric.
 */
export const getLiveEnergyData = async ({
  meters,
  metric,
  range = "5m",
  after,
}) => {
  if (!Array.isArray(meters) || meters.length === 0) {
    throw new Error("At least one energy meter is required.");
  }

  const meterParam = meters
    .map((meter) => {
      const panel = String(meter?.panel ?? "").trim();
      const deviceId = meter?.deviceId ?? meter?.device_id;

      if (!panel || deviceId === undefined || deviceId === null || deviceId === "") {
        return null;
      }

      return `${panel}:${deviceId}`;
    })
    .filter(Boolean)
    .join(",");

  if (!meterParam) {
    throw new Error("No valid energy meters were supplied.");
  }

  const params = {
    meters: meterParam,
    metric,
    range,
  };

  if (after) {
    params.after = after;
  }

  const response = await api.get("/api/getLiveEnergyData", { params });
  return response.data;
};
