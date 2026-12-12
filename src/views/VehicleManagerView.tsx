import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { useBackNavigationOptional } from '../context/BackNavigationContext';
import { FamilyFinanceDB } from '../types/finance';
import { collectVehicleAlerts } from '../utils/vehicleFinance';
import { VehicleDashboardTab } from '../components/vehicle/VehicleDashboardTab';
import { VehiclesFleetTab } from '../components/vehicle/VehiclesFleetTab';
import { VehicleTripsTab } from '../components/vehicle/VehicleTripsTab';
import { VehicleFuelTab } from '../components/vehicle/VehicleFuelTab';
import { VehicleMaintenanceTab } from '../components/vehicle/VehicleMaintenanceTab';
import { VehicleSchedulerTab } from '../components/vehicle/VehicleSchedulerTab';
import { VehicleCalendarTab } from '../components/vehicle/VehicleCalendarTab';
import { VehicleDocumentsTab } from '../components/vehicle/VehicleDocumentsTab';
import { VehicleReportsTab } from '../components/vehicle/VehicleReportsTab';
import {
  BarChart3,
  Bell,
  CalendarClock,
  CalendarDays,
  Car,
  CheckCircle2,
  FileText,
  Fuel,
  LayoutDashboard,
  Plus,
  Route,
  Wrench,
} from 'lucide-react';

type VehicleSubTab =
  | 'overview'
  | 'fleet'
  | 'trips'
  | 'fuel'
  | 'maintenance'
  | 'scheduler'
  | 'calendar'
  | 'documents'
  | 'reports';

const SUB_TABS: Array<{ id: VehicleSubTab; label: string; Icon: React.ComponentType<any> }> = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'fleet', label: 'Vehicles', Icon: Car },
  { id: 'trips', label: 'Daily KM & GPS', Icon: Route },
  { id: 'fuel', label: 'Fuel & Mileage', Icon: Fuel },
  { id: 'maintenance', label: 'Maintenance & Service', Icon: Wrench },
  { id: 'scheduler', label: 'Service Scheduler & Sound', Icon: CalendarClock },
  { id: 'calendar', label: 'Calendar', Icon: CalendarDays },
  { id: 'documents', label: 'Documents', Icon: FileText },
  { id: 'reports', label: 'Running Cost & Reports', Icon: BarChart3 },
];

