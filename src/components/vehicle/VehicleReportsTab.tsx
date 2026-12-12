import React, { useMemo, useState } from 'react';
import { FamilyFinanceDB, VehicleProfile } from '../../types/finance';
import { formatINR } from '../../utils/finance';
import { getISTDateString, getISTYearMonth } from '../../utils/dateIST';
import {
  buildSafeCsvContent,
  buildExcelWorkbookXml,
  triggerTextFileDownload,
} from '../../utils/exportHelpers';
import {
  addDaysToISTDate,
  buildVehiclePeriodicReports,
  computeVehicleMileageSummary,
  computeVehicleOverviewMetrics,
  computeVehicleRunningCost,
  formatINRWithDecimals,
  getISTWeekStartDate,
  PeriodicVehicleReportRow,
  VEHICLE_TYPE_LABELS,
} from '../../utils/vehicleFinance';
import {
  BarChart3,
  CalendarDays,
  CalendarRange,
  Download,
  FileSpreadsheet,
  Printer,
  TrendingUp,
} from 'lucide-react';

interface VehicleReportsTabProps {
  db: FamilyFinanceDB;
  vehicles: VehicleProfile[];
  selectedVehicleId: string;
}

interface MiniBarChartProps {
  title: string;
  subtitle: string;
  items: Array<{ label: string; value: number; formatted: string }>;
  barColor: string;
  emptyText: string;
}

