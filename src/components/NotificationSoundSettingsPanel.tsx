import React, { useEffect, useRef, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatISTDateTimeDisplay } from '../utils/dateIST';
import {
  DEFAULT_NOTIFICATION_SOUND,
  DEFAULT_SOUND_ID,
  validateMp3FileMeta,
} from '../utils/notificationSound';
import {
  previewNotificationAudioUrl,
  stopNotificationAudioPreview,
} from '../utils/reminderNotifications';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  Music,
  Play,
  RotateCcw,
  Save,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected MP3 file'));
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const NotificationSoundSettingsPanel: React.FC = () => {
  const {
    accountMode,
    isAdmin,
    notificationSound,
    uploadNotificationSound,
    saveNotificationSound,
    deleteNotificationSound,
  } = useFinance();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedSoundId, setSelectedSoundId] = useState<string>(
    notificationSound.activeSoundId || DEFAULT_SOUND_ID
  );
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setSelectedSoundId(notificationSound.activeSoundId || DEFAULT_SOUND_ID);
  }, [notificationSound.activeSoundId]);

  useEffect(() => {
    return () => {
      stopNotificationAudioPreview();
    };
  }, []);

  if (accountMode !== 'admin' || !isAdmin) {
    return null;
  }

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setStatusMsg(null);
    const metaCheck = validateMp3FileMeta(file.type, file.name, file.size);
    if (!metaCheck.valid) {
      setStatusMsg({
        type: 'error',
        text: metaCheck.error || 'Unsupported audio file.',
      });
      return;
    }

    setUploading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await uploadNotificationSound(dataUrl, file.name);
      if (!res.success || !res.sound) {
        setStatusMsg({
          type: 'error',
          text: res.error || 'Unable to upload MP3 audio file.',
        });
        return;
      }
      setSelectedSoundId(res.sound.id);
      setStatusMsg({
        type: 'success',
        text: `Uploaded "${res.sound.name}". Click Preview to listen, then Save Notification Sound to activate it.`,
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err?.message || 'Failed to read selected MP3 audio file.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async (soundId: string, url: string | null) => {
    setStatusMsg(null);
    if (previewingId === soundId) {
      stopNotificationAudioPreview();
      setPreviewingId(null);
      return;
    }

    setPreviewingId(soundId);
    const res = await previewNotificationAudioUrl(url);
    if (!res.played) {
      setPreviewingId(null);
      setStatusMsg({
        type: 'error',
        text: res.blockedByAutoplay
          ? 'Browser paused audio playback. Tap the page once and try Preview again.'
          : 'Unable to play this audio file on this device.',
      });
      return;
    }
    window.setTimeout(() => {
      setPreviewingId((curr) => (curr === soundId ? null : curr));
    }, 3000);
  };

  const handleSaveSelected = async () => {
    if (saving) return;
    setStatusMsg(null);
    setSaving(true);
    const res = await saveNotificationSound(selectedSoundId);
    setSaving(false);
    if (!res.success || !res.notificationSound) {
      setStatusMsg({
        type: 'error',
        text: res.error || 'Failed to save notification sound settings.',
      });
      return;
    }
    setStatusMsg({
      type: 'success',
      text: `Saved "${res.notificationSound.activeSoundName}" as the active notification sound across the app.`,
    });
  };

  const handleResetDefault = async () => {
    if (saving) return;
    setSelectedSoundId(DEFAULT_SOUND_ID);
    setStatusMsg(null);
    setSaving(true);
    const res = await saveNotificationSound(DEFAULT_SOUND_ID);
    setSaving(false);
    if (!res.success) {
      setStatusMsg({
        type: 'error',
        text: res.error || 'Failed to restore default chime.',
      });
      return;
    }
    setStatusMsg({
      type: 'success',
      text: 'Restored Default Two-Note Chime as the active notification sound.',
    });
  };

  const handleDeleteSound = async (soundId: string) => {
    if (deletingId) return;
    setStatusMsg(null);
    setDeletingId(soundId);
    if (previewingId === soundId) {
      stopNotificationAudioPreview();
      setPreviewingId(null);
    }
    const res = await deleteNotificationSound(soundId);
    setDeletingId(null);
    if (!res.success) {
      setStatusMsg({
        type: 'error',
        text: res.error || 'Could not remove audio track.',
      });
      return;
    }
    if (selectedSoundId === soundId) {
      setSelectedSoundId(res.notificationSound?.activeSoundId || DEFAULT_SOUND_ID);
    }
    setStatusMsg({
      type: 'success',
      text: 'Uploaded MP3 sound removed.',
    });
  };

  const uploadedList = notificationSound.uploadedSounds || [];
  const hasUnsavedSelection =
    selectedSoundId !== (notificationSound.activeSoundId || DEFAULT_SOUND_ID);

  return (
    <div className="space-y-6" data-testid="notification-sound-settings-panel">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="font-extrabold text-slate-800 text-base sm:text-lg flex items-center gap-2">
              <Volume2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>Notification Sound Settings</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload MP3 audio files, select and preview a sound, and save it for application notifications without changing alert schedules or triggers.
            </p>
          </div>
          <div className="text-right">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-bold text-emerald-800">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Active: {notificationSound.activeSoundName}</span>
            </span>
            {notificationSound.updatedAt && (
              <p className="text-[11px] font-medium text-slate-400 mt-1">
                Last saved: {formatISTDateTimeDisplay(notificationSound.updatedAt)}
              </p>
            )}
          </div>
        </div>

        {statusMsg && (
          <div
            role="status"
            data-testid="notification-sound-status"
            className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              statusMsg.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-red-50 text-red-800 border-red-200'
            }`}
          >
            {statusMsg.type === 'success' ? (
              <Check className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* MP3 Upload Box */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
              <Music className="w-4 h-4 text-emerald-600" />
              <span>Upload MP3 Notification Sound</span>
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Accepts MP3 audio files (.mp3) up to 5 MB. Uploaded sounds are stored persistently on the server.
            </p>
          </div>
          <div>
            <input
              ref={fileInputRef}
              id="admin-mp3-sound-upload"
              data-testid="admin-mp3-sound-input"
              type="file"
              accept=".mp3,audio/mpeg,audio/mp3"
              onChange={handleFileSelected}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading || saving}
              data-testid="admin-upload-mp3-btn"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 transition"
            >
              {uploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{uploading ? 'Uploading MP3...' : 'Upload MP3 File'}</span>
            </button>
          </div>
        </div>

        {/* Sound Selection & Preview List */}
        <div className="space-y-2.5">
          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Available Notification Sounds
          </p>

          {/* Built-in Default Two-Note Chime */}
          <div
            data-testid={`sound-option-${DEFAULT_SOUND_ID}`}
            className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 transition ${
              selectedSoundId === DEFAULT_SOUND_ID
                ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/30'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
              <input
                type="radio"
                name="notificationSoundChoice"
                checked={selectedSoundId === DEFAULT_SOUND_ID}
                onChange={() => setSelectedSoundId(DEFAULT_SOUND_ID)}
                className="h-4 w-4 text-emerald-600"
              />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-slate-800 truncate">
                  {DEFAULT_NOTIFICATION_SOUND.activeSoundName}
                </p>
                <p className="text-[11px] text-slate-500">
                  Built-in soft Web Audio chime (instant, zero network needed)
                </p>
              </div>
            </label>
            <button
              type="button"
              data-testid={`sound-preview-${DEFAULT_SOUND_ID}`}
              onClick={() => void handlePreview(DEFAULT_SOUND_ID, null)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
            >
              {previewingId === DEFAULT_SOUND_ID ? (
                <>
                  <Square className="w-3.5 h-3.5 text-rose-600" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Preview</span>
                </>
              )}
            </button>
          </div>

          {/* Uploaded MP3 Tracks */}
          {uploadedList.map((track) => {
            const isSelected = selectedSoundId === track.id;
            const isPreviewing = previewingId === track.id;
            return (
              <div
                key={track.id}
                data-testid={`sound-option-${track.id}`}
                className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 transition ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/30'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="radio"
                    name="notificationSoundChoice"
                    checked={isSelected}
                    onChange={() => setSelectedSoundId(track.id)}
                    className="h-4 w-4 text-emerald-600"
                  />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-slate-800 truncate">
                      {track.name}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      MP3 • {formatFileSize(track.sizeBytes)} • Uploaded{' '}
                      {formatISTDateTimeDisplay(track.uploadedAt)}
                    </p>
                  </div>
                </label>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid={`sound-preview-${track.id}`}
                    onClick={() => void handlePreview(track.id, track.url)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
                  >
                    {isPreviewing ? (
                      <>
                        <Square className="w-3.5 h-3.5 text-rose-600" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Preview</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === track.id || saving}
                    data-testid={`sound-delete-${track.id}`}
                    onClick={() => void handleDeleteSound(track.id)}
                    aria-label={`Delete ${track.name}`}
                    className="inline-flex items-center justify-center rounded-xl border border-red-200 bg-white p-2 text-red-600 hover:bg-red-50 disabled:opacity-50 transition"
                  >
                    {deletingId === track.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Save / Reset Controls */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={saving || uploading}
            data-testid="notification-sound-save-btn"
            onClick={() => void handleSaveSelected()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-50 transition"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{saving ? 'Saving Sound...' : 'Save Notification Sound'}</span>
          </button>

          {hasUnsavedSelection && (
            <span className="text-xs font-semibold text-amber-700">
              Selection changed — click Save Notification Sound to apply.
            </span>
          )}

          {notificationSound.activeSoundId !== DEFAULT_SOUND_ID && (
            <button
              type="button"
              disabled={saving || uploading}
              data-testid="notification-sound-reset-btn"
              onClick={() => void handleResetDefault()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore Default Chime</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