export const VehicleManagerView: React.FC = () => {
  const { db, isRecordVisible, canSection } = useFinance();
  const backNav = useBackNavigationOptional();
  const [localSubTab, setLocalSubTab] = useState<VehicleSubTab>('overview');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('all');
  const [openAddSignal, setOpenAddSignal] = useState(0);
  const [openMakeServiceSignal, setOpenMakeServiceSignal] = useState(0);

  const subTab: VehicleSubTab =
    backNav &&
    backNav.currentTab === 'vehicles' &&
    backNav.currentSubTab &&
    SUB_TABS.some((t) => t.id === backNav.currentSubTab)
      ? (backNav.currentSubTab as VehicleSubTab)
      : backNav && backNav.currentTab === 'vehicles'
        ? 'overview'
        : localSubTab;

  const setSubTab = (next: VehicleSubTab) => {
    setLocalSubTab(next);
    if (backNav && backNav.currentTab === 'vehicles') {
      backNav.navigateToSubTab(next, 'overview');
    }
  };

  const visibleDb = useMemo<FamilyFinanceDB | null>(() => {
    if (!db) return null;
    return {
      ...db,
      vehicles: (db.vehicles || []).filter((v) => isRecordVisible(v)),
      vehicleTrips: (db.vehicleTrips || []).filter((t) => isRecordVisible(t)),
      vehicleFuelLogs: (db.vehicleFuelLogs || []).filter((f) => isRecordVisible(f)),
      vehicleMaintenanceLogs: (db.vehicleMaintenanceLogs || []).filter((m) => isRecordVisible(m)),
      vehicleServiceSchedules: (db.vehicleServiceSchedules || []).filter((s) =>
        isRecordVisible(s)
      ),
      vehicleDocuments: (db.vehicleDocuments || []).filter((d) => isRecordVisible(d)),
    };
  }, [db, isRecordVisible]);

  const vehicles = visibleDb?.vehicles || [];

  // Intelligent Vehicle Selection: auto-select sole vehicle; reset stale deleted IDs
  useEffect(() => {
    if (vehicles.length === 1) {
      if (selectedVehicleId !== vehicles[0].id) {
        setSelectedVehicleId(vehicles[0].id);
      }
    } else if (
      selectedVehicleId !== 'all' &&
      !vehicles.some((v) => v.id === selectedVehicleId)
    ) {
      setSelectedVehicleId('all');
    }
  }, [vehicles, selectedVehicleId]);

  const effectiveSelectedVehicleId =
    vehicles.length === 1
      ? vehicles[0].id
      : selectedVehicleId !== 'all' && vehicles.some((v) => v.id === selectedVehicleId)
        ? selectedVehicleId
        : 'all';

  const alerts = useMemo(() => collectVehicleAlerts(visibleDb), [visibleDb]);
  const activeAlertsCount = useMemo(
    () => alerts.filter((a) => !a.dismissed && !a.snoozed).length,
    [alerts]
  );

  if (!visibleDb) return null;

  const handleOpenAddVehicle = () => {
    setSubTab('fleet');
    setOpenAddSignal((n) => n + 1);
  };

  const handleOpenMakeService = (targetVehId?: string) => {
    if (targetVehId) {
      setSelectedVehicleId(targetVehId);
    }
    setSubTab('maintenance');
    setOpenMakeServiceSignal((n) => n + 1);
  };

  const handleNavigateSubTab = (tab: string) => {
    if (SUB_TABS.some((t) => t.id === tab)) {
      setSubTab(tab as VehicleSubTab);
    }
  };

  return (
    <div className="space-y-5" data-testid="vehicle-manager-view">
      {/* Emerald Luxury 2.0 Header Card */}
      <div className="rounded-2xl luxury-hero-emerald p-5 text-white shadow-sm border border-[#D4AF37]/35 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-white/10 border border-[#D4AF37]/40 text-[#D4AF37]">
              <Car className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold tracking-tight font-display">
                Vehicle Manager
              </h2>
              <p className="text-xs text-white/85">
                Daily KM & GPS · Full-Tank Mileage · Service Rules · Documents · Running Cost/km
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeAlertsCount > 0 && (
              <button
                type="button"
                onClick={() => setSubTab('scheduler')}
                data-testid="vehicle-alerts-pill-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-300/50 text-amber-100 text-xs font-bold transition min-h-[40px]"
              >
                <Bell className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>
                  {activeAlertsCount} Alert{activeAlertsCount > 1 ? 's' : ''} Due
                </span>
              </button>
            )}

            {canSection('vehicles', 'add') && vehicles.length > 0 && (
              <button
                type="button"
                onClick={() => handleOpenMakeService()}
                data-testid="vehicle-header-make-service-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#c49d2c] text-[#064E3B] text-xs font-extrabold shadow-xs transition min-h-[40px]"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Make Service</span>
              </button>
            )}

            {canSection('vehicles', 'add') && (
              <button
                type="button"
                onClick={handleOpenAddVehicle}
                data-testid="vehicle-header-add-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-[#064E3B] hover:bg-[#FBF9F5] text-xs font-extrabold shadow-xs transition min-h-[40px]"
              >
                <Plus className="w-4 h-4 text-[#047857]" />
                <span>Add Vehicle</span>
              </button>
            )}
          </div>
        </div>

        {/* Vehicle Context Bar: Single-vehicle auto-selection vs Multi-vehicle switcher */}
        {vehicles.length === 1 && (
          <div
            data-testid="single-vehicle-auto-banner"
            className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs text-white/90"
          >
            <span className="font-bold inline-flex items-center gap-1.5 text-[#D4AF37]">
              <span>Active Vehicle:</span>
              <span className="text-white">{vehicles[0].name}</span>
              {vehicles[0].registrationNumber && (
                <span className="text-white/75 font-semibold">
                  ({vehicles[0].registrationNumber})
                </span>
              )}
            </span>
            <span className="tabular-nums text-[11px] text-white/80">
              Odo: {Number(vehicles[0].currentOdometer || 0).toLocaleString('en-IN')} km
            </span>
          </div>
        )}

        {vehicles.length > 1 && (
          <div
            data-testid="multi-vehicle-selector-bar"
            className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10"
          >
            <button
              type="button"
              onClick={() => setSelectedVehicleId('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition min-h-[36px] ${
                effectiveSelectedVehicleId === 'all'
                  ? 'bg-white text-[#064E3B] shadow-2xs'
                  : 'bg-white/10 text-white/90 hover:bg-white/20'
              }`}
            >
              All Vehicles ({vehicles.length})
            </button>
            {vehicles.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelectedVehicleId(v.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 min-h-[36px] ${
                  effectiveSelectedVehicleId === v.id
                    ? 'bg-[#D4AF37] text-[#064E3B] shadow-2xs'
                    : 'bg-white/10 text-white/90 hover:bg-white/20'
                }`}
              >
                <span>{v.name}</span>
                {v.registrationNumber && (
                  <span className="opacity-75 text-[10px] font-semibold">
                    ({v.registrationNumber})
                  </span>
                )}
                {v.status === 'sold' && (
                  <span className="px-1.5 py-0.2 rounded bg-amber-900/40 text-amber-100 text-[10px]">
                    Sold
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Sub-Navigation Bar */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl aurora-glass-card p-2 shadow-2xs">
        {SUB_TABS.map(({ id, label, Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              data-testid={`vehicle-subtab-${id}`}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition min-h-[40px] ${
                active
                  ? 'bg-[#047857] text-white shadow-2xs'
                  : 'text-[#064E3B] hover:bg-[#F4FBF7]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-[#047857]'}`} />
              <span>{label}</span>
              {id === 'scheduler' && activeAlertsCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                    active ? 'bg-white text-[#047857]' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {activeAlertsCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Sub-View */}
      {subTab === 'overview' && (
        <VehicleDashboardTab
          db={visibleDb}
          selectedVehicleId={effectiveSelectedVehicleId}
          vehicles={vehicles}
          alerts={alerts}
          onNavigateSubTab={handleNavigateSubTab}
          onOpenAddVehicle={handleOpenAddVehicle}
          onOpenMakeService={() => handleOpenMakeService()}
        />
      )}

      {subTab === 'fleet' && (
        <VehiclesFleetTab
          vehicles={vehicles}
          openAddSignal={openAddSignal}
          onSelectVehicle={(id) => {
            setSelectedVehicleId(id);
            setSubTab('overview');
          }}
        />
      )}

      {subTab === 'trips' && (
        <VehicleTripsTab
          db={visibleDb}
          vehicles={vehicles}
          selectedVehicleId={effectiveSelectedVehicleId}
        />
      )}

      {subTab === 'fuel' && (
        <VehicleFuelTab
          db={visibleDb}
          vehicles={vehicles}
          selectedVehicleId={effectiveSelectedVehicleId}
        />
      )}

      {subTab === 'maintenance' && (
        <VehicleMaintenanceTab
          db={visibleDb}
          vehicles={vehicles}
          selectedVehicleId={effectiveSelectedVehicleId}
          openMakeServiceSignal={openMakeServiceSignal}
        />
      )}

      {subTab === 'scheduler' && (
        <VehicleSchedulerTab
          db={visibleDb}
          vehicles={vehicles}
          selectedVehicleId={effectiveSelectedVehicleId}
          onMakeServiceClick={(vid) => handleOpenMakeService(vid)}
        />
      )}

      {subTab === 'calendar' && (
        <VehicleCalendarTab
          db={visibleDb}
          vehicles={vehicles}
          selectedVehicleId={effectiveSelectedVehicleId}
        />
      )}

      {subTab === 'documents' && (
        <VehicleDocumentsTab
          db={visibleDb}
          vehicles={vehicles}
          selectedVehicleId={effectiveSelectedVehicleId}
        />
      )}

      {subTab === 'reports' && (
        <VehicleReportsTab
          db={visibleDb}
          vehicles={vehicles}
          selectedVehicleId={effectiveSelectedVehicleId}
        />
      )}
    </div>
  );
};