const MiniBarChart: React.FC<MiniBarChartProps> = ({
  title,
  subtitle,
  items,
  barColor,
  emptyText,
}) => {
  const maxVal = Math.max(...items.map((i) => i.value), 0);

  return (
    <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4 space-y-3">
      <div>
        <h4 className="font-extrabold text-sm text-[#173B32]">{title}</h4>
        <p className="text-[11px] text-slate-500">{subtitle}</p>
      </div>

      {items.length === 0 || maxVal <= 0 ? (
        <p className="text-xs text-slate-500 py-8 text-center bg-[#F8FAF8] rounded-xl">
          {emptyText}
        </p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const pct = Math.max(4, Math.round((item.value / maxVal) * 100));
            return (
              <div key={item.label} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#173B32] truncate">{item.label}</span>
                  <span className="font-extrabold text-[#173B32] tabular-nums shrink-0">
                    {item.formatted}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#EEF3F0] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, backgroundColor: barColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const VehicleReportsTab: React.FC<VehicleReportsTabProps> = ({
  db,
  vehicles,
  selectedVehicleId,
}) => {
  const todayIST = getISTDateString();
  const [periodMode, setPeriodMode] = useState<'all' | 'weekly' | 'monthly' | 'yearly' | 'custom'>(
    'all'
  );
  const [reportViewTab, setReportViewTab] = useState<'weekly' | 'monthly'>('weekly');
  const [selectedWeekDate, setSelectedWeekDate] = useState(todayIST);
  const [selectedMonth, setSelectedMonth] = useState(getISTYearMonth());
  const [selectedYear, setSelectedYear] = useState(getISTYearMonth().slice(0, 4));
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Running Cost Calculator Component Toggles (Purchase Price strictly excluded from Operating Cost/KM)
  const [includeFuel, setIncludeFuel] = useState(true);
  const [includeRegularMaint, setIncludeRegularMaint] = useState(true);
  const [includeEmergency, setIncludeEmergency] = useState(true);
  const [includeComponents, setIncludeComponents] = useState(true);
  const [includeDocs, setIncludeDocs] = useState(true);

  const rangeBounds = useMemo(() => {
    if (periodMode === 'weekly') {
      const start = getISTWeekStartDate(selectedWeekDate || todayIST);
      return { fromDate: start, toDate: addDaysToISTDate(start, 6) };
    }
    if (periodMode === 'monthly') {
      return { fromDate: `${selectedMonth}-01`, toDate: `${selectedMonth}-31` };
    }
    if (periodMode === 'yearly') {
      return { fromDate: `${selectedYear}-01-01`, toDate: `${selectedYear}-12-31` };
    }
    if (periodMode === 'custom') {
      return { fromDate: fromDate || undefined, toDate: toDate || undefined };
    }
    return {};
  }, [periodMode, selectedWeekDate, selectedMonth, selectedYear, fromDate, toDate, todayIST]);

  const calcOpts = useMemo(
    () => ({
      ...rangeBounds,
      include: {
        includeFuel,
        includeMaintenance: includeRegularMaint,
        includeEmergency,
        includeComponents,
        includeDocuments: includeDocs,
      },
    }),
    [rangeBounds, includeFuel, includeRegularMaint, includeEmergency, includeComponents, includeDocs]
  );

  const periodicReports = useMemo(
    () => buildVehiclePeriodicReports(db, selectedVehicleId, todayIST, rangeBounds),
    [db, selectedVehicleId, todayIST, rangeBounds]
  );

  const overview = useMemo(
    () => computeVehicleOverviewMetrics(db, vehicles, selectedVehicleId, todayIST),
    [db, vehicles, selectedVehicleId, todayIST]
  );

  // Per-vehicle comparison table (Cars vs Motorcycles/Scooters)
  const comparisonRows = useMemo(() => {
    return vehicles.map((v) => {
      const rc = computeVehicleRunningCost(v, db, calcOpts);
      const mil = computeVehicleMileageSummary(v, db.vehicleFuelLogs || [], selectedMonth);
      return { vehicle: v, rc, mil };
    });
  }, [vehicles, db, calcOpts, selectedMonth]);

  const runningSummary = useMemo(() => {
    const rows =
      selectedVehicleId === 'all'
        ? comparisonRows
        : comparisonRows.filter((r) => r.vehicle.id === selectedVehicleId);
    const out = {
      distanceKm: 0,
      fuelCost: 0,
      maintenanceCost: 0,
      emergencyCost: 0,
      componentCost: 0,
      documentCost: 0,
      totalOperatingCost: 0,
      costPerKm: null as number | null,
    };
    for (const r of rows) {
      out.distanceKm += r.rc.distanceKm;
      out.fuelCost += r.rc.fuelCost;
      out.maintenanceCost += r.rc.maintenanceCost;
      out.emergencyCost += r.rc.emergencyCost;
      out.componentCost += r.rc.componentCost;
      out.documentCost += r.rc.documentCost;
      out.totalOperatingCost += r.rc.totalOperatingCost;
    }
    out.distanceKm = Math.round(out.distanceKm * 100) / 100;
    out.totalOperatingCost = Math.round(out.totalOperatingCost * 100) / 100;
    out.costPerKm =
      out.distanceKm > 0 ? Math.round((out.totalOperatingCost / out.distanceKm) * 100) / 100 : null;
    return out;
  }, [comparisonRows, selectedVehicleId]);

  const weeklyDistanceChartItems = useMemo(
    () =>
      periodicReports.weeklyRows
        .slice(0, 6)
        .reverse()
        .map((r) => ({
          label: r.label,
          value: r.distanceKm,
          formatted: `${r.distanceKm.toLocaleString('en-IN')} km`,
        })),
    [periodicReports.weeklyRows]
  );

  const monthlyDistanceChartItems = useMemo(
    () =>
      periodicReports.monthlyRows
        .slice(0, 6)
        .reverse()
        .map((r) => ({
          label: r.label,
          value: r.distanceKm,
          formatted: `${r.distanceKm.toLocaleString('en-IN')} km`,
        })),
    [periodicReports.monthlyRows]
  );

  const monthlySpendChartItems = useMemo(
    () =>
      periodicReports.monthlyRows
        .slice(0, 6)
        .reverse()
        .map((r) => ({
          label: r.label,
          value: r.fuelSpend,
          formatted: formatINR(r.fuelSpend),
        })),
    [periodicReports.monthlyRows]
  );

  const mileageTrendPoints = useMemo(
    () => periodicReports.mileageTrend.slice(-10),
    [periodicReports.mileageTrend]
  );

  const activePeriodRows: PeriodicVehicleReportRow[] =
    reportViewTab === 'weekly' ? periodicReports.weeklyRows : periodicReports.monthlyRows;

  const handleExportCsv = () => {
    const headers = [
      'Vehicle',
      'Type',
      'Status',
      'Fuel Type',
      'Distance (km)',
      'Fuel Cost (INR)',
      'Regular Maint (INR)',
      'Emergency (INR)',
      'Components (INR)',
      'Documents/Insurance (INR)',
      'Total Operating Cost (INR)',
      'Running Cost / KM (INR)',
      'Avg Mileage',
    ];
    const rows = comparisonRows.map(({ vehicle, rc, mil }) => [
      vehicle.name,
      VEHICLE_TYPE_LABELS[vehicle.vehicleType],
      vehicle.status,
      vehicle.fuelType,
      rc.distanceKm,
      rc.fuelCost,
      rc.maintenanceCost,
      rc.emergencyCost,
      rc.componentCost,
      rc.documentCost,
      rc.totalOperatingCost,
      rc.costPerKm ?? 'N/A',
      mil.overallMeasuredMileage !== null
        ? `${mil.overallMeasuredMileage.toFixed(1)} ${mil.efficiencyLabel}`
        : 'Insufficient data',
    ]);
    const csv = buildSafeCsvContent(headers, rows);
    triggerTextFileDownload(
      csv,
      `kutumba_vehicle_report_${getISTYearMonth()}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handleExportExcel = () => {
    const xml = buildExcelWorkbookXml([
      {
        name: 'Vehicle Comparison',
        headers: [
          'Vehicle',
          'Type',
          'Status',
          'Distance (km)',
          'Fuel (INR)',
          'Maintenance (INR)',
          'Emergency (INR)',
          'Components (INR)',
          'Documents (INR)',
          'Total Operating (INR)',
          'Cost/km (INR)',
        ],
        rows: comparisonRows.map(({ vehicle, rc }) => [
          vehicle.name,
          VEHICLE_TYPE_LABELS[vehicle.vehicleType],
          vehicle.status,
          rc.distanceKm,
          rc.fuelCost,
          rc.maintenanceCost,
          rc.emergencyCost,
          rc.componentCost,
          rc.documentCost,
          rc.totalOperatingCost,
          rc.costPerKm ?? '',
        ]),
      },
      {
        name: 'Weekly & Monthly',
        headers: [
          'Period',
          'Granularity',
          'Distance (km)',
          'Fuel Units',
          'Fuel Spend (INR)',
          'Avg Fuel Price',
          'Mileage',
          'Fuel Cost/km (INR)',
        ],
        rows: [
          ...periodicReports.weeklyRows.map((w) => [
            w.label,
            'Weekly',
            w.distanceKm,
            w.fuelUnits,
            w.fuelSpend,
            w.avgFuelPrice ?? '',
            w.measuredMileage ?? 'Insufficient data',
            w.runningCostPerKm ?? '',
          ]),
          ...periodicReports.monthlyRows.map((m) => [
            m.label,
            'Monthly',
            m.distanceKm,
            m.fuelUnits,
            m.fuelSpend,
            m.avgFuelPrice ?? '',
            m.measuredMileage ?? 'Insufficient data',
            m.runningCostPerKm ?? '',
          ]),
        ],
      },
    ]);
    triggerTextFileDownload(
      xml,
      `kutumba_vehicle_report_${getISTYearMonth()}.xls`,
      'application/vnd.ms-excel'
    );
  };

  return (
    <div className="space-y-5" data-testid="vehicle-reports-tab">
      {/* Period Selector & Exports */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All Time' },
              { id: 'weekly', label: 'Weekly' },
              { id: 'monthly', label: 'Monthly' },
              { id: 'yearly', label: 'Yearly' },
              { id: 'custom', label: 'Custom Range' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setPeriodMode(p.id);
                if (p.id === 'weekly') setReportViewTab('weekly');
                if (p.id === 'monthly') setReportViewTab('monthly');
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold min-h-[36px] ${
                periodMode === p.id
                  ? 'bg-[#087F5B] text-white'
                  : 'bg-[#F8FAF8] border border-[#E3EAE5] text-[#173B32]'
              }`}
            >
              {p.label}
            </button>
          ))}

          {periodMode === 'weekly' && (
            <input
              type="date"
              value={selectedWeekDate}
              onChange={(e) => e.target.value && setSelectedWeekDate(e.target.value)}
              aria-label="Pick any date in week"
              className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
            />
          )}
          {periodMode === 'monthly' && (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
              className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
            />
          )}
          {periodMode === 'yearly' && (
            <input
              type="number"
              min="2000"
              max="2100"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-24 rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
            />
          )}
          {periodMode === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-xl border border-slate-300 px-2 py-1 text-xs"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-xl border border-slate-300 px-2 py-1 text-xs"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] hover:bg-[#EEF3F0] text-xs font-bold text-[#173B32]"
          >
            <Download className="w-3.5 h-3.5 text-[#087F5B]" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] hover:bg-[#EEF3F0] text-xs font-bold text-[#173B32]"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#087F5B]" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] hover:bg-[#EEF3F0] text-xs font-bold text-[#173B32]"
          >
            <Printer className="w-3.5 h-3.5 text-[#087F5B]" />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      {/* Quick Weekly vs Monthly Fuel & Running Cost Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">This Week</span>
          <p className="text-xl font-black text-[#087F5B] tabular-nums mt-1">
            {overview.weeklyDistanceKm.toLocaleString('en-IN')} km
          </p>
          <p className="text-xs text-slate-500 tabular-nums mt-0.5">
            Fuel spend: {formatINRWithDecimals(overview.weeklyFuelSpend)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">This Month</span>
          <p className="text-xl font-black text-[#087F5B] tabular-nums mt-1">
            {overview.monthlyDistanceKm.toLocaleString('en-IN')} km
          </p>
          <p className="text-xs text-slate-500 tabular-nums mt-0.5">
            Fuel spend: {formatINRWithDecimals(overview.monthlyFuelSpend)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Fuel Running Cost / KM
          </span>
          <p className="text-xl font-black text-[#173B32] tabular-nums mt-1">
            {overview.runningCostPerKm !== null
              ? `${formatINRWithDecimals(overview.runningCostPerKm)}/km`
              : 'Insufficient data'}
          </p>
          <p className="text-xs text-slate-500 tabular-nums mt-0.5">
            Total fuel: {formatINRWithDecimals(overview.totalFuelSpend)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4">
          <span className="text-[11px] font-bold uppercase text-slate-500">
            Confirmed Mileage
          </span>
          <p className="text-xl font-black text-[#173B32] tabular-nums mt-1">
            {overview.averageMileage !== null
              ? `${overview.averageMileage.toFixed(1)} ${overview.efficiencyLabel}`
              : 'Insufficient data'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {overview.estimatedMileage !== null && overview.averageMileage === null
              ? `Est. only: ~${overview.estimatedMileage.toFixed(1)} ${overview.efficiencyLabel}`
              : 'Full-tank to full-tank average'}
          </p>
        </div>
      </div>

      {/* Visual Charts Grid: Weekly Distance, Monthly Distance, Fuel Spend, Mileage Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <MiniBarChart
          title="Weekly Distance Travelled"
          subtitle="Recent weeks (Mon–Sun IST) from odometer & fuel timeline"
          items={weeklyDistanceChartItems}
          barColor="#087F5B"
          emptyText="No distance tracked yet for weekly comparison."
        />
        <MiniBarChart
          title="Monthly Distance Travelled"
          subtitle="Month-by-month distance totals"
          items={monthlyDistanceChartItems}
          barColor="#173B32"
          emptyText="No monthly distance recorded yet."
        />
        <MiniBarChart
          title="Monthly Fuel Expenditure"
          subtitle="Fuel & EV charging spend per month"
          items={monthlySpendChartItems}
          barColor="#D6B46A"
          emptyText="No fuel expenditure logged yet."
        />

        {/* Mileage Trend SVG Line Chart */}
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="font-extrabold text-sm text-[#173B32] flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-[#087F5B]" />
                <span>Mileage Trend ({overview.efficiencyLabel})</span>
              </h4>
              <p className="text-[11px] text-slate-500">
                Confirmed full-tank cycles only (excludes unconfirmed partial fills)
              </p>
            </div>
          </div>

          {mileageTrendPoints.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center bg-[#F8FAF8] rounded-xl">
              Insufficient data — complete at least 2 full-tank fills to plot mileage trend.
            </p>
          ) : (
            <div className="space-y-2">
              {(() => {
                const maxM = Math.max(...mileageTrendPoints.map((p) => p.mileage), 1);
                const minM = Math.min(...mileageTrendPoints.map((p) => p.mileage), 0);
                const span = Math.max(maxM - minM, 1);
                const w = 420;
                const h = 130;
                const padX = 24;
                const padY = 18;
                const coords = mileageTrendPoints.map((pt, i) => {
                  const x =
                    mileageTrendPoints.length === 1
                      ? w / 2
                      : padX + (i / (mileageTrendPoints.length - 1)) * (w - padX * 2);
                  const y = h - padY - ((pt.mileage - minM) / span) * (h - padY * 2);
                  return { x, y, pt };
                });
                const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
                return (
                  <svg
                    viewBox={`0 0 ${w} ${h}`}
                    className="w-full h-36 bg-[#F8FAF8] rounded-xl border border-[#EEF3F0]"
                    role="img"
                    aria-label="Mileage trend chart"
                  >
                    <line
                      x1={padX}
                      y1={h - padY}
                      x2={w - padX}
                      y2={h - padY}
                      stroke="#CBD5E1"
                      strokeWidth="1"
                    />
                    {coords.length > 1 && (
                      <polyline
                        fill="none"
                        stroke="#047857"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={polylinePoints}
                      />
                    )}
                    {coords.map((c, idx) => (
                      <g key={`${c.pt.date}-${idx}`}>
                        <circle cx={c.x} cy={c.y} r="4.5" fill="#0D9488" stroke="#FFFFFF" strokeWidth="1.5" />
                        <text
                          x={c.x}
                          y={Math.max(11, c.y - 8)}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="700"
                          fill="#064E3B"
                        >
                          {c.pt.mileage.toFixed(1)}
                        </text>
                      </g>
                    ))}
                  </svg>
                );
              })()}
              <div className="flex flex-wrap gap-2 text-[11px] text-slate-600 tabular-nums">
                {mileageTrendPoints.slice(-4).map((p, i) => (
                  <span key={`${p.date}-${i}`} className="bg-[#F8FAF8] px-2 py-1 rounded-md border border-[#EEF3F0]">
                    {p.date}: <strong className="text-[#087F5B]">{p.mileage.toFixed(1)} {p.efficiencyLabel}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Weekly & Monthly Breakdown Table */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EEF3F0] flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-extrabold text-sm text-[#173B32] flex items-center gap-2">
            {reportViewTab === 'weekly' ? (
              <CalendarDays className="w-4 h-4 text-[#087F5B]" />
            ) : (
              <CalendarRange className="w-4 h-4 text-[#087F5B]" />
            )}
            <span>
              {reportViewTab === 'weekly' ? 'Weekly Vehicle Report' : 'Monthly Vehicle Report'}
            </span>
          </h3>
          <div className="inline-flex rounded-xl border border-[#E3EAE5] p-0.5 bg-[#F8FAF8]">
            <button
              type="button"
              data-testid="reports-view-weekly-btn"
              onClick={() => setReportViewTab('weekly')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                reportViewTab === 'weekly' ? 'bg-[#087F5B] text-white' : 'text-slate-600'
              }`}
            >
              Weekly
            </button>
            <button
              type="button"
              data-testid="reports-view-monthly-btn"
              onClick={() => setReportViewTab('monthly')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                reportViewTab === 'monthly' ? 'bg-[#087F5B] text-white' : 'text-slate-600'
              }`}
            >
              Monthly
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F8FAF8] border-b border-[#E3EAE5] text-slate-500 uppercase">
              <tr>
                <th className="py-3 px-4">{reportViewTab === 'weekly' ? 'Week' : 'Month'}</th>
                <th className="py-3 px-3 text-right">Distance</th>
                <th className="py-3 px-3 text-right">Fuel Qty</th>
                <th className="py-3 px-3 text-right">Fuel Spend</th>
                <th className="py-3 px-3 text-right">Avg Price</th>
                <th className="py-3 px-3 text-right">Mileage</th>
                <th className="py-3 px-4 text-right">Fuel Cost / KM</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F0]">
              {activePeriodRows.map((row) => (
                <tr key={row.periodKey} className="hover:bg-[#F8FAF8]">
                  <td className="py-3 px-4 font-bold text-[#173B32] tabular-nums">{row.label}</td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    {row.distanceKm.toLocaleString('en-IN')} km
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    {row.fuelUnits.toFixed(2)} {overview.unitLabel}
                  </td>
                  <td className="py-3 px-3 text-right font-bold tabular-nums">
                    {formatINRWithDecimals(row.fuelSpend)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    {row.avgFuelPrice !== null
                      ? `${formatINRWithDecimals(row.avgFuelPrice)}/${overview.unitLabel}`
                      : '—'}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    {row.measuredMileage !== null
                      ? `${row.measuredMileage.toFixed(1)} ${overview.efficiencyLabel}`
                      : 'Insufficient data'}
                  </td>
                  <td className="py-3 px-4 text-right font-black text-[#087F5B] tabular-nums">
                    {row.runningCostPerKm !== null
                      ? `${formatINRWithDecimals(row.runningCostPerKm)}/km`
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Running Cost per KM Calculator */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm text-[#173B32] flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#087F5B]" />
              <span>All-In Operating Cost per KM Calculator</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              Formula: Total Selected Operating Cost ÷ Total Distance Driven (Vehicle purchase
              price is strictly excluded from operating cost/km).
            </p>
          </div>
          <div className="text-right">
            <span className="text-[11px] font-bold uppercase text-slate-400 block">
              Calculated Cost / KM
            </span>
            <strong className="text-2xl font-black text-[#087F5B] tabular-nums">
              {runningSummary.costPerKm !== null
                ? `${formatINRWithDecimals(runningSummary.costPerKm)} / km`
                : 'N/A (0 km)'}
            </strong>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { label: 'Fuel / EV Charge', val: includeFuel, set: setIncludeFuel },
            { label: 'Regular Maintenance', val: includeRegularMaint, set: setIncludeRegularMaint },
            { label: 'Emergency Repairs', val: includeEmergency, set: setIncludeEmergency },
            { label: 'Component Replacements', val: includeComponents, set: setIncludeComponents },
            { label: 'Document / Insurance Fees', val: includeDocs, set: setIncludeDocs },
          ].map((t) => (
            <label
              key={t.label}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] text-xs font-bold text-[#173B32] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={t.val}
                onChange={(e) => t.set(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-[#087F5B]"
              />
              <span>{t.label}</span>
            </label>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#EEF3F0]">
            <span className="text-slate-400 block">Distance</span>
            <strong className="text-sm font-black text-[#173B32] tabular-nums">
              {runningSummary.distanceKm.toLocaleString('en-IN')} km
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#EEF3F0]">
            <span className="text-slate-400 block">Fuel Spend</span>
            <strong className="text-sm font-black text-blue-700 tabular-nums">
              {formatINR(runningSummary.fuelCost)}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#EEF3F0]">
            <span className="text-slate-400 block">Maintenance</span>
            <strong className="text-sm font-black text-orange-700 tabular-nums">
              {formatINR(runningSummary.maintenanceCost)}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#EEF3F0]">
            <span className="text-slate-400 block">Emergency</span>
            <strong className="text-sm font-black text-red-700 tabular-nums">
              {formatINR(runningSummary.emergencyCost)}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-[#F8FAF8] border border-[#EEF3F0]">
            <span className="text-slate-400 block">Components</span>
            <strong className="text-sm font-black text-amber-800 tabular-nums">
              {formatINR(runningSummary.componentCost)}
            </strong>
          </div>
          <div className="p-3 rounded-xl bg-[#EEF3F0] border border-[#087F5B]/30">
            <span className="text-slate-500 block">Total Operating</span>
            <strong className="text-sm font-black text-[#087F5B] tabular-nums">
              {formatINR(runningSummary.totalOperatingCost)}
            </strong>
          </div>
        </div>
      </div>

      {/* Vehicle Comparison Table (Bikes vs Cars) */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EEF3F0]">
          <h3 className="font-extrabold text-sm text-[#173B32]">
            Vehicle Comparison (Motorcycles / Scooters vs Cars)
          </h3>
        </div>
        {comparisonRows.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            Add vehicles to compare mileage and running cost per kilometre side by side.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F8FAF8] border-b border-[#E3EAE5] text-slate-500 uppercase">
                <tr>
                  <th className="py-3 px-4">Vehicle</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3 text-right">Distance</th>
                  <th className="py-3 px-3 text-right">Avg Mileage</th>
                  <th className="py-3 px-3 text-right">Fuel</th>
                  <th className="py-3 px-3 text-right">Maint &amp; Repairs</th>
                  <th className="py-3 px-3 text-right">Docs / Ins</th>
                  <th className="py-3 px-3 text-right">Total Op Spend</th>
                  <th className="py-3 px-4 text-right">Cost / KM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF3F0]">
                {comparisonRows.map(({ vehicle, rc, mil }) => (
                  <tr key={vehicle.id} className="hover:bg-[#F8FAF8]">
                    <td className="py-3 px-4 font-extrabold text-[#173B32]">
                      {vehicle.name}
                      {vehicle.status === 'sold' && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                          Sold
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-600">
                      {VEHICLE_TYPE_LABELS[vehicle.vehicleType]}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {rc.distanceKm.toLocaleString('en-IN')} km
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {mil.overallMeasuredMileage !== null
                        ? `${mil.overallMeasuredMileage.toFixed(1)} ${mil.efficiencyLabel}`
                        : 'Insufficient data'}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">{formatINR(rc.fuelCost)}</td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {formatINR(rc.maintenanceCost + rc.emergencyCost + rc.componentCost)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      {formatINR(rc.documentCost)}
                    </td>
                    <td className="py-3 px-3 text-right font-bold tabular-nums">
                      {formatINR(rc.totalOperatingCost)}
                    </td>
                    <td className="py-3 px-4 text-right font-black text-[#087F5B] tabular-nums">
                      {rc.costPerKm !== null ? `${formatINRWithDecimals(rc.costPerKm)}/km` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
