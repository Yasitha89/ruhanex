import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AutoComplete,
  Badge,
  Button,
  Card,
  Col,
  DatePicker,
  Descriptions,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import {
  BarChartOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  DashboardOutlined,
  EditOutlined,
  ReloadOutlined,
  RiseOutlined,
  DownloadOutlined,
  WifiOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import ProductionMonthlyPanel, {
  exportProductionWorkbook,
} from "./ProductionMonthlyPanel";
import ShiftDowntimeBarChart from "./ShiftDowntimeBarChart";
import CommunicationDot from "./CommunicationDot";
import ShiftTileCountChart from "./ShiftTileCountChart";
import ShiftGradeChart from "./ShiftGradeChart";
import ShiftQualityTrendChart from "./ShiftQualityTrendChart";
import { designChanges } from "../utils/shiftDesignMarkers";
import {
  getProductionLiveSummary,
  getProductionMonthlySummary,
  getProductionShiftCountSeries,
  getProductionShiftStoppages,
  getProductionShiftSummary,
  getProductionMachines,
  updateProductionDowntimeReason,
} from "../api/productionDashboardApi";
import {
  getDesignCodes,
  getLineSettings,
  updateLineTileSize,
  updateLineDesignCode,
  updateLineDesignGrades,
} from "../api/settingsApi";
import { TILE_SIZE_OPTIONS } from "../utils/constants";
import { KEDA_TILE_SIZES } from "../utils/ratedLineSpeeds";
import { validateDesignGradeSlots } from "../utils/designGradeSlots";
import { getDesignGrades } from "../api/designGradesApi";
import useTouchInput from '../hooks/useTouchInput';
import { calculateTileSqm } from "../utils/shiftUtils";
import { getSizeProduction } from "../utils/sizeProduction";
import { isCommunicationAffected } from "../utils/stoppageCommunication";
import {
  DOWNTIME_TYPES,
  PLANNED_CATEGORIES,
} from "../utils/downtimeCodes";
import useDowntimeCodes from "../hooks/useDowntimeCodes";
import { useAuth } from "../services/authContext";
import { canExportProduction, canEditProduction } from "../utils/permissions";
import "./ProductionLineDashboard.css";

const { Text } = Typography;
const SHIFTS = ["06-14", "14-22", "22-06"];

function fmt(value, digits = 1) {
  return Number(value || 0).toLocaleString("en-US", {
    maximumFractionDigits: digits,
  });
}

const qualityPercent = (value) => value == null ? "—" : `${fmt(value, 1)}%`;
const qualityCount = (value) => value == null ? "—" : fmt(value, 0);

function minutesBetween(from, to) {
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, (b - a) / 60000);
}

function getCurrentShiftSelection() {
  const now = dayjs();
  const hour = now.hour();
  if (hour >= 6 && hour < 14)
    return { date: now.startOf("day"), shift: "06-14" };
  if (hour >= 14 && hour < 22)
    return { date: now.startOf("day"), shift: "14-22" };
  if (hour >= 22) return { date: now.startOf("day"), shift: "22-06" };
  return { date: now.subtract(1, "day").startOf("day"), shift: "22-06" };
}

function mergePoints(previous, incoming) {
  // Keep the last sample for each timestamp on initial loads and live updates.
  const map = new Map();
  for (const row of previous || []) map.set(row.time, row);
  for (const row of incoming || []) map.set(row.time, row);
  return [...map.values()].sort((a, b) => new Date(a.time) - new Date(b.time));
}

function KpiCard({ icon, label, value, suffix, children, tone = "blue" }) {
  return (
    <Card className={`production-kpi-card production-kpi-${tone}`}>
      <div className="production-kpi-layout">
        <div className="production-kpi-icon">{icon}</div>
        <div className="production-kpi-content">
          <div className="production-kpi-label">{label}</div>
          <div className="production-kpi-value">
            {value}
            {suffix ? (
              <span className="production-kpi-suffix">{suffix}</span>
            ) : null}
          </div>
          <div className="production-kpi-subcontent">{children}</div>
        </div>
      </div>
    </Card>
  );
}

