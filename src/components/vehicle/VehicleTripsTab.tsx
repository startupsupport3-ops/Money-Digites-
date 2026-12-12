import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFinance } from '../../context/FinanceContext';
import {
  FamilyFinanceDB,
  VehicleProfile,
  VehicleTripPurpose,
  VehicleTripRecord,
} from '../../types/finance';
import {
  formatISTDateLabel,
  getISTDateString,
  getISTTimeString,
} from '../../utils/dateIST';
import {
  computeVehicleOdometerTimeline,
  extractVehicleTripTime,
  findPreviousOdometerReading,
  haversineDistanceKm,
  VEHICLE_TRIP_PURPOSES,
} from '../../utils/vehicleFinance';
import { AdminDeleteModal, DeleteTargetInfo } from '../AdminDeleteModal';
import { VehicleAttachmentInput, VehicleAttachmentViewerButton } from './VehicleMediaBadge';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Fuel,
  Gauge,
  MapPin,
  Navigation,
  Play,
  Plus,
  RotateCcw,
  Route,
  Square,
  Trash2,
  X,
} from 'lucide-react';

interface VehicleTripsTabProps {
  db: FamilyFinanceDB;
  vehicles: VehicleProfile[];
  selectedVehicleId: string;
}

export const VehicleTripsTab: React.FC<VehicleTripsTabProps> = ({
  db,
  vehicles,
  selectedVehicleId,
}) => {
  const { saveVehicleTrip, deleteVehicleTrip, undoLastAction, canSection } = useFinance();
  const activeVehicles = vehicles.filter((v) => v.status !== 'sold');
  const defaultVehicleId =
    selectedVehicleId !== 'all'
      ? selectedVehicleId
      : activeVehicles[0]?.id || vehicles[0]?.id || '';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState(defaultVehicleId);
  const [date, setDate] = useState(() => getISTDateString());
  const [time, setTime] = useState(() => getISTTimeString());
  const [entryMethod, setEntryMethod] = useState<'odometer' | 'direct_km'>('odometer');
  const [newOdo, setNewOdo] = useState('');
  const [directKm, setDirectKm] = useState('');
  const [addToCurrentOdo, setAddToCurrentOdo] = useState(true);
  const [purpose, setPurpose] = useState<VehicleTripPurpose>('personal');
  const [odometerPhotoUrl, setOdometerPhotoUrl] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saveBanner, setSaveBanner] = useState<{ message: string; canUndo: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  // Optional GPS Tracking State (Strictly Opt-In on Explicit Start Click)
  const [gpsEnabledConsent, setGpsEnabledConsent] = useState(false);
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsStartedAt, setGpsStartedAt] = useState<number | null>(null);
  const [gpsElapsedSec, setGpsElapsedSec] = useState(0);
  const [gpsDistanceKm, setGpsDistanceKm] = useState(0);
  const [gpsPoints, setGpsPoints] = useState<Array<{ lat: number; lng: number }>>([]);
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const currentVehicle = vehicles.find((v) => v.id === vehicleId) || vehicles[0] || null;
  const todayIST = getISTDateString();

  useEffect(() => {
    if (selectedVehicleId !== 'all') {
      setVehicleId(selectedVehicleId);
    } else if (!vehicleId && defaultVehicleId) {
      setVehicleId(defaultVehicleId);
    }
  }, [selectedVehicleId, defaultVehicleId, vehicleId]);

  useEffect(() => {
    if (!gpsActive || !gpsStartedAt) return;
    const timer = window.setInterval(() => {
      setGpsElapsedSec(Math.floor((Date.now() - gpsStartedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [gpsActive, gpsStartedAt]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  // Previous chronological reading preceding selected (date, time) across odometer & fuel logs
  const prevChronoReading = useMemo(() => {
    if (!currentVehicle) return null;
    return findPreviousOdometerReading(
      currentVehicle,
      db.vehicleTrips || [],
      db.vehicleFuelLogs || [],
      date || todayIST,
      time || '23:59',
      editingId || undefined
    );
  }, [currentVehicle, db.vehicleTrips, db.vehicleFuelLogs, date, time, editingId, todayIST]);

  const parsedNewOdo = newOdo === '' ? NaN : Number(newOdo);
  const isLowerThanPrevious =
    entryMethod === 'odometer' &&
    prevChronoReading !== null &&
    Number.isFinite(parsedNewOdo) &&
    parsedNewOdo < prevChronoReading.odometer;
  const isDuplicateReading =
    entryMethod === 'odometer' &&
    prevChronoReading !== null &&
    Number.isFinite(parsedNewOdo) &&
    parsedNewOdo === prevChronoReading.odometer;
  const autoComputedDeltaKm =
    entryMethod === 'odometer' &&
    prevChronoReading !== null &&
    Number.isFinite(parsedNewOdo) &&
    parsedNewOdo >= prevChronoReading.odometer
      ? Math.round((parsedNewOdo - prevChronoReading.odometer) * 100) / 100
      : null;

  const stopGpsWatch = () => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  };

  const handleStartGpsTrip = () => {
    setFormError(null);
    if (!currentVehicle) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatusMsg('GPS location is not supported in this browser. Use Odometer or Direct KM.');
      return;
    }
    setGpsStatusMsg('Requesting GPS permission...');
    setGpsDistanceKm(0);
    setGpsPoints([]);
    setGpsElapsedSec(0);
    setGpsStartedAt(Date.now());
    setGpsActive(true);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const pt = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setGpsPoints((prev) => {
          if (prev.length > 0) {
            const last = prev[prev.length - 1];
            const seg = haversineDistanceKm(last.lat, last.lng, pt.lat, pt.lng);
            if (seg >= 0.01 && seg < 50) {
              setGpsDistanceKm((d) => Math.round((d + seg) * 100) / 100);
            }
          }
          return [...prev, pt];
        });
        setGpsStatusMsg(`Live GPS active • ${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`);
      },
      (err) => {
        setGpsStatusMsg(
          err.code === 1
            ? 'GPS permission declined. You can continue using Odometer or Direct KM.'
            : `GPS unavailable (${err.message}). Manual KM tracking remains active.`
        );
        stopGpsWatch();
        setGpsActive(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  };

  const handleStopAndSaveGpsTrip = async () => {
    stopGpsWatch();
    setGpsActive(false);
    if (!currentVehicle || savingRef.current) return;
    const durationMins = Math.max(1, Math.round(gpsElapsedSec / 60));
    const startPt = gpsPoints[0];
    const endPt = gpsPoints[gpsPoints.length - 1];
    const finalDist = Math.max(0, Math.round(gpsDistanceKm * 100) / 100);

    savingRef.current = true;
    setSaving(true);
    try {
      const ok = await saveVehicleTrip({
        vehicleId: currentVehicle.id,
        date: getISTDateString(),
        time: getISTTimeString(),
        entryMethod: 'gps',
        distanceKm: finalDist,
        addToCurrentOdometer: addToCurrentOdo,
        purpose,
        gpsDurationMinutes: durationMins,
        gpsStartLat: startPt?.lat,
        gpsStartLng: startPt?.lng,
        gpsEndLat: endPt?.lat,
        gpsEndLng: endPt?.lng,
        gpsRouteSummary: `${gpsPoints.length} GPS checkpoints • ${durationMins} min`,
        notes: notes.trim() || 'GPS recorded trip',
      });
      if (ok) {
        setGpsStatusMsg(`Saved GPS trip: ${finalDist} km (${durationMins} min)`);
        setGpsPoints([]);
        setGpsDistanceKm(0);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleEditTrip = (t: VehicleTripRecord) => {
    setFormError(null);
    setSaveBanner(null);
    setEditingId(t.id);
    setVehicleId(t.vehicleId);
    setDate(t.date);
    setTime(extractVehicleTripTime(t) === '00:00' ? getISTTimeString() : extractVehicleTripTime(t));
    setPurpose(t.purpose);
    setOdometerPhotoUrl(t.odometerPhotoUrl);
    setNotes(t.notes || '');
    if (t.entryMethod === 'odometer' || typeof t.endOdometer === 'number') {
      setEntryMethod('odometer');
      setNewOdo(String(t.endOdometer ?? ''));
      setDirectKm('');
    } else {
      setEntryMethod('direct_km');
      setDirectKm(String(t.distanceKm ?? ''));
      setNewOdo('');
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setDate(getISTDateString());
    setTime(getISTTimeString());
    setNewOdo('');
    setDirectKm('');
    setOdometerPhotoUrl(undefined);
    setNotes('');
    setFormError(null);
  };

  const handleSaveManualTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaveBanner(null);
    if (!currentVehicle || savingRef.current) return;

    if (entryMethod === 'odometer') {
      if (newOdo === '' || !Number.isFinite(parsedNewOdo) || parsedNewOdo < 0) {
        setFormError('Please enter a valid odometer reading (0 or higher).');
        return;
      }
      const baseline = prevChronoReading?.odometer ?? Number(currentVehicle.initialOdometer || 0);
      if (parsedNewOdo < baseline) {
        setFormError(
          `Entered odometer reading (${parsedNewOdo.toLocaleString('en-IN')} km) is lower than the previous chronological reading (${baseline.toLocaleString('en-IN')} km from ${prevChronoReading?.date || 'initial'}). Edit the previous entry or check your reading before saving.`
        );
        return;
      }
    } else {
      const km = Number(directKm);
      if (!Number.isFinite(km) || km <= 0) {
        setFormError('Please enter a positive trip distance in km.');
        return;
      }
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const wasEditing = Boolean(editingId);
      const baseline = prevChronoReading?.odometer ?? Number(currentVehicle.initialOdometer || 0);
      const ok = await saveVehicleTrip({
        id: editingId || undefined,
        vehicleId: currentVehicle.id,
        date: date || getISTDateString(),
        time: time || getISTTimeString(),
        entryMethod,
        startOdometer: entryMethod === 'odometer' ? baseline : undefined,
        endOdometer: entryMethod === 'odometer' ? parsedNewOdo : undefined,
        distanceKm:
          entryMethod === 'odometer'
            ? Math.max(0, Math.round((parsedNewOdo - baseline) * 100) / 100)
            : Number(directKm),
        addToCurrentOdometer: entryMethod === 'direct_km' ? addToCurrentOdo : undefined,
        allowOdometerDecrease: wasEditing,
        allowHistoricalBackfill: true,
        purpose,
        odometerPhotoUrl,
        notes: notes.trim(),
      });
      if (ok) {
        const loggedDist =
          entryMethod === 'odometer'
            ? Math.max(0, Math.round((parsedNewOdo - baseline) * 100) / 100)
            : Number(directKm);
        setSaveBanner({
          message:
            entryMethod === 'odometer'
              ? `${wasEditing ? 'Updated' : 'Saved'} odometer reading ${parsedNewOdo.toLocaleString('en-IN')} km (+${loggedDist} km) for ${currentVehicle.name}.`
              : `${wasEditing ? 'Updated' : 'Saved'} ${loggedDist} km trip for ${currentVehicle.name}.`,
          canUndo: true,
        });
        resetForm();
      } else {
        setFormError('Unable to save odometer record. Verify date, time, and reading.');
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleQuickUndo = async () => {
    const res = await undoLastAction();
    if (res.success) {
      setSaveBanner({
        message: 'Reverted last odometer / trip entry.',
        canUndo: false,
      });
    } else if (res.error) {
      setFormError(res.error);
    }
  };

  // Unified chronological odometer timeline across selected vehicle(s)
  const timelineSummary = useMemo(() => {
    const scopeVehicles =
      selectedVehicleId === 'all'
        ? vehicles
        : vehicles.filter((v) => v.id === selectedVehicleId);

    let totalDistanceKm = 0;
    let weeklyDistanceKm = 0;
    let monthlyDistanceKm = 0;
    const allCheckpoints: Array<{
      id: string;
      sourceId: string;
      vehicleId: string;
      vehicleName: string;
      date: string;
      time: string;
      odometer: number;
      previousOdometer: number;
      distanceDeltaKm: number;
      source: 'odometer_log' | 'fuel' | 'direct_km';
      isDuplicateReading: boolean;
      notes?: string;
    }> = [];
    const dailyMap = new Map<string, { date: string; km: number; count: number }>();

    for (const v of scopeVehicles) {
      const res = computeVehicleOdometerTimeline(
        v,
        db.vehicleTrips || [],
        db.vehicleFuelLogs || [],
        todayIST
      );
      totalDistanceKm += res.totalDistanceKm;
      weeklyDistanceKm += res.weeklyDistanceKm;
      monthlyDistanceKm += res.monthlyDistanceKm;

      for (const cp of res.checkpoints) {
        allCheckpoints.push({ ...cp, vehicleName: v.name });
      }
      for (const d of res.dailyDistances) {
        const cur = dailyMap.get(d.date) || { date: d.date, km: 0, count: 0 };
        cur.km = Math.round((cur.km + d.totalKm) * 100) / 100;
        cur.count += d.readingCount;
        dailyMap.set(d.date, cur);
      }
    }

    allCheckpoints.sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.time.localeCompare(a.time) ||
        b.odometer - a.odometer
    );

    const dailyTotals = Array.from(dailyMap.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 10);

    return {
      totalDistanceKm: Math.round(totalDistanceKm * 100) / 100,
      weeklyDistanceKm: Math.round(weeklyDistanceKm * 100) / 100,
      monthlyDistanceKm: Math.round(monthlyDistanceKm * 100) / 100,
      checkpoints: allCheckpoints,
      dailyTotals,
    };
  }, [vehicles, selectedVehicleId, db.vehicleTrips, db.vehicleFuelLogs, todayIST]);

  const trips = useMemo(() => {
    return (db.vehicleTrips || [])
      .filter((t) => selectedVehicleId === 'all' || t.vehicleId === selectedVehicleId)
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          extractVehicleTripTime(b).localeCompare(extractVehicleTripTime(a))
      );
  }, [db.vehicleTrips, selectedVehicleId]);

  const vehMap = new Map(vehicles.map((v) => [v.id, v]));

  return (
    <div className="space-y-5">
      {/* Distance KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4">
          <p className="text-xs font-bold text-slate-500 uppercase">This Week Distance</p>
          <p className="text-2xl font-black text-[#087F5B] tabular-nums mt-1">
            {timelineSummary.weeklyDistanceKm.toLocaleString('en-IN')} km
          </p>
        </div>
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4">
          <p className="text-xs font-bold text-slate-500 uppercase">This Month Distance</p>
          <p className="text-2xl font-black text-[#087F5B] tabular-nums mt-1">
            {timelineSummary.monthlyDistanceKm.toLocaleString('en-IN')} km
          </p>
        </div>
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4">
          <p className="text-xs font-bold text-slate-500 uppercase">Total Tracked Distance</p>
          <p className="text-2xl font-black text-[#173B32] tabular-nums mt-1">
            {timelineSummary.totalDistanceKm.toLocaleString('en-IN')} km
          </p>
        </div>
      </div>

      {/* Add Daily Odometer / Trip + Optional GPS Opt-In Panel */}
      {canSection('vehicles', 'add') && vehicles.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form
            onSubmit={handleSaveManualTrip}
            data-testid="daily-odometer-form"
            className="lg:col-span-2 rounded-2xl border border-[#E3EAE5] bg-white p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gauge className="w-4 h-4 text-[#087F5B]" />
                <div>
                  <h3 className="font-extrabold text-sm text-[#173B32]">
                    {editingId
                      ? 'Edit Odometer / Trip Entry'
                      : 'Daily Odometer & Running Tracker'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Enter current odometer reading — distance is calculated automatically from previous valid reading
                  </p>
                </div>
              </div>
              <div className="inline-flex rounded-xl border border-[#E3EAE5] p-0.5 bg-[#F8FAF8]">
                <button
                  type="button"
                  data-testid="trip-method-odometer"
                  onClick={() => setEntryMethod('odometer')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition min-h-[36px] ${
                    entryMethod === 'odometer'
                      ? 'bg-[#087F5B] text-white'
                      : 'text-slate-600'
                  }`}
                >
                  Daily Odometer
                </button>
                <button
                  type="button"
                  data-testid="trip-method-direct-km"
                  onClick={() => setEntryMethod('direct_km')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition min-h-[36px] ${
                    entryMethod === 'direct_km'
                      ? 'bg-[#087F5B] text-white'
                      : 'text-slate-600'
                  }`}
                >
                  Direct KM
                </button>
              </div>
            </div>

            {saveBanner && (
              <div
                data-testid="trip-save-confirmation-banner"
                role="status"
                className="rounded-xl border border-[#087F5B]/35 bg-[#EEF3F0] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#173B32]"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0" />
                  <span className="font-bold">{saveBanner.message}</span>
                </div>
                <div className="flex items-center gap-2">
                  {saveBanner.canUndo && (
                    <button
                      type="button"
                      onClick={() => void handleQuickUndo()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#087F5B]/40 text-[#087F5B] font-extrabold hover:bg-[#087F5B] hover:text-white transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Quick Undo</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSaveBanner(null)}
                    aria-label="Dismiss"
                    className="p-0.5 rounded hover:bg-white/70 text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Vehicle *</label>
                {vehicles.length === 1 && currentVehicle ? (
                  <div className="w-full rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-2 text-sm font-bold text-[#173B32] min-h-[42px] flex items-center">
                    {currentVehicle.name}
                  </div>
                ) : (
                  <select
                    value={vehicleId}
                    onChange={(e) => setVehicleId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white min-h-[42px]"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({Number(v.currentOdometer || 0).toLocaleString('en-IN')} km)
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Date</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Time</label>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Purpose</label>
                <select
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value as VehicleTripPurpose)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white min-h-[42px]"
                >
                  {VEHICLE_TRIP_PURPOSES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {entryMethod === 'odometer' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
                <div className="rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3.5 py-2.5 flex flex-col justify-center">
                  <span className="text-[11px] font-bold uppercase text-slate-500">
                    Previous Valid Reading
                  </span>
                  <strong
                    data-testid="prev-chrono-odometer"
                    className="text-base font-black text-[#173B32] tabular-nums mt-0.5"
                  >
                    {prevChronoReading
                      ? `${prevChronoReading.odometer.toLocaleString('en-IN')} km`
                      : '0 km'}
                  </strong>
                  {prevChronoReading && (
                    <span className="text-[10px] text-slate-500">
                      {prevChronoReading.source === 'fuel'
                        ? 'From refuelling log'
                        : prevChronoReading.source === 'odometer_log'
                          ? 'From daily odometer'
                          : 'Vehicle start reading'}{' '}
                      • {prevChronoReading.date}
                    </span>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="daily-odometer-input"
                    className="block text-xs font-bold text-[#173B32] mb-1"
                  >
                    Current Odometer Reading (km) *
                  </label>
                  <input
                    id="daily-odometer-input"
                    data-testid="daily-odometer-input"
                    type="number"
                    required
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={newOdo}
                    onChange={(e) => setNewOdo(e.target.value)}
                    placeholder={
                      prevChronoReading
                        ? `>= ${prevChronoReading.odometer}`
                        : 'Enter odometer reading'
                    }
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums bg-white text-[#173B32] focus:border-[#087F5B] focus:outline-none min-h-[44px]"
                  />
                </div>

                <div
                  className={`rounded-xl px-3.5 py-2.5 flex flex-col justify-center border ${
                    isLowerThanPrevious
                      ? 'border-red-200 bg-red-50'
                      : isDuplicateReading
                        ? 'border-amber-200 bg-amber-50'
                        : 'border-[#087F5B]/30 bg-[#EEF3F0]'
                  }`}
                >
                  <span className="text-[11px] font-bold uppercase text-slate-500">
                    Auto Distance Travelled
                  </span>
                  <strong
                    data-testid="auto-distance-preview"
                    className={`text-base font-black tabular-nums mt-0.5 ${
                      isLowerThanPrevious
                        ? 'text-red-700'
                        : isDuplicateReading
                          ? 'text-amber-800'
                          : 'text-[#087F5B]'
                    }`}
                  >
                    {autoComputedDeltaKm !== null
                      ? `+${autoComputedDeltaKm.toLocaleString('en-IN')} km`
                      : isLowerThanPrevious
                        ? 'Lower than previous!'
                        : '—'}
                  </strong>
                  <span className="text-[10px] text-slate-600">
                    {isDuplicateReading
                      ? 'Duplicate reading = 0 km'
                      : 'New reading − previous'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div>
                  <label className="block text-xs font-bold text-[#173B32] mb-1">
                    Distance Driven (km) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0.1"
                    step="any"
                    value={directKm}
                    onChange={(e) => setDirectKm(e.target.value)}
                    placeholder="e.g. 24.5"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center pt-3">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addToCurrentOdo}
                      onChange={(e) => setAddToCurrentOdo(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#087F5B]"
                    />
                    <span>Also advance vehicle current odometer automatically</span>
                  </label>
                </div>
              </div>
            )}

            {isLowerThanPrevious && (
              <div
                data-testid="lower-odometer-warning"
                className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-900"
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  This reading is lower than the previous chronological odometer (
                  <strong>{prevChronoReading?.odometer.toLocaleString('en-IN')} km</strong>). If an
                  earlier reading was typed incorrectly, click <strong>Edit</strong> next to that
                  record below to fix it cleanly.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <VehicleAttachmentInput
                label="Odometer Photo (Optional)"
                url={odometerPhotoUrl}
                documentType="vehicle_odometer"
                accept="image/*"
                onChange={(next) => setOdometerPhotoUrl(next.url)}
              />
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Office commute, evening errands..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-[#173B32] hover:bg-slate-50 min-h-[44px]"
                >
                  Cancel Edit
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                data-testid="save-vehicle-trip-btn"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#06684A] text-white text-xs font-bold shadow-xs disabled:opacity-50 min-h-[44px]"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {saving
                    ? 'Saving...'
                    : editingId
                      ? 'Update Reading'
                      : entryMethod === 'odometer'
                        ? 'Save Odometer Reading'
                        : 'Save Trip'}
                </span>
              </button>
            </div>
          </form>

          {/* Optional GPS Live Trip Tracker (Opt-in only) */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-white p-5 space-y-3">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#EEF3F0] text-[#087F5B]">
                <Navigation className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm text-[#173B32]">Optional GPS Tracker</h3>
                <p className="text-[11px] text-slate-500">Runs only when explicitly started</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed bg-[#F8FAF8] p-3 rounded-xl border border-[#EEF3F0]">
              Location is never tracked automatically in the background. Enable below only if you want
              live trip distance calculation via device GPS.
            </p>

            <label className="flex items-center gap-2 text-xs font-bold text-[#173B32] cursor-pointer">
              <input
                type="checkbox"
                checked={gpsEnabledConsent}
                onChange={(e) => {
                  if (!e.target.checked && gpsActive) {
                    stopGpsWatch();
                    setGpsActive(false);
                  }
                  setGpsEnabledConsent(e.target.checked);
                }}
                className="h-4 w-4 rounded border-slate-300 text-[#087F5B]"
              />
              <span>Enable Live GPS for this trip</span>
            </label>

            {gpsEnabledConsent && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-2 gap-2 text-xs bg-[#EEF3F0] p-3 rounded-xl">
                  <div>
                    <span className="text-slate-500 block">GPS Distance</span>
                    <strong className="text-base text-[#087F5B] tabular-nums">
                      {gpsDistanceKm.toFixed(2)} km
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Duration</span>
                    <strong className="text-base text-[#173B32] tabular-nums">
                      {Math.floor(gpsElapsedSec / 60)}m {gpsElapsedSec % 60}s
                    </strong>
                  </div>
                </div>

                {gpsStatusMsg && (
                  <p className="text-[11px] font-medium text-slate-600 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
                    <span>{gpsStatusMsg}</span>
                  </p>
                )}

                {!gpsActive ? (
                  <button
                    type="button"
                    onClick={handleStartGpsTrip}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#087F5B] text-white text-xs font-bold min-h-[44px]"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Start GPS Trip</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleStopAndSaveGpsTrip()}
                    disabled={saving}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold min-h-[44px]"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Stop &amp; Save GPS Trip</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Daily Distance Totals (De-duplicated across Daily Odometer & Fuel Checkpoints) */}
      {timelineSummary.dailyTotals.length > 0 && (
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4 space-y-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Daily Running Totals (De-duplicated Odometer &amp; Refuel Timeline)
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {timelineSummary.dailyTotals.map((d) => (
              <div
                key={d.date}
                className="px-3 py-2 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] text-xs"
              >
                <span className="font-bold text-[#173B32] block">{formatISTDateLabel(d.date)}</span>
                <strong className="text-[#087F5B] tabular-nums">{d.km} km</strong>
                <span className="text-slate-500 ml-1 text-[11px]">
                  ({d.count} reading{d.count > 1 ? 's' : ''})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unified Chronological Odometer Timeline (Daily Readings + Fuel Refill Readings) */}
      {timelineSummary.checkpoints.length > 0 && (
        <div className="rounded-2xl border border-[#E3EAE5] bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#EEF3F0] flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-[#173B32] flex items-center gap-2">
              <Route className="w-4 h-4 text-[#087F5B]" />
              <span>Unified Odometer Checkpoints ({timelineSummary.checkpoints.length})</span>
            </h3>
          </div>
          <div className="divide-y divide-[#EEF3F0] max-h-72 overflow-y-auto">
            {timelineSummary.checkpoints.map((cp) => (
              <div
                key={cp.id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-[#F8FAF8]"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#173B32]">{cp.vehicleName}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                      {cp.source === 'fuel' ? (
                        <>
                          <Fuel className="w-3 h-3 text-blue-600" />
                          <span>Fuel Refill Odometer</span>
                        </>
                      ) : cp.source === 'direct_km' ? (
                        <span>Direct / GPS Trip</span>
                      ) : (
                        <span>Daily Odometer</span>
                      )}
                    </span>
                    {cp.isDuplicateReading && (
                      <span className="text-[11px] font-semibold text-amber-700">
                        (Duplicate reading — 0 km added)
                      </span>
                    )}
                  </div>
                  <p className="text-slate-500 tabular-nums">
                    {formatISTDateLabel(cp.date)}
                    {cp.time !== '00:00' ? ` • ${cp.time}` : ''}
                    {cp.source !== 'direct_km'
                      ? ` • ${cp.previousOdometer.toLocaleString('en-IN')} → ${cp.odometer.toLocaleString('en-IN')} km`
                      : ''}
                    {cp.notes ? ` • ${cp.notes}` : ''}
                  </p>
                </div>
                <strong className="text-sm font-black text-[#087F5B] tabular-nums shrink-0">
                  +{cp.distanceDeltaKm} km
                </strong>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recorded Daily Odometer / Trip Logs (Editable & Deletable) */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EEF3F0] flex items-center justify-between">
          <h3 className="font-extrabold text-sm text-[#173B32]">
            Daily Odometer &amp; Trip Entries ({trips.length})
          </h3>
        </div>
        {trips.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            No odometer readings or trips logged yet for the selected vehicle.
          </p>
        ) : (
          <div className="divide-y divide-[#EEF3F0]">
            {trips.map((t: VehicleTripRecord) => {
              const tTime = extractVehicleTripTime(t);
              return (
                <div
                  key={t.id}
                  data-testid={`trip-history-row-${t.id}`}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#F8FAF8]"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#173B32]">
                        {vehMap.get(t.vehicleId)?.name || 'Vehicle'}
                      </span>
                      <span className="text-[11px] font-bold uppercase text-[#087F5B]">
                        {t.purpose}
                      </span>
                      <span className="text-slate-300">•</span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {t.entryMethod === 'gps'
                          ? 'GPS'
                          : t.entryMethod === 'direct_km'
                            ? 'Direct KM'
                            : 'Odometer'}
                      </span>
                    </div>
                    <p className="text-slate-500 tabular-nums">
                      {formatISTDateLabel(t.date)}
                      {tTime !== '00:00' ? ` • ${tTime}` : ''}
                      {typeof t.startOdometer === 'number' && typeof t.endOdometer === 'number'
                        ? ` • Odo: ${t.startOdometer.toLocaleString('en-IN')} → ${t.endOdometer.toLocaleString('en-IN')} km`
                        : ''}
                      {t.gpsRouteSummary && !t.gpsRouteSummary.startsWith('odo_time:')
                        ? ` • ${t.gpsRouteSummary}`
                        : ''}
                      {t.notes ? ` • ${t.notes}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <VehicleAttachmentViewerButton url={t.odometerPhotoUrl} label="Odo Photo" />
                    <span className="text-sm font-black text-[#087F5B] tabular-nums">
                      +{t.distanceKm} km
                    </span>
                    {canSection('vehicles', 'edit') && (
                      <button
                        type="button"
                        onClick={() => handleEditTrip(t)}
                        className="p-2 rounded-lg text-slate-500 hover:text-[#047857] hover:bg-[#F4FBF7]"
                        title="Edit odometer / trip reading"
                        aria-label={`Edit odometer log ${t.date}`}
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    {canSection('vehicles', 'delete') && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            id: t.id,
                            entityType: 'Vehicle Trip Record',
                            recordName: `${vehMap.get(t.vehicleId)?.name || 'Vehicle'} • ${t.distanceKm} km (${t.date})`,
                          })
                        }
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        title="Delete trip"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={deleteVehicleTrip}
      />
    </div>
  );
};
