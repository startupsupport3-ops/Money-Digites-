import React, { useState, useEffect, useRef } from 'react';
import { useFinance } from '../context/FinanceContext';
import { BrandLogo } from './BrandLogo';
import { BrandingSettings } from '../types/finance';
import { formatISTDateTimeDisplay } from '../utils/dateIST';
import {
  DEFAULT_BRANDING,
  validateLogoFileMeta,
  sanitizeSvgContent,
} from '../utils/branding';
import {
  Upload,
  Trash2,
  RotateCcw,
  Save,
  Check,
  AlertCircle,
  Image as ImageIcon,
  ShieldCheck,
  Loader2,
  RefreshCw,
} from 'lucide-react';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected logo file'));
    reader.readAsDataURL(file);
  });
}

export const BrandingSettingsPanel: React.FC = () => {
  const {
    accountMode,
    isAdmin,
    branding,
    cachedLogoDataUrl,
    uploadBrandingLogo,
    saveBranding,
    resetBranding,
  } = useFinance();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState<BrandingSettings>(branding);
  const [pendingLogoFile, setPendingLogoFile] = useState<{
    dataUrl: string;
    filename: string;
  } | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);

  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Keep form synchronized when saved branding changes from server
  useEffect(() => {
    setForm(branding);
    setPendingLogoFile(null);
    setLogoRemoved(false);
  }, [branding]);

  const previewLogoSrc = logoRemoved
    ? null
    : pendingLogoFile?.dataUrl || form.logoUrl || cachedLogoDataUrl || null;

  if (accountMode !== 'admin' || !isAdmin) {
    return null;
  }

  const handleLogoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input so choosing the same file again triggers onChange
    e.target.value = '';
    if (!file) return;

    setStatusMsg(null);
    const metaCheck = validateLogoFileMeta(file.type, file.size);
    if (!metaCheck.valid) {
      setStatusMsg({
        type: 'error',
        text: metaCheck.error || 'Unsupported logo file',
      });
      return;
    }

    try {
      let dataUrl = await readFileAsDataUrl(file);

      if (file.type.toLowerCase() === 'image/svg+xml') {
        const svgText = await file.text();
        const sanitized = sanitizeSvgContent(svgText);
        if (!sanitized.safe) {
          setStatusMsg({
            type: 'error',
            text: sanitized.reason || 'Unsafe SVG rejected.',
          });
          return;
        }
        const utf8Bytes = new TextEncoder().encode(sanitized.sanitized);
        let binary = '';
        for (let i = 0; i < utf8Bytes.length; i++) {
          binary += String.fromCharCode(utf8Bytes[i]);
        }
        dataUrl = `data:image/svg+xml;base64,${btoa(binary)}`;
      }

      setPendingLogoFile({
        dataUrl,
        filename: file.name,
      });
      setLogoRemoved(false);
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err?.message || 'Could not preview selected logo image.',
      });
    }
  };

  const handleRemoveLogo = () => {
    setStatusMsg(null);
    setPendingLogoFile(null);
    setLogoRemoved(true);
    setForm((prev) => ({ ...prev, logoUrl: null }));
  };

  const handleSaveChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);

    if (!form.appName.trim()) {
      setStatusMsg({ type: 'error', text: 'Application Name cannot be empty.' });
      return;
    }
    if (!form.shortName.trim()) {
      setStatusMsg({ type: 'error', text: 'Short Name cannot be empty.' });
      return;
    }

    setSaving(true);
    try {
      let resolvedLogoUrl: string | null = logoRemoved ? null : form.logoUrl;
      let offlineLogoDataUrl: string | null = null;

      if (pendingLogoFile) {
        const uploadRes = await uploadBrandingLogo(
          pendingLogoFile.dataUrl,
          pendingLogoFile.filename
        );
        if (!uploadRes.success || !uploadRes.logoUrl) {
          setStatusMsg({
            type: 'error',
            text: uploadRes.error || 'Failed to upload logo to cloud storage.',
          });
          setSaving(false);
          return;
        }
        resolvedLogoUrl = uploadRes.logoUrl;
        offlineLogoDataUrl = pendingLogoFile.dataUrl;
      }

      const saveRes = await saveBranding(
        {
          appName: form.appName.trim(),
          shortName: form.shortName.trim(),
          headerText: form.headerText.trim() || DEFAULT_BRANDING.headerText,
          dashboardTitle: form.dashboardTitle.trim() || DEFAULT_BRANDING.dashboardTitle,
          loginTitle: form.loginTitle.trim() || DEFAULT_BRANDING.loginTitle,
          loginSubtitle: form.loginSubtitle.trim() || DEFAULT_BRANDING.loginSubtitle,
          footerText: form.footerText.trim() || DEFAULT_BRANDING.footerText,
          logoUrl: resolvedLogoUrl,
        },
        offlineLogoDataUrl
      );

      if (!saveRes.success) {
        setStatusMsg({
          type: 'error',
          text: saveRes.error || 'Database failed to confirm branding update.',
        });
        setSaving(false);
        return;
      }

      setPendingLogoFile(null);
      setLogoRemoved(false);
      setStatusMsg({
        type: 'success',
        text: 'Branding changes saved permanently to database and synced for offline access.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setStatusMsg(null);
    setResetting(true);
    try {
      const res = await resetBranding();
      if (!res.success) {
        setStatusMsg({
          type: 'error',
          text: res.error || 'Failed to reset branding to default.',
        });
      } else {
        setConfirmReset(false);
        setPendingLogoFile(null);
        setLogoRemoved(false);
        setStatusMsg({
          type: 'success',
          text: 'Branding reset to TM Cashbook defaults in database.',
        });
      }
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="logo-branding-settings-panel">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="font-extrabold text-slate-800 text-base sm:text-lg">
              Logo &amp; Branding Settings
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload, preview, replace, or restore the application logo without rebuilding. Changes update the login screen, app header, browser favicon, and PWA app icon.
            </p>
          </div>
          {branding.updatedAt && (
            <span className="text-[11px] font-medium text-slate-400">
              Last saved: {formatISTDateTimeDisplay(branding.updatedAt)}
            </span>
          )}
        </div>

        {statusMsg && (
          <div
            role="status"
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

        <form onSubmit={handleSaveChanges} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Logo & Text Inputs */}
          <div className="lg:col-span-7 space-y-5">
            {/* Logo Upload & Preview Control */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-emerald-600" />
                    Application Logo
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Supports PNG, JPG, WEBP, or safe SVG (max 5 MB).
                  </p>
                </div>
                {pendingLogoFile && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                    Unsaved Preview
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <BrandLogo
                  logoUrl={previewLogoSrc}
                  appName={form.appName || DEFAULT_BRANDING.appName}
                  sizeClassName="h-16 w-16"
                  textSizeClassName="text-2xl"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    id="branding-logo-upload"
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={handleLogoFileSelected}
                    className="hidden"
                  />
                  <button
                    type="button"
                    data-testid="branding-upload-logo-btn"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition"
                  >
                    {previewLogoSrc ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Replace Logo</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload New Logo</span>
                      </>
                    )}
                  </button>

                  {previewLogoSrc && (
                    <button
                      type="button"
                      data-testid="branding-remove-logo-btn"
                      onClick={handleRemoveLogo}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-600 text-xs font-bold transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Use Default Emblem</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Application Name & Short Name */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="branding-app-name"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  Application Name
                </label>
                <input
                  id="branding-app-name"
                  type="text"
                  value={form.appName}
                  onChange={(e) => setForm({ ...form, appName: e.target.value })}
                  placeholder="e.g. TM Cashbook"
                  required
                  maxLength={60}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="branding-short-name"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  Short Name (PWA / Mobile)
                </label>
                <input
                  id="branding-short-name"
                  type="text"
                  value={form.shortName}
                  onChange={(e) => setForm({ ...form, shortName: e.target.value })}
                  placeholder="e.g. TM Cashbook"
                  required
                  maxLength={20}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 bg-white"
                />
              </div>
            </div>

            {/* Header Branding & Dashboard Title */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="branding-header-text"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  Header Branding Text
                </label>
                <input
                  id="branding-header-text"
                  type="text"
                  value={form.headerText}
                  onChange={(e) => setForm({ ...form, headerText: e.target.value })}
                  placeholder="e.g. Powered by TM Digital"
                  maxLength={50}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="branding-dashboard-title"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  Dashboard Branding / Title
                </label>
                <input
                  id="branding-dashboard-title"
                  type="text"
                  value={form.dashboardTitle}
                  onChange={(e) => setForm({ ...form, dashboardTitle: e.target.value })}
                  placeholder="e.g. Household Expenses"
                  maxLength={60}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 bg-white"
                />
              </div>
            </div>

            {/* Login Page Branding */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="branding-login-title"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  Login Page Title
                </label>
                <input
                  id="branding-login-title"
                  type="text"
                  value={form.loginTitle}
                  onChange={(e) => setForm({ ...form, loginTitle: e.target.value })}
                  placeholder="e.g. Admin Unlock"
                  maxLength={60}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 bg-white"
                />
              </div>

              <div>
                <label
                  htmlFor="branding-login-subtitle"
                  className="block text-xs font-bold text-slate-700 mb-1.5"
                >
                  Login Page Subtitle
                </label>
                <input
                  id="branding-login-subtitle"
                  type="text"
                  value={form.loginSubtitle}
                  onChange={(e) => setForm({ ...form, loginSubtitle: e.target.value })}
                  placeholder="e.g. Control modules, settings & finances"
                  maxLength={90}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 bg-white"
                />
              </div>
            </div>

            {/* Footer Text */}
            <div>
              <label
                htmlFor="branding-footer-text"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                Footer Text
              </label>
              <input
                id="branding-footer-text"
                type="text"
                value={form.footerText}
                onChange={(e) => setForm({ ...form, footerText: e.target.value })}
                placeholder="e.g. Private & Secure • Stored persistently on your cloud server."
                maxLength={120}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200 bg-white"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                data-testid="branding-save-btn"
                disabled={saving || resetting}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow-sm disabled:opacity-50 transition"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{saving ? 'Saving Branding...' : 'Save Logo & Branding'}</span>
              </button>

              <button
                type="button"
                data-testid="branding-reset-logo-btn"
                onClick={handleResetToDefault}
                disabled={saving || resetting}
                className={`inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-bold text-xs sm:text-sm border transition ${
                  confirmReset
                    ? 'bg-red-600 text-white border-red-600 hover:bg-red-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {resetting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RotateCcw className="w-4 h-4" />
                )}
                <span>
                  {confirmReset
                    ? 'Confirm Restore Default TM Cashbook Logo'
                    : 'Restore Default TM Cashbook Logo'}
                </span>
              </button>

              {confirmReset && (
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-700 px-2 py-1"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Live Branding Preview */}
          <div className="lg:col-span-5 space-y-4" data-testid="branding-live-preview">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Live Brand Preview
                </h4>
                <span className="text-[11px] font-semibold text-emerald-700">
                  Instant Sync
                </span>
              </div>

              {/* Preview 1: App Header */}
              <div className="rounded-xl bg-white border border-slate-200 p-3 shadow-2xs">
                <p className="text-[10px] font-bold uppercase text-slate-400 mb-2">
                  Header Branding
                </p>
                <div className="flex items-center gap-2.5">
                  <BrandLogo
                    logoUrl={previewLogoSrc}
                    appName={form.appName || DEFAULT_BRANDING.appName}
                    sizeClassName="h-9 w-9"
                    textSizeClassName="text-base"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-black text-slate-800 truncate leading-tight">
                      {form.appName || DEFAULT_BRANDING.appName}
                    </p>
                    <p className="text-[11px] font-semibold text-emerald-600 truncate">
                      {form.headerText || DEFAULT_BRANDING.headerText}
                    </p>
                  </div>
                </div>
              </div>

              {/* Preview 2: Dashboard Banner */}
              <div className="rounded-xl bg-white border border-[#D6B46A]/65 p-3.5 text-[#173B32] shadow-2xs">
                <p className="text-[10px] font-bold uppercase text-[#8C6D23] mb-1">
                  Dashboard Banner ({form.shortName || DEFAULT_BRANDING.shortName})
                </p>
                <p className="text-base font-extrabold font-display tracking-tight truncate text-[#173B32]">
                  {form.dashboardTitle || DEFAULT_BRANDING.dashboardTitle}
                </p>
              </div>

              {/* Preview 3: Login Page Branding */}
              <div className="rounded-xl bg-white border border-slate-200 p-3 shadow-2xs">
                <p className="text-[10px] font-bold uppercase text-slate-400 mb-2">
                  Login Screen Branding
                </p>
                <div className="flex items-center gap-2.5">
                  <BrandLogo
                    logoUrl={previewLogoSrc}
                    appName={form.appName || DEFAULT_BRANDING.appName}
                    sizeClassName="h-9 w-9"
                    textSizeClassName="text-base"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-800 flex items-center gap-1 truncate">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">{form.loginTitle || DEFAULT_BRANDING.loginTitle}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {form.loginSubtitle || DEFAULT_BRANDING.loginSubtitle}
                    </p>
                  </div>
                </div>
              </div>

              {/* Preview 4: Browser Favicon & PWA Icon */}
              <div className="rounded-xl bg-white border border-slate-200 p-3 shadow-2xs space-y-2">
                <p className="text-[10px] font-bold uppercase text-slate-400">
                  Browser Favicon &amp; PWA Home Icon
                </p>
                <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <BrandLogo
                      logoUrl={previewLogoSrc}
                      appName={form.appName || DEFAULT_BRANDING.appName}
                      sizeClassName="h-5 w-5"
                      textSizeClassName="text-[9px]"
                    />
                    <span className="text-xs font-semibold text-slate-700 truncate">
                      {form.appName || DEFAULT_BRANDING.appName} — {form.headerText || DEFAULT_BRANDING.headerText}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                    {previewLogoSrc ? 'Custom Icon' : 'Default Emblem'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 break-words">
                  Footer: {form.footerText || DEFAULT_BRANDING.footerText}
                </p>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