export default function ProductionLineDashboard({ line, title = line, operatorView = false }) {
  const { user } = useAuth();
  const touchInput = useTouchInput();
  const canDownloadExcel = !operatorView && canExportProduction(user?.role);
  const canModifyProduction = canEditProduction(user?.role);
  const quality = /^Keda [123]$/.test(line);
  const showQualityTrend = quality;
  const [sizeModalOpen, setSizeModalOpen] = useState(false);
  const [gradeReview, setGradeReview] = useState(null);
  const [gradeReviewSaving, setGradeReviewSaving] = useState(false);
  const [selectedTileSize, setSelectedTileSize] = useState("");
  const [sizeSaving, setSizeSaving] = useState(false);
  const [designModalOpen, setDesignModalOpen] = useState(false);
  const [designOptions, setDesignOptions] = useState([]);
  const [selectedDesignCode, setSelectedDesignCode] = useState("");
  const [designSearching, setDesignSearching] = useState(false);
  const [designSaving, setDesignSaving] = useState(false);

  const [live, setLive] = useState(null);
  const [liveError, setLiveError] = useState("");
  const [currentStops, setCurrentStops] = useState([]);
  const [currentStopSummary, setCurrentStopSummary] = useState({
    totalDowntimeMinutes: 0,
    completedStops: 0,
    openStop: false,
  });

  const [month, setMonth] = useState(dayjs().startOf("month"));
  const [monthlyResult, setMonthlyResult] = useState(null);
  const [monthlyLoading, setMonthlyLoading] = useState(true);
  const monthlyKey = `${line}:${month.format("YYYY-MM")}`;
  const monthly = monthlyResult?.key === monthlyKey ? monthlyResult.data : null;
  const monthlyRequestRef = useRef(0);

  const initialShiftSelection = useMemo(() => getCurrentShiftSelection(), []);
  const [selectedDate, setSelectedDate] = useState(initialShiftSelection.date);
  const [selectedShift, setSelectedShift] = useState(
    initialShiftSelection.shift,
  );
  const [tileSeries, setTileSeries] = useState([]);
  const [tileCursor, setTileCursor] = useState(null);
  const [selectedStops, setSelectedStops] = useState([]);
  const [selectedStopSummary, setSelectedStopSummary] = useState({
    totalDowntimeMinutes: 0,
    completedStops: 0,
    openStop: false,
  });
  const [selectedShiftStats, setSelectedShiftStats] = useState(null);
  const changes = useMemo(
    () => designChanges(selectedShiftStats?.codeWiseProductionTimeline),
    [selectedShiftStats],
  );
  const [analysisLoading, setAnalysisLoading] = useState(true);
  const [qualityRefreshKey, setQualityRefreshKey] = useState(0);

  const [selectedDowntime, setSelectedDowntime] = useState(null);
  const [downtimeModalOpen, setDowntimeModalOpen] = useState(false);
  const [savingDowntime, setSavingDowntime] = useState(false);
  const [machineOptions, setMachineOptions] = useState([]);
  const [machineSearching, setMachineSearching] = useState(false);
  const [downtimeForm] = Form.useForm();
  const selectedDowntimeType = Form.useWatch("downtimeType", downtimeForm);
  const selectedPlannedCategory = Form.useWatch(
    "plannedCategory",
    downtimeForm,
  );
  const downtimeCodes = useDowntimeCodes({
    open: downtimeModalOpen,
    line: selectedDowntime?.line || line,
    type: selectedDowntimeType,
    plannedCategory: selectedPlannedCategory,
  });

  const initializedSelection = useRef(true);
  const countRequestBusy = useRef(false);
  const fullSeriesRequestRef = useRef(0);
  const selectionRef = useRef({
    date: selectedDate.format("YYYY-MM-DD"),
    shift: selectedShift,
  });
  selectionRef.current = {
    date: selectedDate.format("YYYY-MM-DD"),
    shift: selectedShift,
  };

  const selectedDateString = selectedDate.format("YYYY-MM-DD");

  const isSelectedCurrentShift = Boolean(
    live &&
    live.shiftDate === selectedDateString &&
    live.currentShift === selectedShift,
  );

  const loadLive = useCallback(async () => {
    try {
      const response = await getProductionLiveSummary(line);

      setLive((previous) => {
        if (!previous) {
          return response;
        }

        const previousCountTimestamp = Number(
          previous.shiftCountTimestamp || previous.lastSeen || 0,
        );

        const responseCountTimestamp = Number(
          response?.shiftCountTimestamp || response?.lastSeen || 0,
        );

        /*
         * The incremental chart API can return a newer shift_count sample
         * before /live-summary finishes. Do not allow an older live-summary
         * response to overwrite the newer count already shown in the KPI.
         */
        if (
          previousCountTimestamp > 0 &&
          responseCountTimestamp > 0 &&
          responseCountTimestamp < previousCountTimestamp
        ) {
          return {
            ...response,
            shiftCount: previous.shiftCount,
            productionSqm: previous.productionSqm,
            tileSize: previous.tileSize,
            shiftCountTimestamp: previousCountTimestamp,
          };
        }

        return response;
      });

      setLiveError("");
    } catch (error) {
      console.error(`${line}: live summary failed`, error);
      setLiveError("Live data unavailable");
    }
  }, [line]);

  const loadCurrentStops = useCallback(async () => {
    if (!live?.shiftDate || !live?.currentShift) return;

    try {
      const response = await getProductionShiftStoppages({
        line,
        date: live.shiftDate,
        shift: live.currentShift,
      });

      setCurrentStops(response?.stoppages || []);
      setCurrentStopSummary(response?.summary || {});
    } catch (error) {
      console.error(`${line}: current stoppages failed`, error);
    }
  }, [line, live?.shiftDate, live?.currentShift]);

  const loadMonthly = useCallback(async () => {
    const requestId = ++monthlyRequestRef.current;
    setMonthlyLoading(true);
    try {
      const response = await getProductionMonthlySummary(
        line,
        month.format("YYYY-MM"),
      );
      if (requestId !== monthlyRequestRef.current) return;
      setMonthlyResult({ key: monthlyKey, data: response });
    } catch (error) {
      console.error(`${line}: monthly summary failed`, error);
      // Retain the displayed month if a background refresh fails.
    } finally {
      if (requestId === monthlyRequestRef.current) setMonthlyLoading(false);
    }
  }, [line, month, monthlyKey]);

  const loadSelectedStoppages = useCallback(async () => {
    if (isSelectedCurrentShift) {
      setSelectedStops(currentStops);
      setSelectedStopSummary(currentStopSummary);
      return;
    }

    const requestDate = selectedDateString;
    const requestShift = selectedShift;
    const response = await getProductionShiftStoppages({
      line,
      date: requestDate,
      shift: requestShift,
    });
    if (
      selectionRef.current.date !== requestDate ||
      selectionRef.current.shift !== requestShift
    )
      return;
    setSelectedStops(response?.stoppages || []);
    setSelectedStopSummary(response?.summary || {});
  }, [
    isSelectedCurrentShift,
    currentStops,
    currentStopSummary,
    line,
    selectedDateString,
    selectedShift,
  ]);

  const loadSelectedSummary = useCallback(async () => {
    try {
      const requestDate = selectedDateString;
      const requestShift = selectedShift;
      const response = await getProductionShiftSummary({
        line,
        date: requestDate,
        shift: requestShift,
      });
      if (
        selectionRef.current.date !== requestDate ||
        selectionRef.current.shift !== requestShift
      )
        return;
      setSelectedShiftStats(response?.lineStats || null);
    } catch (error) {
      console.error(`${line}: shift summary failed`, error);

      // For the current shift the page still has the live-summary +
      // stoppage data as a fallback while the API recovers.
      if (!isSelectedCurrentShift) {
        setSelectedShiftStats(null);
      }
    }
  }, [isSelectedCurrentShift, line, selectedDateString, selectedShift]);

  const loadFullTileSeries = useCallback(async () => {
    const requestId = ++fullSeriesRequestRef.current;
    const requestDate = selectedDateString;
    const requestShift = selectedShift;
    try {
      const response = await getProductionShiftCountSeries({
        line,
        date: requestDate,
        shift: requestShift,
      });
      if (
        requestId !== fullSeriesRequestRef.current ||
        selectionRef.current.date !== requestDate ||
        selectionRef.current.shift !== requestShift
      )
        return;
      setTileSeries(mergePoints([], response?.points || []));
      setTileCursor(response?.cursor || null);
    } catch (error) {
      console.error(`${line}: production series failed`, error);
    }
  }, [line, selectedDateString, selectedShift]);

  const loadIncrementalTileSeries = useCallback(async () => {
    if (!isSelectedCurrentShift || !tileCursor || countRequestBusy.current)
      return;
    countRequestBusy.current = true;

    try {
      const response = await getProductionShiftCountSeries({
        line,
        date: selectedDateString,
        shift: selectedShift,
        after: tileCursor,
      });

      const incoming = response?.points || [];

      if (incoming.length) {
        setTileSeries((old) => mergePoints(old, incoming));

        const latestPoint = incoming[incoming.length - 1];

        setTileCursor(response?.cursor || latestPoint?.time || tileCursor);

        /*
         * The shift-count chart already has the newest cumulative shift count.
         * Reuse that value immediately for the top Shift Production KPI instead
         * of waiting for the next /live-summary response.
         *
         * /live-summary still refreshes line status, speed, sensor state, shift
         * information and configuration every 5 seconds.
         */
        const latestCount = Number(latestPoint?.value);

        if (Number.isFinite(latestCount)) {
          setLive((previous) => {
            if (!previous) return previous;

            const latestTileSize =
              String(latestPoint?.tileSize || "").trim() || previous.tileSize;

            const latestTimestamp = new Date(latestPoint?.time).getTime();

            return {
              ...previous,
              shiftCount: latestCount,
              tileSize: latestTileSize,
              // A cumulative count and latest size cannot reconstruct a
              // mixed-size shift. Keep the area supplied by /live-summary.
              shiftCountTimestamp: Number.isFinite(latestTimestamp)
                ? latestTimestamp
                : Number(
                    previous.shiftCountTimestamp || previous.lastSeen || 0,
                  ),
            };
          });
        }
      }
    } catch (error) {
      console.error(`${line}: incremental production series failed`, error);
    } finally {
      countRequestBusy.current = false;
    }
  }, [
    isSelectedCurrentShift,
    tileCursor,
    line,
    selectedDateString,
    selectedShift,
  ]);

  const refreshSelectedAnalysis = useCallback(async () => {
    setAnalysisLoading(true);
    try {
      await Promise.all([
        loadFullTileSeries(),
        loadSelectedStoppages(),
        loadSelectedSummary(),
      ]);
    } catch (error) {
      console.error(`${line}: shift analysis failed`, error);
    } finally {
      setAnalysisLoading(false);
    }
  }, [line, loadFullTileSeries, loadSelectedStoppages, loadSelectedSummary]);

  useEffect(() => {
    loadLive();
    const timer = window.setInterval(loadLive, 5000);
    return () => window.clearInterval(timer);
  }, [loadLive]);

  useEffect(() => {
    if (!isSelectedCurrentShift) return undefined;
    loadSelectedSummary();
    const timer = window.setInterval(loadSelectedSummary, 5000);
    return () => window.clearInterval(timer);
  }, [isSelectedCurrentShift, loadSelectedSummary]);

  useEffect(() => {
    loadCurrentStops();
    const timer = window.setInterval(loadCurrentStops, 10000);
    return () => window.clearInterval(timer);
  }, [loadCurrentStops]);

  useEffect(() => {
    if (operatorView) return undefined;
    loadMonthly();
    const currentMonth = month.isSame(dayjs(), "month");
    if (!currentMonth) return undefined;
    const timer = window.setInterval(loadMonthly, 60000);
    return () => window.clearInterval(timer);
  }, [loadMonthly, month, operatorView]);

  useEffect(() => {
    setTileSeries([]);
    setTileCursor(null);
    setSelectedStops([]);
    setSelectedShiftStats(null);
    refreshSelectedAnalysis();
  }, [selectedDateString, selectedShift, line]);

  useEffect(() => {
    if (!isSelectedCurrentShift) return undefined;
    setSelectedStops(currentStops);
    setSelectedStopSummary(currentStopSummary);

    const timer = window.setInterval(loadIncrementalTileSeries, 5000);
    return () => window.clearInterval(timer);
  }, [
    isSelectedCurrentShift,
    currentStops,
    currentStopSummary,
    loadIncrementalTileSeries,
  ]);

  const currentCalculations = useMemo(() => {
    if (!live) return {};

    // /live-summary is the single source of truth for the live KPIs.
    // It already merges InfluxDB production data with MongoDB downtime
    // classifications and applies the progressive standard planned allowance.
    return {
      elapsedMinutes: Number(live.elapsedShiftMinutes || 0),
      plannedDowntimeMinutes: Number(live.plannedDowntimeMinutes || 0),
      unplannedDowntimeMinutes: Number(live.unplannedDowntimeMinutes || 0),
      plannedProductionMinutes: Number(live.plannedProductionMinutes || 0),
      operatingMinutes: Number(live.actualOperatingMinutes || 0),
      availability: Number(live.availability || 0),
      ratedLineSpeed: Number(
        live.ratedLineSpeed ?? live.configuredLineSpeed ?? 0,
      ),
      targetTiles: Number(live.targetTiles || 0),
      targetSqm: Number(live.targetProduction || 0),
      achievement: Number(live.performance || 0),
      ole: Number(live.ole || 0),
      maximumDowntimeMinutes: Number(live.maximumDowntimeMinutes || 0),
      completedStops: Number(live.completedStops || 0),
      totalDowntimeMinutes: Number(live.totalDowntimeMinutes || 0),
      standardPlannedDowntimeMinutes: Number(
        live.standardPlannedDowntimeMinutes || 0,
      ),
      recordedStandardDowntimeMinutes: Number(
        live.recordedStandardDowntimeMinutes || 0,
      ),
      distributedStandardAllowanceMinutes: Number(
        live.distributedStandardAllowanceMinutes || 0,
      ),
      additionalPlannedDowntimeMinutes: Number(
        live.additionalPlannedDowntimeMinutes || 0,
      ),
      standardExcessDowntimeMinutes: Number(
        live.standardExcessDowntimeMinutes || 0,
      ),
    };
  }, [live]);

  const selectedDetails = useMemo(() => {
    // The selected summary owns total, size and code production together,
    // including during a live shift. Never replace it with latest-size math.
    if (selectedShiftStats) return selectedShiftStats;

    if (isSelectedCurrentShift && live) {
      return {
        sizeWiseProduction: live.sizeWiseProduction,
        multipleTileSizes: live.multipleTileSizes,
        tileSizes: live.tileSizes,
        codeWiseProduction: live.codeWiseProduction,
        tileSize: live.tileSize,
        tileCount: Number(live.shiftCount || 0),
        production: Number(
          live.productionSqm ??
            calculateTileSqm(live.tileSize, live.shiftCount),
        ),

        elapsedShiftMinutes: Number(live.elapsedShiftMinutes || 0),
        actualOperatingMinutes: Number(live.actualOperatingMinutes || 0),
        plannedProductionMinutes: Number(live.plannedProductionMinutes || 0),

        configuredPlannedDowntime: Number(
          live.configuredStandardPlannedDowntime ?? live.plannedDowntime ?? 0,
        ),
        plannedDowntimeMinutes: Number(live.plannedDowntimeMinutes || 0),
        standardPlannedDowntimeMinutes: Number(
          live.standardPlannedDowntimeMinutes || 0,
        ),
        recordedStandardDowntimeMinutes: Number(
          live.recordedStandardDowntimeMinutes || 0,
        ),
        remainingStandardAllowanceMinutes: Number(
          live.remainingStandardAllowanceMinutes || 0,
        ),
        additionalPlannedDowntimeMinutes: Number(
          live.additionalPlannedDowntimeMinutes || 0,
        ),
        unplannedDowntimeMinutes: Number(live.unplannedDowntimeMinutes || 0),
        standardExcessDowntimeMinutes: Number(
          live.standardExcessDowntimeMinutes || 0,
        ),
        totalDowntimeMinutes: Number(live.totalDowntimeMinutes || 0),
        maximumDowntimeMinutes: Number(live.maximumDowntimeMinutes || 0),
        completedStops: Number(live.completedStops || 0),
        openStop: Boolean(live.openStop),

        availability: Number(live.availability || 0),
        performance: Number(live.performance || 0),
        quality: live.quality ?? null,
        firstQuality: live.firstQuality,
        normalDamageQuality: live.normalDamageQuality,
        cutDamageQuality: live.cutDamageQuality,
        totalQualityTiles: live.totalQualityTiles,
        qualityAssumed: live.qualityAssumed,
        qualityAvailable: live.qualityAvailable,
        qualityStatus: live.qualityStatus,
        qualitySummary: live.qualityDetails,
        ole: live.ole ?? null,

        targetTiles: Number(live.targetTiles || 0),
        targetProduction: Number(live.targetProduction || 0),
        ratedLineSpeed: Number(
          live.ratedLineSpeed ?? live.configuredLineSpeed ?? 0,
        ),

        sensorStatus: live.sensorStatus || "Unknown",
        shiftStatus: live.shiftStatus || "Unknown",
        currentSpeed: Number(live.speed || 0),

        source: "live-summary",
        updatedAt: live.timestamp || Date.now(),
      };
    }

    if (selectedShiftStats) {
      return selectedShiftStats;
    }

    return {};
  }, [isSelectedCurrentShift, live, selectedShiftStats]);

  const selectedSizeProduction = useMemo(() => getSizeProduction(selectedDetails), [selectedDetails]);
  const selectedQualityDetails = isSelectedCurrentShift && live ? live : selectedDetails;
  const selectedQualityTotals = selectedQualityDetails.qualitySummary || selectedQualityDetails.qualityDetails;
  const qualitySensorStatus = live?.qualitySensor?.sensorStatus ?? live?.qualitySensorStatus ?? "Unknown";
  const liveQualityTotals = live?.qualityDetails || live?.qualitySummary;
  const outTiles = live?.totalQualityTiles ?? liveQualityTotals?.totalTiles;
  const outProduction = useMemo(() => {
    const snapshotSqm = live?.qualityOutputProductionSqm ?? liveQualityTotals?.outputProductionSqm;
    if (snapshotSqm != null && Number.isFinite(Number(snapshotSqm)) && Number(snapshotSqm) >= 0) return Number(snapshotSqm);
    if (outTiles == null) return null;
    if (Number(outTiles) === 0) return 0;
    const segments = liveQualityTotals?.segments;
    if (!Array.isArray(segments) || !segments.length) return null;
    let tiles = 0, sqm = 0;
    for (const segment of segments) {
      const dimensions = String(segment.tileSize || '').toLowerCase().replace(/\s+/g, '').replace(/×/g, 'x').split('x').map(Number);
      const count = Number(segment.totalTiles);
      if (dimensions.length !== 2 || !dimensions.every(value => Number.isFinite(value) && value > 0) || !Number.isFinite(count) || count < 0) return null;
      tiles += count;
      sqm += count * dimensions[0] * dimensions[1] / 10000;
    }
    return tiles === Number(outTiles) ? sqm : null;
  }, [outTiles, liveQualityTotals, live?.qualityOutputProductionSqm]);

  const selectedCodeProduction = useMemo(() => {
    const rows = selectedShiftStats?.codeWiseProduction;
    return Array.isArray(rows)
      ? rows
          .filter(Boolean)
          .slice()
          .sort(
            (a, b) =>
              (Number(a.sequence) || Infinity) -
              (Number(b.sequence) || Infinity),
          )
      : [];
  }, [selectedShiftStats]);

  const searchMachines = useCallback(
    async (searchText = "") => {
      const targetLine = String(selectedDowntime?.line || line || "").trim();

      if (!targetLine) {
        setMachineOptions([]);
        return;
      }

      setMachineSearching(true);
      try {
        const response = await getProductionMachines({
          line: targetLine,
          search: searchText,
        });

        const machines = Array.isArray(response?.machines)
          ? response.machines
          : [];

        setMachineOptions(
          machines
            .map((item) => {
              const machineName =
                typeof item === "string"
                  ? item
                  : String(item?.machineName || item?.name || "");
              const machineCode =
                typeof item === "string" ? "" : String(item?.machineCode || "");

              if (!machineName) return null;

              return {
                value: machineName,
                label: machineCode
                  ? `${machineCode} — ${machineName}`
                  : machineName,
              };
            })
            .filter(Boolean),
        );
      } catch (error) {
        console.error(`${targetLine}: machine search failed`, error);
        setMachineOptions([]);
      } finally {
        setMachineSearching(false);
      }
    },
    [line, selectedDowntime?.line],
  );

  const openDowntimeModal = (row) => {
    setSelectedDowntime(row);
    downtimeForm.setFieldsValue({
      machine: row?.machine || "",
      reason: row?.reason || "",
      downtimeType: row?.downtimeType || "unplanned",
      plannedCategory:
        row?.downtimeType === "planned"
          ? row?.plannedCategory || "standard"
          : undefined,
      downtimeCode: row?.downtimeCode || undefined,
    });
    setMachineOptions([]);
    setDowntimeModalOpen(true);
  };

  const saveDowntimeReason = async () => {
    if (!canModifyProduction) return;
    if (!selectedDowntime?._id) return;

    try {
      const values = await downtimeForm.validateFields();
      setSavingDowntime(true);
      await updateProductionDowntimeReason({
        id: selectedDowntime._id,
        date: selectedDowntime.date,
        shift: selectedDowntime.shift,
        line: selectedDowntime.line || line,
        stopStart_ts: selectedDowntime.stopStart_ts,
        reason: values.reason.trim(),
        machine: values.machine?.trim() || "",
        downtimeType: values.downtimeType,
        plannedCategory:
          values.downtimeType === "planned" ? values.plannedCategory : null,
        downtimeCode: values.downtimeCode,
      });
      message.success("Downtime details updated.");
      setDowntimeModalOpen(false);
      await Promise.all([
        loadCurrentStops(),
        loadSelectedStoppages(),
        loadSelectedSummary(),
        loadLive(),
      ]);
    } catch (error) {
      if (!error?.errorFields) {
        message.error(
          error?.response?.data?.error || "Unable to update downtime reason.",
        );
      }
    } finally {
      setSavingDowntime(false);
    }
  };

  const openSizeModal = () => {
    if (!canModifyProduction) return;
    setSelectedTileSize(String(live?.tileSize || "").trim());
    setSizeModalOpen(true);
  };

  const requestGradeReview = useCallback(async (change, save, editor) => {
    if (editor === 'size') setSizeModalOpen(false);
    if (editor === 'design') setDesignModalOpen(false);
    setGradeReview({ change, save, editor, loading: true });
    try {
      const result = await getLineSettings(line);
      if (result?.success === false) throw new Error(result.error || 'Unable to load grade assignments.');
      const settings = result?.settings || result?.data;
      if (!settings) throw new Error('Current line settings are unavailable.');
      const slots = validateDesignGradeSlots(settings.designGrades || {});
      const catalogue = editor === 'design' ? await getDesignGrades() : [];
      setGradeReview({ change, save, editor, slots, baseSlots: slots, catalogue, baseSize: settings.tileSize, baseDesign: settings.designCode, loading: false });
    } catch (err) {
      setGradeReview(null);
      if (editor === 'size') setSizeModalOpen(true);
      if (editor === 'design') setDesignModalOpen(true);
      message.error(err.message || 'Unable to load grade assignments.');
    }
  }, [line]);

  const confirmGradeReview = async () => {
    setGradeReviewSaving(true);
    try {
      const result = await getLineSettings(line);
      const settings = result?.settings || result?.data;
      if (result?.success === false || !settings) throw new Error('Unable to verify current grade assignments.');
      const slots = validateDesignGradeSlots(settings.designGrades || {});
      if (JSON.stringify(slots) !== JSON.stringify(gradeReview.baseSlots) || settings.tileSize !== gradeReview.baseSize || settings.designCode !== gradeReview.baseDesign) {
        setGradeReview(previous => ({ ...previous, slots, baseSlots: slots, baseSize: settings.tileSize, baseDesign: settings.designCode }));
        message.warning('Line settings changed. Please review the current assignments again.'); return;
      }
      const gradeChange = gradeReview.editor === 'design' ? {
        designGrades: validateDesignGradeSlots(gradeReview.slots, gradeReview.catalogue.map(item => item.grade)),
        expectedDesignGrades: gradeReview.baseSlots, expectedDesignCode: gradeReview.baseDesign ?? null,
      } : undefined;
      if (await gradeReview.save(gradeChange)) setGradeReview(null);
    } catch (err) { message.error(err.response?.data?.error || err.message); }
    finally { setGradeReviewSaving(false); }
  };

  const saveProductionSize = async (reviewed = false) => {
    if (!canModifyProduction) return;
    if (!TILE_SIZE_OPTIONS.some((option) => option.value === selectedTileSize)) {
      message.warning("Please select a tile size.");
      return;
    }

    if (KEDA_TILE_SIZES[line] && reviewed !== true) {
      await requestGradeReview(`Tile size: ${selectedTileSize}`, () => saveProductionSize(true), 'size'); return;
    }
    setSizeSaving(true);
    try {
      const response = await updateLineTileSize({
        line,
        tileSize: selectedTileSize,
      });
      if (response?.success === false) {
        throw new Error(response.error || "Unable to update tile size.");
      }

      setSizeModalOpen(false);
      message.success(`Tile size changed to ${selectedTileSize}`);
      await loadLive();
      return true;
    } catch (error) {
      message.error(
        error?.response?.data?.error ||
          error?.message ||
          "Unable to update tile size.",
      );
      return false;
    } finally {
      setSizeSaving(false);
    }
  };

  const loadDesignOptions = useCallback(
    async (search = "") => {
      const tileSize = String(live?.tileSize || "").trim();

      if (!tileSize) {
        setDesignOptions([]);
        return;
      }

      setDesignSearching(true);
      try {
        const response = await getDesignCodes({
          line,
          tileSize,
          search: String(search || "").trim(),
        });

        const rows = Array.isArray(response?.designCodes)
          ? response.designCodes
          : [];

        setDesignOptions(
          rows
            .filter((row) => row?.active !== false && row?.designCode)
            .map((row) => ({
              value: String(row.designCode),
              label: row.description
                ? `${row.designCode} — ${row.description}`
                : String(row.designCode),
            })),
        );
      } catch (error) {
        console.error(`[${line}] design-code search failed`, error);
        setDesignOptions([]);
      } finally {
        setDesignSearching(false);
      }
    },
    [line, live?.tileSize],
  );

  const openDesignModal = useCallback(() => {
    if (!canModifyProduction) return;
    const tileSize = String(live?.tileSize || "").trim();

    if (!tileSize) {
      message.warning("Tile size is not configured for this line.");
      return;
    }

    const currentDesign = String(live?.designCode || "").trim();

    setSelectedDesignCode(
      currentDesign && currentDesign !== "Not Assigned" ? currentDesign : "",
    );
    setDesignOptions([]);
    setDesignModalOpen(true);
    loadDesignOptions("");
  }, [live?.tileSize, live?.designCode, loadDesignOptions, canModifyProduction]);

  const saveProductionDesign = useCallback(async function saveDesign(reviewed = false, gradeChange) {
    if (!canModifyProduction) return;
    const tileSize = String(live?.tileSize || "").trim();
    const designCode = String(selectedDesignCode || "").trim();

    if (!tileSize || !designCode) {
      message.warning("Please select a design code.");
      return;
    }

    if (KEDA_TILE_SIZES[line] && reviewed !== true) {
      await requestGradeReview(`Design code: ${designCode} · Tile size: ${tileSize}`, assignments => saveDesign(true, assignments), 'design'); return;
    }
    setDesignSaving(true);
    try {
      const response = await (gradeChange ? updateLineDesignGrades : updateLineDesignCode)({
        line,
        tileSize,
        designCode,
        ...gradeChange,
      });

      if (response?.success === false) {
        throw new Error(response.error || "Unable to update design code.");
      }

      const canonicalDesign = String(
        response?.designCode || response?.settings?.designCode || designCode,
      );

      setLive((previous) =>
        previous
          ? {
              ...previous,
              designCode: canonicalDesign,
            }
          : previous,
      );

      message.success(`Design changed to ${canonicalDesign}`);
      setDesignModalOpen(false);
      return true;
    } catch (error) {
      console.error(`[${line}] design-code update failed`, error);
      message.error(
        error?.response?.data?.error ||
          error?.message ||
          "Unable to update design code.",
      );
      return false;
    } finally {
      setDesignSaving(false);
    }
  }, [line, live?.tileSize, selectedDesignCode, requestGradeReview, canModifyProduction]);

  const tableColumns = [
    { title: "#", width: 48, render: (_, __, i) => i + 1 },
    {
      title: "Start",
      dataIndex: "stopStart_ts",
      render: (v) => dayjs(Number(v)).format("HH:mm:ss"),
    },
    {
      title: "End",
      dataIndex: "stopStop_ts",
      render: (v) =>
        v ? (
          dayjs(Number(v)).format("HH:mm:ss")
        ) : (
          <Tag color="processing">Ongoing</Tag>
        ),
    },
    {
      title: "Duration (min)",
      dataIndex: "durationMinutes",
      render: (v) => fmt(v, 1),
    },
    {
      title: "Type",
      dataIndex: "downtimeType",
      render: (v) => (
        <Tag color={v === "planned" ? "blue" : "red"}>
          {v === "planned" ? "Planned" : "Unplanned"}
        </Tag>
      ),
    },
    { title: "Code", dataIndex: "downtimeCode", render: (v) => v || "-" },
    { title: "Machine", dataIndex: "machine", render: (v) => v || "-" },
    {
      title: "Reason",
      dataIndex: "reason",
      render: (v, row) => <>
        {v || <Text type="secondary">Not specified</Text>}
        {isCommunicationAffected(row) && <CommunicationDot />}
      </>,
    },
  ];

  return (
    <div className="production-line-dashboard">
      <section className="production-dashboard-heading">
        <div>
          <h1>{title}</h1>
          <div className="production-heading-subtitle">
            Production Monitoring &amp; Analysis
          </div>
        </div>

        <div className="production-heading-statuses">
          <div className="production-header-chip production-ole-chip">
            <BarChartOutlined />
            <div>
              <small>{quality ? "OEE" : "OLE"}</small>
              <strong>{fmt(live?.ole, 1)} %</strong>
            </div>
          </div>
          <div className="production-header-chip">
            <DashboardOutlined />
            <div>
              <small>Line Speed</small>
              <strong>{fmt(live?.speed, 1)} tiles/min</strong>
            </div>
          </div>
          <div className="production-header-chip">
            <CalendarOutlined />
            <div>
              <small>Current Shift</small>
              <strong>{live?.currentShift || "-"}</strong>
            </div>
          </div>
          <div className="production-header-chip">
            <CalendarOutlined />
            <div>
              <small>Shift Date</small>
              <strong>
                {live?.shiftDate
                  ? dayjs(live.shiftDate).format("DD MMM YYYY")
                  : "-"}
              </strong>
            </div>
          </div>
          <div className="production-header-chip production-running-chip">
            <span
              className={`production-line-status-indicator ${
                (currentStopSummary?.openStop
                  ? "Stopped"
                  : live?.shiftStatus) === "Running"
                  ? "is-running"
                  : "is-stopped"
              }`}
              aria-hidden="true"
            />
            <div>
              <small>Line Status</small>
              <strong>
                {currentStopSummary?.openStop
                  ? "Stopped"
                  : live?.shiftStatus || "Unknown"}
              </strong>
              <span
                className={`production-sensor-signal ${live?.sensorStatus === "Online" ? "is-online" : "is-offline"}`}
                title={`Sensor ${live?.sensorStatus || "Unknown"}`}
                aria-label={`Sensor ${live?.sensorStatus || "Unknown"}`}
              >
                {quality && <span className="production-quality-sensor-label" aria-hidden="true">C</span>}
                <WifiOutlined />
              </span>
              {quality && <span
                className={`production-sensor-signal production-quality-sensor-signal ${qualitySensorStatus === "Online" ? "is-online" : "is-offline"}`}
                title={`Quality sensor ${qualitySensorStatus}`}
                aria-label={`Quality sensor ${qualitySensorStatus}`}
              >
                <span className="production-quality-sensor-label" aria-hidden="true">Q</span>
                <WifiOutlined />
              </span>}
            </div>
          </div>
        </div>
      </section>

      {liveError ? (
        <div className="production-live-warning">{liveError}</div>
      ) : null}

      <Row gutter={[12, 12]} className={`production-kpi-row${quality ? " production-kpi-row-with-quality" : ""}`}>
        <Col xs={12}>
          <KpiCard
            icon={<BarChartOutlined />}
            label="Shift Production"
            value={fmt(live?.productionSqm, 1)}
            suffix="m²"
            tone="blue"
          >
            <span>{fmt(live?.shiftCount, 0)} tiles</span>

            <div className="production-size-design-row">
              <button
                type="button"
                className="production-design-code-button"
                onClick={openSizeModal}
                disabled={!canModifyProduction}
                title="Change production tile size"
              >
                <span>Size:</span>
                <strong>{live?.tileSize || "-"}</strong>
                <EditOutlined />
              </button>

              <button
                type="button"
                className="production-design-code-button production-design-code-right"
                onClick={openDesignModal}
                disabled={!canModifyProduction}
                title="Change production design"
              >
                <span>Design:</span>
                <strong>{live?.designCode || "-"}</strong>
                <EditOutlined />
              </button>
            </div>
          </KpiCard>
        </Col>
        <Col xs={12}>
          <KpiCard
            icon={<RiseOutlined />}
            label="Availability"
            value={fmt(live?.availability, 1)}
            suffix="%"
            tone="green"
          >
            <span>
              Operating Time{" "}
              <strong>{fmt(live?.actualOperatingMinutes, 0)} min</strong>
            </span>
            <span>
              Planned Downtime{" "}
              <strong>{fmt(live?.plannedDowntimeMinutes, 1)} min</strong>
            </span>
          </KpiCard>
        </Col>
        <Col xs={12}>
          <KpiCard
            icon={<ClockCircleOutlined />}
            label="Downtime"
            value={fmt(live?.totalDowntimeMinutes, 0)}
            suffix="min"
            tone="orange"
          >
            <span
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                width: "100%",
                gap: 12,
              }}
            >
              <span>Completed stoppages</span>
              <strong>{Number(live?.completedStops || 0)}</strong>
            </span>
            <span>
              Maximum Downtime{" "}
              <strong>{fmt(live?.maximumDowntimeMinutes, 1)} min</strong>
            </span>
          </KpiCard>
        </Col>
        <Col xs={12}>
          <KpiCard
            icon={<DashboardOutlined />}
            label="Performance"
            value={fmt(live?.performance, 1)}
            suffix="%"
            tone="purple"
          >
            <span>
              Target <strong>{fmt(live?.targetProduction, 1)} m²</strong>
            </span>
            <span>
              Actual <strong>{fmt(live?.productionSqm, 1)} m²</strong>
            </span>
          </KpiCard>
        </Col>
        {quality && (
          <Col xs={12}>
            <KpiCard
              icon={<SafetyCertificateOutlined />}
              label="Quality"
              value={live?.firstQuality == null ? "—" : fmt(live.firstQuality, 1)}
              suffix={live?.firstQuality == null ? undefined : "%"}
              tone="quality"
            >
              <div>
                Output: <strong>{outProduction == null ? '—' : `${Number(outProduction.toFixed(2))} m²`} / {outTiles == null ? '—' : Number(outTiles)} tiles</strong>
              </div>
              <div className="production-quality-kpi-row">
                <span>Normal <strong>{qualityPercent(live?.normalDamageQuality)}</strong></span>
                <span>Cut <strong>{qualityPercent(live?.cutDamageQuality)}</strong></span>
              </div>
            </KpiCard>
          </Col>
        )}
      </Row>

      {!operatorView && <Card
        className="production-dashboard-card production-monthly-card"
        title={
          <div className="production-section-title">
            <span>Monthly Production</span>
            <Space size={8} wrap>
              <Button
                type="default"
                icon={<DownloadOutlined />}
                disabled={!monthly || !canDownloadExcel}
                aria-label="Download Excel"
                title="Download Excel"
                onClick={() =>
                  canDownloadExcel && exportProductionWorkbook({ line, month, data: monthly })
                }
              >
                Excel
              </Button>
              <span className="analysis-filter-label">Month</span>
              <DatePicker
                picker="month"
                allowClear={false}
                value={month}
                onChange={(value) => value && setMonth(value.startOf("month"))}
                format="MMMM YYYY"
              />
              <Button
                icon={<ReloadOutlined />}
                onClick={loadMonthly}
                loading={monthlyLoading}
              >
                Refresh
              </Button>
            </Space>
          </div>
        }
      >
        <ProductionMonthlyPanel
          line={line}
          month={month}
          data={monthly}
          loading={monthlyLoading && !monthly}
        />
      </Card>}

      <Card
        className="production-dashboard-card production-analysis-card"
        title={
          <div className="production-analysis-title">
            <span>Shift Analysis</span>
            <Space size={8} wrap>
              <span className="analysis-filter-label">Date</span>
              <DatePicker
                value={selectedDate}
                allowClear={false}
                onChange={(value) =>
                  value && setSelectedDate(value.startOf("day"))
                }
              />
              <span className="analysis-filter-label">Shift</span>
              <Select
                value={selectedShift}
                onChange={setSelectedShift}
                style={{ width: 118 }}
                options={SHIFTS.map((value) => ({ value, label: value }))}
              />
              <Button
                icon={<ReloadOutlined />}
                onClick={() => {
                  setQualityRefreshKey((value) => value + 1);
                  refreshSelectedAnalysis();
                }}
              >
                Refresh
              </Button>
            </Space>
          </div>
        }
      >
        <Row gutter={[12, 12]}>
          {quality && (
            <Col xs={24} xl={6}>
              <div className="production-analysis-panel">
                <div className="production-panel-heading">
                  <strong>Shift Grades ({selectedShift})</strong>
                </div>
                <ShiftGradeChart
                  key={`${line}:${selectedDateString}:${selectedShift}`}
                  line={line}
                  date={selectedDateString}
                  shift={selectedShift}
                  refreshKey={qualityRefreshKey}
                />
              </div>
            </Col>
          )}
          <Col xs={24} xl={quality ? 11 : 12}>
            <div className="production-analysis-panel">
              {showQualityTrend ? <>
                <div className="production-panel-heading">
                  <strong>Shift Quality Trend ({selectedShift}, {selectedDate.format('DD MMM YYYY')})</strong>
                </div>
                <ShiftQualityTrendChart
                  changes={changes}
                  key={`quality-trend:${line}:${selectedDateString}:${selectedShift}`}
                  line={line}
                  date={selectedDateString}
                  shift={selectedShift}
                  current={isSelectedCurrentShift}
                  refreshKey={qualityRefreshKey}
                />
              </> : <>
              <div className="production-panel-heading">
                <strong>Current Shift Downtime ({selectedShift})</strong>
                <span>
                  Total:{" "}
                  <strong>
                    {fmt(selectedStopSummary?.totalDowntimeMinutes, 0)} min
                  </strong>{" "}
                  &nbsp; {Number(selectedStopSummary?.completedStops || 0)}{" "}
                  stoppages
                </span>
              </div>
              <ShiftDowntimeBarChart
                key={`stops-${line}-${selectedDateString}-${selectedShift}`}
                data={selectedStops}
                onBarClick={openDowntimeModal}
              />
              </>}
            </div>
          </Col>
          <Col xs={24} xl={quality ? 7 : 12}>
            <div className="production-analysis-panel">
              <div className="production-panel-heading">
                <strong>Shift Tile Count ({selectedShift})</strong>
                <span>
                  {/* Tiles:{" "} */}
                  <strong>{fmt(tileSeries.at(-1)?.value, 0)} tiles</strong>
                </span>
              </div>
              <ShiftTileCountChart
                changes={changes}
                key={`tiles-${line}-${selectedDateString}-${selectedShift}`}
                data={tileSeries}
                loading={analysisLoading}
              />
            </div>
          </Col>
        </Row>

        {showQualityTrend && (
          <div className="production-analysis-panel" style={{ marginTop: 12 }}>
            <div className="production-panel-heading">
              <strong>Current Shift Downtime ({selectedShift})</strong>
              <span>
                Total: <strong>{fmt(selectedStopSummary?.totalDowntimeMinutes, 0)} min</strong>
                {' '}&nbsp; {Number(selectedStopSummary?.completedStops || 0)} stoppages
              </span>
            </div>
            <ShiftDowntimeBarChart
              key={`stops-${line}-${selectedDateString}-${selectedShift}`}
              data={selectedStops}
              onBarClick={openDowntimeModal}
            />
          </div>
        )}

        <Row
          gutter={[12, 12]}
          align="top"
          className="production-bottom-row production-analysis-details-row"
        >
          <Col xs={24} xl={15}>
            <Card
              className="production-dashboard-card production-bottom-card production-stoppage-card"
              title={`Stoppage Details (${selectedShift}, ${selectedDate.format("DD MMM YYYY")})`}
            >
              <Table
                className="production-stoppage-table"
                size="small"
                rowKey={(row) => String(row._id || row.stopStart_ts)}
                columns={tableColumns}
                dataSource={selectedStops}
                pagination={false}
                onRow={(record) => ({
                  onClick: () => openDowntimeModal(record),
                  style: { cursor: "pointer" },
                })}
              />
            </Card>
          </Col>
          <Col xs={24} xl={9}>
            <Card
              className="production-dashboard-card production-bottom-card production-shift-details-card"
              title={`Shift Production Details (${selectedShift}, ${selectedDate.format("DD MMM YYYY")})`}
            >
              <div className="production-shift-total">
                <Text type="secondary">Total Production</Text>
                <div className="production-shift-total-value">
                  {fmt(selectedDetails.production, 2)} <span>m&sup2;</span>
                </div>
                <section
                  className="production-shift-code-details"
                  aria-label="Code-wise production"
                >
                  <Text strong>Code-wise Production</Text>
                  {selectedCodeProduction.length ? (
                    selectedCodeProduction.map((row, index) => (
                      <div
                        className="production-shift-code-entry"
                        key={`${row.sequence}-${row.designCode}-${row.tileSize}-${index}`}
                      >
                        <div className="production-shift-code-heading">
                          <Text strong>{row.designCode || "Unknown"}</Text>
                          <Text strong>{fmt(row.production, 2)} m²</Text>
                        </div>
                        {quality && <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", marginTop: 4 }}>
                          <Text type="secondary">First: {qualityPercent(row.firstQuality ?? row.quality)}</Text>
                          <Text type="secondary">Normal damages: {qualityPercent(row.normalDamageQuality)}</Text>
                          <Text type="secondary">Cut damages: {qualityPercent(row.cutDamageQuality)}</Text>
                          <Text type="secondary">Total out tiles: {qualityCount(row.qualityTotalTiles)}</Text>
                        </div>}
                      </div>
                    ))
                  ) : (
                    <div>
                      <Text type="secondary">
                        No code-wise production available for this shift.
                      </Text>
                    </div>
                  )}
                </section>
              </div>
              <div className="production-shift-section-title">
                Shift Overview
              </div>
              <Table
                  size="small"
                  rowKey="tileSize"
                  pagination={false}
                  dataSource={selectedSizeProduction}
                  summary={() => (
                    <Table.Summary.Row>
                      <Table.Summary.Cell index={0}><Text strong>Total</Text></Table.Summary.Cell>
                      <Table.Summary.Cell index={1} align="right"><Text strong>{fmt(selectedDetails.tileCount, 0)}</Text></Table.Summary.Cell>
                      <Table.Summary.Cell index={2} align="right"><Text strong>{fmt(selectedDetails.production, 2)}</Text></Table.Summary.Cell>
                    </Table.Summary.Row>
                  )}
                  columns={[
                    { title: "Tile Size", dataIndex: "tileSize" },
                    { title: "Tiles", dataIndex: "tileCount", align: "right", render: value => fmt(value, 0) },
                    { title: "Production (m²)", dataIndex: "production", align: "right", render: value => fmt(value, 2) },
                  ]}
                />
              {quality && <>
                <div className="production-shift-section-title">Quality</div>
                <Descriptions className="production-shift-details" layout="vertical" column={2} size="small" colon={false}>
                  <Descriptions.Item label="First Quality">{qualityPercent(selectedQualityDetails.firstQuality ?? selectedQualityDetails.quality)}</Descriptions.Item>
                  <Descriptions.Item label="Normal Damages">{qualityPercent(selectedQualityDetails.normalDamageQuality)}</Descriptions.Item>
                  <Descriptions.Item label="Cut Damages">{qualityPercent(selectedQualityDetails.cutDamageQuality)}</Descriptions.Item>
                  <Descriptions.Item label="Total out tiles">{qualityCount(selectedQualityDetails.totalQualityTiles ?? selectedQualityTotals?.totalTiles)}</Descriptions.Item>
                  <Descriptions.Item label="No of boxes">{qualityCount(selectedQualityTotals?.totalBoxes)}</Descriptions.Item>
                </Descriptions>
              </>}
              <div className="production-shift-section-title">
                Time &amp; Downtime
              </div>
              <Descriptions
                className="production-shift-details"
                layout="vertical"
                column={2}
                size="small"
                colon={false}
              >
                <Descriptions.Item label="Operating Time">
                  {fmt(selectedDetails.actualOperatingMinutes, 0)} min
                </Descriptions.Item>
                <Descriptions.Item label="Planned Downtime">
                  {fmt(
                    selectedDetails.plannedDowntimeMinutes ??
                      selectedDetails.appliedPlannedDowntime ??
                      selectedDetails.configuredPlannedDowntime,
                    1,
                  )}{" "}
                  min
                </Descriptions.Item>
                <Descriptions.Item label="Unplanned Downtime">
                  {fmt(
                    selectedDetails.unplannedDowntimeMinutes ??
                      selectedDetails.unplannedDowntime ??
                      selectedDetails.totalDowntimeMinutes,
                    1,
                  )}{" "}
                  min
                </Descriptions.Item>
                <Descriptions.Item label="Total Stops">
                  {Number(selectedDetails.completedStops || 0)}
                </Descriptions.Item>
              </Descriptions>
              <div className="production-shift-section-title">Efficiency</div>
              <Descriptions
                className="production-shift-details"
                layout="vertical"
                column={2}
                size="small"
                colon={false}
              >
                <Descriptions.Item label="Availability">
                  {fmt(selectedDetails.availability, 1)} %
                </Descriptions.Item>
                <Descriptions.Item label="Performance">
                  {fmt(selectedDetails.performance, 1)} %
                </Descriptions.Item>
                {quality && <Descriptions.Item label="Quality">
                  {qualityPercent(selectedQualityDetails.firstQuality ?? selectedQualityDetails.quality)}
                </Descriptions.Item>}
                <Descriptions.Item label={quality ? "OEE" : "OLE"}>
                  {qualityPercent(quality ? (selectedQualityDetails.oee ?? selectedQualityDetails.ole) : selectedDetails.ole)}
                </Descriptions.Item>
                {isSelectedCurrentShift ? (
                  <Descriptions.Item label="Current Speed">
                    {fmt(selectedDetails.currentSpeed, 1)} tiles/min
                  </Descriptions.Item>
                ) : null}
              </Descriptions>
            </Card>
          </Col>
        </Row>
      </Card>

      <Modal
        title="Change Production Tile Size"
        open={sizeModalOpen}
        onCancel={() => { if (!sizeSaving) setSizeModalOpen(false); }}
        onOk={() => saveProductionSize()}
        okText="Update Size"
        confirmLoading={sizeSaving}
        cancelButtonProps={{ disabled: sizeSaving }}
        okButtonProps={{ disabled: !selectedTileSize || selectedTileSize === live?.tileSize }}
        closable={!sizeSaving}
        maskClosable={!sizeSaving}
        keyboard={!sizeSaving}
        destroyOnHidden
      >
        <Descriptions size="small" column={1} bordered style={{ marginBottom: 16 }}>
          <Descriptions.Item label="Production Line">{title || line}</Descriptions.Item>
          <Descriptions.Item label="Current Tile Size">{live?.tileSize || "-"}</Descriptions.Item>
        </Descriptions>
        <div style={{ marginBottom: 6, fontWeight: 600 }}>Tile Size</div>
        <Select
          aria-label="Tile size"
          value={selectedTileSize || undefined}
          onChange={setSelectedTileSize}
          options={TILE_SIZE_OPTIONS}
          disabled={sizeSaving}
          placeholder="Select tile size"
          style={{ width: "100%" }}
        />
        <Text type="secondary" style={{ display: "block", marginTop: 8, fontSize: 12 }}>
          Updates only the tile size for this production line.
        </Text>
      </Modal>

      <Modal title={`${line} — Confirm design grade assignments`} open={Boolean(gradeReview)}
        className="production-grade-confirmation"
        onCancel={() => {
          if (gradeReviewSaving || gradeReview?.loading) return;
          if (gradeReview?.editor === 'size') setSizeModalOpen(true);
          if (gradeReview?.editor === 'design') setDesignModalOpen(true);
          setGradeReview(null);
        }}
        onOk={confirmGradeReview} okText="Assignments are correct — save change" confirmLoading={gradeReviewSaving}
        okButtonProps={{ disabled: gradeReview?.loading }} cancelButtonProps={{ disabled: gradeReviewSaving || gradeReview?.loading }}
        closable={!gradeReviewSaving && !gradeReview?.loading} maskClosable={!gradeReviewSaving && !gradeReview?.loading}>
        <Typography.Paragraph><strong>{gradeReview?.change}</strong></Typography.Paragraph>
        <Typography.Paragraph>{gradeReview?.editor === 'design' ? 'Review or change the grade assignments. They will be saved together with the design code.' : 'Confirm the current grade assignments before saving this size change.'}</Typography.Paragraph>
        {gradeReview?.loading ? <Typography.Paragraph>Loading current assignments…</Typography.Paragraph> :
          <div className="production-grade-assignment-list">{Array.from({ length: 16 }, (_, i) => (
            <div className="production-grade-assignment-row" key={i + 1}>
              <label htmlFor={`production-grade-${i + 1}`}>Grade number {i + 1}</label>
              {gradeReview?.editor === 'design' && canModifyProduction ?
              <Select id={`production-grade-${i + 1}`} aria-label={`Grade number ${i + 1}`} style={{ width: '100%', minWidth: 0 }} allowClear showSearch={!touchInput} optionFilterProp="label" placeholder="Unassigned"
                placement="bottomLeft" popupMatchSelectWidth
                disabled={gradeReviewSaving} value={gradeReview?.slots?.[i + 1] ?? undefined}
                options={(gradeReview?.catalogue || []).map(item => ({ value: item.grade, label: `${item.grade}${item.description ? ` — ${item.description}` : ''}` }))}
                onChange={value => setGradeReview(previous => ({ ...previous, slots: { ...previous.slots, [i + 1]: value || null } }))} />
              : <span>{gradeReview?.slots?.[i + 1] || 'Unassigned'}</span>}
            </div>
          ))}</div>}
      </Modal>

      <Modal
        title="Change Production Design"
        open={designModalOpen}
        onCancel={() => setDesignModalOpen(false)}
        onOk={() => saveProductionDesign()}
        okText="Update Design"
        confirmLoading={designSaving}
        destroyOnHidden
      >
        <Descriptions
          size="small"
          column={1}
          bordered
          style={{ marginBottom: 16 }}
        >
          <Descriptions.Item label="Production Line">
            {title || line}
          </Descriptions.Item>
          <Descriptions.Item label="Tile Size">
            {live?.tileSize || "-"}
          </Descriptions.Item>
        </Descriptions>

        <div style={{ marginBottom: 6, fontWeight: 600 }}>Design Code</div>
        <Select
          value={selectedDesignCode || undefined}
          onChange={setSelectedDesignCode}
          onSearch={loadDesignOptions}
          onFocus={() => loadDesignOptions("")}
          options={designOptions}
          loading={designSearching}
          showSearch
          filterOption={false}
          allowClear
          placeholder="Search and select design code"
          style={{ width: "100%" }}
          notFoundContent={
            designSearching ? "Searching..." : "No matching design codes"
          }
        />

        <Text
          type="secondary"
          style={{ display: "block", marginTop: 8, fontSize: 12 }}
        >
          Only active design codes registered for{" "}
          {live?.tileSize || "this tile size"} are shown.
        </Text>
      </Modal>

      <Modal
        title={<span>Downtime Details{isCommunicationAffected(selectedDowntime) && <CommunicationDot />}</span>}
        open={downtimeModalOpen}
        onCancel={() => setDowntimeModalOpen(false)}
        onOk={saveDowntimeReason}
        okText="Save"
        footer={!canModifyProduction ? <Button onClick={() => setDowntimeModalOpen(false)}>Close</Button> : undefined}
        confirmLoading={savingDowntime}
        destroyOnHidden
      >
        {selectedDowntime ? (
          <>
            <Descriptions
              size="small"
              column={1}
              bordered
              style={{ marginBottom: 16 }}
            >
              <Descriptions.Item label="Line">
                {selectedDowntime.line || line}
              </Descriptions.Item>
              <Descriptions.Item label="Shift">
                {selectedDowntime.shift}
              </Descriptions.Item>
              <Descriptions.Item label="Start">
                {dayjs(Number(selectedDowntime.stopStart_ts)).format(
                  "YYYY-MM-DD HH:mm:ss",
                )}
              </Descriptions.Item>
              <Descriptions.Item label="End">
                {selectedDowntime.stopStop_ts
                  ? dayjs(Number(selectedDowntime.stopStop_ts)).format(
                      "YYYY-MM-DD HH:mm:ss",
                    )
                  : "Ongoing"}
              </Descriptions.Item>
              <Descriptions.Item label="Duration">
                {fmt(selectedDowntime.durationMinutes, 1)} min
              </Descriptions.Item>
            </Descriptions>
            {!canModifyProduction ? (
              <Descriptions size="small" column={1} bordered>
                <Descriptions.Item label="Downtime Type">
                  {DOWNTIME_TYPES.find(item => item.value === (selectedDowntime.downtimeType || 'unplanned'))?.label || selectedDowntime.downtimeType}
                </Descriptions.Item>
                {selectedDowntime.downtimeType === 'planned' && <Descriptions.Item label="Planned Category">
                  {PLANNED_CATEGORIES.find(item => item.value === selectedDowntime.plannedCategory)?.label || selectedDowntime.plannedCategory || 'Not entered'}
                </Descriptions.Item>}
                <Descriptions.Item label="Downtime Code">
                  {downtimeCodes.options.find(item => item.value === selectedDowntime.downtimeCode)?.label || selectedDowntime.downtimeCode || 'Not entered'}
                </Descriptions.Item>
                <Descriptions.Item label="Machine">{selectedDowntime.machine || 'Not entered'}</Descriptions.Item>
                <Descriptions.Item label="Downtime Reason">
                  <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{selectedDowntime.reason || 'Not entered'}</div>
                </Descriptions.Item>
              </Descriptions>
            ) : <Form form={downtimeForm} layout="vertical">
              <Form.Item
                label="Downtime Type"
                name="downtimeType"
                rules={[
                  { required: true, message: "Select planned or unplanned" },
                ]}
              >
                <Select
                  options={DOWNTIME_TYPES}
                  onChange={(value) => {
                    downtimeForm.setFieldValue(
                      "plannedCategory",
                      value === "planned" ? "standard" : undefined,
                    );
                    downtimeForm.setFieldValue("downtimeCode", undefined);
                  }}
                />
              </Form.Item>
              {selectedDowntimeType === "planned" ? (
                <Form.Item
                  label="Planned Downtime Category"
                  name="plannedCategory"
                  rules={[
                    {
                      required: true,
                      message: "Select standard or additional planned downtime",
                    },
                  ]}
                >
                  <Select
                    options={PLANNED_CATEGORIES}
                    onChange={() =>
                      downtimeForm.setFieldValue("downtimeCode", undefined)
                    }
                  />
                </Form.Item>
              ) : null}
              <Form.Item
                label="Downtime Code"
                name="downtimeCode"
                extra={downtimeCodes.error ? <span>{downtimeCodes.error} <Button type="link" size="small" onClick={downtimeCodes.retry}>Retry</Button></span> : undefined}
                rules={[
                  { required: true, message: "Select a downtime code" },
                  { validator: (_, value) => !value || (!downtimeCodes.loading && !downtimeCodes.error && downtimeCodes.options.some((item) => item.value === value))
                    ? Promise.resolve() : Promise.reject(new Error("Select a code assigned to this line and downtime category.")) },
                ]}
              >
                <Select
                  showSearch
                  optionFilterProp="label"
                  options={downtimeCodes.options}
                  loading={downtimeCodes.loading}
                  disabled={downtimeCodes.loading || Boolean(downtimeCodes.error)}
                  placeholder="Select a registered downtime code"
                  notFoundContent={downtimeCodes.loading ? "Loading..." : "No downtime codes assigned for this line and category"}
                />
              </Form.Item>
              <Form.Item
                label="Machine"
                name="machine"
                rules={[
                  {
                    required: true,
                    message:
                      "Please select a machine from the registered machine list",
                  },
                ]}
              >
                <AutoComplete
                  options={machineOptions}
                  onSearch={searchMachines}
                  onFocus={() =>
                    searchMachines(downtimeForm.getFieldValue("machine") || "")
                  }
                  placeholder="Type machine name or code"
                  allowClear
                  filterOption={false}
                  notFoundContent={
                    machineSearching ? "Searching..." : "No matching machine"
                  }
                />
              </Form.Item>
              <Form.Item
                label="Downtime Reason"
                name="reason"
                rules={[
                  {
                    required: true,
                    whitespace: true,
                    message: "Please enter the downtime reason",
                  },
                ]}
              >
                <Input.TextArea rows={4} maxLength={500} showCount />
              </Form.Item>
            </Form>}
          </>
        ) : null}
      </Modal>
    </div>
  );
}
