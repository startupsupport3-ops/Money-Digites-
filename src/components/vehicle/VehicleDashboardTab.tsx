import React, { useMemo } from 'react';
import { FamilyFinanceDB, VehicleProfile } from '../../types/finance';
import { formatINR } from '../../utils/finance';
import { getISTDateString, getISTYearMonth } from '../../utils/dateIST';
import {
  VehicleAlertItem,
  computeVehicleMileageSummary,
  computeVehicleOverviewMetrics,
  computeVehicleRunningCost,
  formatINRWithDecimals,
  VEHICLE_TYPE_LABELS,
  VEHICLE_FUEL_LABELS,
} from '../../utils/vehicleFinance';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CalendarRange,
  Car,
  FileWarning,
  Fuel,
  Gauge,
  IndianRupee,
  Plus,
  Route,
  TrendingUp,
  Wrench,
} from 'lucide-react';

interface VehicleDashboardTabProps {
  db: FamilyFinanceDB;
  selectedVehicleId: string;
  vehicles: VehicleProfile[];
  alerts: VehicleAlertItem[];
  onNavigateSubTab: (tab: string) => void;
  onOpenAddVehicle: () => void;
  onOpenMakeService: () => void;
}

export const VehicleDashboardTab: React.FC<VehicleDashboardTabProps> = ({
  db,
  selectedVehicleId,
  vehicles,
  alerts,
  onNavigateSubTab,
  onOpenAddVehicle,
  onOpenMakeService,
}) => {
  const monthKey = getISTYearMonth();
  const todayIST = getISTDateString();
  const selectedVehicle = vehicles.find((v) => v.id === selectedVehicleId) || null;
  const activeVehicles = vehicles.filter((v) => v.status === 'active');

  const activeAlerts = useMemo(
    () =>
      alerts.filter(
        (a) =>
          !a.dismissed &&
          !a.snoozed &&
          (selectedVehicleId === 'all' || a.vehicleId === selectedVehicleId)
      ),
    [alerts, selectedVehicleId]
  );

  const overview = useMemo(
    () => computeVehicleOverviewMetrics(db, vehicles, selectedVehicleId, todayIST),
    [db, vehicles, selectedVehicleId, todayIST]
  );

  const targetScopeVehicles = useMemo(
    () => (selectedVehicle ? [selectedVehicle] : vehicles),
    [selectedVehicle, vehicles]
  );

  const allInRunningCost = useMemo(() => {
    let totalOperatingCost = 0;
    for (const v of targetScopeVehicles) {
      const r = computeVehicleRunningCost(v, db);
      totalOperatingCost += r.totalOperatingCost;
    }
    return Math.round(totalOperatingCost * 100) / 100;
  }, [targetScopeVehicles, db]);

  const selectedMileage = useMemo(() => {
    if (!selectedVehicle) return null;
    return computeVehicleMileageSummary(selectedVehicle, db.vehicleFuelLogs || [], monthKey);
  }, [selectedVehicle, db.vehicleFuelLogs, monthKey]);

  const recentFeed = useMemo(() => {
    const items: Array<{
      id: string;
      date: string;
      kind: 'trip' | 'fuel' | 'maint';
      title: string;
      subtitle: string;
      amount?: number;
    }> = [];

    const vehMap = new Map(vehicles.map((v) => [v.id, v]));
    const filterVeh = (vid: string) => selectedVehicleId === 'all' || vid === selectedVehicleId;

    for (const t of db.vehicleTrips || []) {
      if (!filterVeh(t.vehicleId)) continue;
      items.push({
        id: `t-${t.id}`,
        date: t.date,
        kind: 'trip',
        title: `${vehMap.get(t.vehicleId)?.name || 'Vehicle'} • +${t.distanceKm} km`,
        subtitle:
          typeof t.endOdometer === 'number'
            ? `Odometer: ${t.endOdometer.toLocaleString('en-IN')} km • ${t.purpose}`
            : `Purpose: ${t.purpose} (${t.entryMethod})`,
      });
    }
    for (const f of db.vehicleFuelLogs || []) {
      if (!filterVeh(f.vehicleId)) continue;
      items.push({
        id: `f-${f.id}`,
        date: f.date,
        kind: 'fuel',
        title: `${vehMap.get(f.vehicleId)?.name || 'Vehicle'} • ${f.quantity} ${
          f.fuelType === 'electric' ? 'kWh' : 'L'
        }`,
        subtitle: `${f.stationName || 'Fuel Entry'} • Odo ${Number(f.odometer).toLocaleString('en-IN')} km`,
        amount: f.totalAmount,
      });
    }
    for (const m of db.vehicleMaintenanceLogs || []) {
      if (!filterVeh(m.vehicleId)) continue;
      items.push({
        id: `m-${m.id}`,
        date: m.date,
        kind: 'maint',
        title: `${vehMap.get(m.vehicleId)?.name || 'Vehicle'} • ${
          m.categories.join(', ') || 'Service'
        }`,
        subtitle: `${m.workshopName || 'Workshop'} • Odo ${Number(m.odometer).toLocaleString('en-IN')} km`,
        amount: m.totalCost,
      });
    }
    return items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  }, [db, vehicles, selectedVehicleId]);

  if (vehicles.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[#D6B46A] bg-white p-8 text-center space-y-4">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-[#EEF3F0] text-[#087F5B] flex items-center justify-center">
          <Car className="w-7 h-7" />
        </div>
        <div className="max-w-md mx-auto space-y-1.5">
          <h3 className="text-lg font-extrabold text-[#173B32] font-display">
            Add Your First Family Vehicle
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Track motorcycles, scooters, cars, or EVs — daily odometer distance, automatic
            full-tank mileage, fuel expenses synced with bank/cash balances, service reminders,
            and weekly/monthly running cost reports.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAddVehicle}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#087F5B] hover:bg-[#06684A] text-white text-sm font-bold shadow-xs transition min-h-[44px]"
        >
          <Plus className="w-4 h-4" />
          <span>Add Vehicle</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="vehicle-overview-dashboard">
      {/* Selected Scope Banner */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-[#173B32]">
          <Car className="w-4 h-4 text-[#087F5B] shrink-0" />
          <span className="font-extrabold">
            {selectedVehicle ? selectedVehicle.name : `All Vehicles (${vehicles.length})`}
          </span>
          {selectedVehicle ? (
            <span className="text-slate-500">
              {VEHICLE_TYPE_LABELS[selectedVehicle.vehicleType]} •{' '}
              {VEHICLE_FUEL_LABELS[selectedVehicle.fuelType]}
              {selectedVehicle.registrationNumber
                ? ` • ${selectedVehicle.registrationNumber}`
                : ''}
            </span>
          ) : (
            <span className="text-slate-500">
              {activeVehicles.length} active •{' '}
              {vehicles.filter((v) => v.status === 'sold').length} sold
            </span>
          )}
        </div>
        <span className="text-[11px] font-semibold text-slate-500">
          All-in vehicle spend (incl. maint &amp; docs):{' '}
          <strong className="text-[#173B32] tabular-nums">{formatINR(allInRunningCost)}</strong>
        </span>
      </div>

      {/* 8 Live Overview Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* 1. Average Mileage */}
        <div
          data-testid="overview-card-mileage"
          className="rounded-2xl border border-[#E3EAE5] bg-white p-4 shadow-2xs space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-bold uppercase tracking-wider">Average Mileage</span>
            <Fuel className="w-4 h-4 text-[#087F5B]" />
          </div>
          <p className="text-2xl font-black text-[#087F5B] tabular-nums">
            {overview.averageMileage !== null
              ? `${overview.averageMileage.toFixed(1)} ${overview.efficiencyLabel}`
              : 'Insufficient data'}
          </p>
          <p className="text-xs text-slate-500">
            {overview.averageMileage !== null
              ? selectedMileage?.lastRecordedMileage !== null &&
                selectedMileage?.lastRecordedMileage !== undefined
                ? `Latest tank: ${selectedMileage.lastRecordedMileage.toFixed(1)} ${selectedMileage.efficiencyLabel}`
                : 'Confirmed full-tank to full-tank'
              : overview.estimatedMileage !== null
                ? `Est. only (unconfirmed): ~${overview.estimatedMileage.toFixed(1)} ${overview.efficiencyLabel}`
                : 'Needs 2 full-tank refills'}
          </p>
        </div>

        {/* 2. Total Distance Travelled */}
        <div
          data-testid="overview-card-total-distance"
          className="rounded-2xl border border-[#E3EAE5] bg-white p-4 shadow-2xs space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-bold uppercase tracking-wider">Total Distance</span>
            <Route className="w-4 h-4 text-[#087F5B]" />
          </div>
          <p className="text-2xl font-black text-[#173B32] tabular-nums">
            {overview.totalDistanceKm.toLocaleString('en-IN')} km
          </p>
          <p className="text-xs text-slate-500">Tracked from odometer &amp; fuel timeline</p>
        </div>

        {/* 3. Running Cost / KM */}
        <div
          data-testid="overview-card-running-cost"
          className="rounded-2xl border border-[#E3EAE5] bg-white p-4 shadow-2xs space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-bold uppercase tracking-wider">Running Cost / KM</span>
            <TrendingUp className="w-4 h-4 text-amber-700" />
          </div>
          <p className="text-2xl font-black text-[#173B32] tabular-nums">
            {overview.runningCostPerKm !== null
              ? `${formatINRWithDecimals(overview.runningCostPerKm)}/km`
              : 'Insufficient data'}
          </p>
          <p className="text-xs text-slate-500">Fuel spend ÷ distance travelled</p>
        </div>

        {/* 4. Current Odometer Reading */}
        <div
          data-testid="overview-card-odometer"
          className="rounded-2xl border border-[#E3EAE5] bg-white p-4 shadow-2xs space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-bold uppercase tracking-wider">
              {selectedVehicle ? 'Current Odometer' : 'Combined Odometer'}
            </span>
            <Gauge className="w-4 h-4 text-[#087F5B]" />
          </div>
          <p className="text-2xl font-black text-[#173B32] tabular-nums">
            {overview.currentOdometer.toLocaleString('en-IN')} km
          </p>
          <p className="text-xs text-slate-500">
            {selectedVehicle
              ? `Start: ${Number(selectedVehicle.initialOdometer || 0).toLocaleString('en-IN')} km`
              : `Across ${vehicles.length} vehicle(s)`}
          </p>
        </div>

        {/* 5. Total Fuel Expenditure */}
        <div
          data-testid="overview-card-total-fuel-spend"
          className="rounded-2xl border border-[#E3EAE5] bg-white p-4 shadow-2xs space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-bold uppercase tracking-wider">Total Fuel Spend</span>
            <IndianRupee className="w-4 h-4 text-[#087F5B]" />
          </div>
          <p className="text-2xl font-black text-[#173B32] tabular-nums">
            {formatINRWithDecimals(overview.totalFuelSpend)}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            {overview.totalFuelUnits.toFixed(2)} {overview.unitLabel} • Month:{' '}
            {formatINR(overview.monthlyFuelSpend)}
          </p>
        </div>

        {/* 6. Average Fuel Price / L */}
        <div
          data-testid="overview-card-avg-price"
          className="rounded-2xl border border-[#E3EAE5] bg-white p-4 shadow-2xs space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-bold uppercase tracking-wider">
              Avg Fuel Price / {overview.unitLabel}
            </span>
            <Fuel className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-black text-[#173B32] tabular-nums">
            {overview.averageFuelPrice !== null
              ? `${formatINRWithDecimals(overview.averageFuelPrice)}/${overview.unitLabel}`
              : '—'}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            Week fuel spend: {formatINR(overview.weeklyFuelSpend)}
          </p>
        </div>

        {/* 7. Weekly Distance Travelled */}
        <div
          data-testid="overview-card-weekly-distance"
          className="rounded-2xl border border-[#E3EAE5] bg-white p-4 shadow-2xs space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-bold uppercase tracking-wider">Weekly Distance</span>
            <CalendarDays className="w-4 h-4 text-[#087F5B]" />
          </div>
          <p className="text-2xl font-black text-[#087F5B] tabular-nums">
            {overview.weeklyDistanceKm.toLocaleString('en-IN')} km
          </p>
          <p className="text-xs text-slate-500">Current week (Mon–Sun IST)</p>
        </div>

        {/* 8. Monthly Distance Travelled */}
        <div
          data-testid="overview-card-monthly-distance"
          className="rounded-2xl border border-[#E3EAE5] bg-white p-4 shadow-2xs space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-bold uppercase tracking-wider">Monthly Distance</span>
            <CalendarRange className="w-4 h-4 text-[#087F5B]" />
          </div>
          <p className="text-2xl font-black text-[#087F5B] tabular-nums">
            {overview.monthlyDistanceKm.toLocaleString('en-IN')} km
          </p>
          <p className="text-xs text-slate-500">Month ({monthKey}) running total</p>
        </div>
      </div>

      {/* Quick Action Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => onNavigateSubTab('fuel')}
          className="flex items-center gap-2 p-3 rounded-xl border border-[#087F5B]/40 bg-[#EEF3F0] hover:bg-[#E1ECE7] text-xs font-bold text-[#087F5B] transition min-h-[44px]"
        >
          <Fuel className="w-4 h-4 text-[#087F5B] shrink-0" />
          <span>Add Fuel / Charge</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateSubTab('trips')}
          className="flex items-center gap-2 p-3 rounded-xl border border-[#E3EAE5] bg-white hover:border-[#087F5B] hover:bg-[#EEF3F0]/50 text-xs font-bold text-[#173B32] transition min-h-[44px]"
        >
          <Route className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>Log Daily Odometer</span>
        </button>
        <button
          type="button"
          onClick={onOpenMakeService}
          className="flex items-center gap-2 p-3 rounded-xl border border-[#E3EAE5] bg-white hover:border-[#087F5B] hover:bg-[#EEF3F0]/50 text-xs font-bold text-[#173B32] transition min-h-[44px]"
        >
          <Wrench className="w-4 h-4 text-[#087F5B] shrink-0" />
          <span>Make Service</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateSubTab('reports')}
          className="flex items-center gap-2 p-3 rounded-xl border border-[#E3EAE5] bg-white hover:border-[#087F5B] hover:bg-[#EEF3F0]/50 text-xs font-bold text-[#173B32] transition min-h-[44px]"
        >
          <FileWarning className="w-4 h-4 text-purple-600 shrink-0" />
          <span>Weekly &amp; Monthly Reports</span>
        </button>
      </div>

      {/* Active Alerts & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-[#173B32] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>Service &amp; Document Alerts ({activeAlerts.length})</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigateSubTab('scheduler')}
              className="text-xs font-bold text-[#087F5B] hover:underline flex items-center gap-1"
            >
              <span>Manage Alerts</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {activeAlerts.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center bg-[#F8FAF8] rounded-xl">
              All scheduled services and documents are healthy as of {todayIST}.
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {activeAlerts.slice(0, 6).map((alert) => (
                <div
                  key={alert.id}
                  className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                    alert.severity === 'danger'
                      ? 'border-red-200 bg-red-50/60'
                      : alert.severity === 'warning'
                        ? 'border-amber-200 bg-amber-50/60'
                        : 'border-slate-200 bg-[#F8FAF8]'
                  }`}
                >
                  <div>
                    <p className="font-bold text-[#173B32]">{alert.title}</p>
                    <p className="text-slate-600 mt-0.5">{alert.message}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase shrink-0 ${
                      alert.severity === 'danger'
                        ? 'bg-red-100 text-red-700'
                        : alert.severity === 'warning'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-sky-100 text-sky-800'
                    }`}
                  >
                    {alert.statusLabel}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-[#173B32]">Recent Vehicle Activity</h3>
            <button
              type="button"
              onClick={() => onNavigateSubTab('reports')}
              className="text-xs font-bold text-[#087F5B] hover:underline flex items-center gap-1"
            >
              <span>Cost Reports</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {recentFeed.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center bg-[#F8FAF8] rounded-xl">
              No odometer logs, fuel fills, or maintenance logs recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-[#EEF3F0] max-h-64 overflow-y-auto">
              {recentFeed.map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[#173B32] truncate">{item.title}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {item.date} • {item.subtitle}
                    </p>
                  </div>
                  {typeof item.amount === 'number' && (
                    <span className="font-black text-[#173B32] tabular-nums shrink-0">
                      {formatINR(item.amount)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
