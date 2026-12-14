import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { BrandLogo } from './BrandLogo';
import { Lock, KeyRound, X, Check, AlertCircle, FlaskConical } from 'lucide-react';

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({ isOpen, onClose }) => {
  const { loginAdmin, resetPasswordWithSecurity, db, branding, cachedLogoDataUrl, enterDemoMode } = useFinance();
  const [password, setPassword] = useState('');
  const [rememberDevice, setRememberDevice] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isForgotMode, setIsForgotMode] = useState(false);
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useBackOverlay(isOpen, onClose);

  if (!isOpen) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const result = await loginAdmin(password, rememberDevice);
    setLoading(false);
    if (result.success) {
      setPassword('');
      onClose();
    } else {
      setError(result.error || 'Invalid admin password');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    const result = await resetPasswordWithSecurity(securityAnswer, newPassword);
    setLoading(false);
    if (result.success) {
      setSuccessMsg('Password updated! You can now sign in with your new password.');
      setIsForgotMode(false);
      setPassword(newPassword);
    } else {
      setError(result.error || 'Security answer is incorrect');
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/60 p-3 pt-4 sm:p-5 sm:pt-10 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl animate-modal-enter max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo
              logoUrl={branding.logoUrl}
              cachedLogoDataUrl={cachedLogoDataUrl}
              appName={branding.appName}
              sizeClassName="w-10 h-10"
              textSizeClassName="text-lg"
            />
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 truncate">
                {branding.appName}
              </p>
              <h3 className="text-lg font-bold text-slate-800 truncate">
                {isForgotMode ? 'Admin Recovery' : branding.loginTitle}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {isForgotMode ? 'Reset password using security answer' : branding.loginSubtitle}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close admin login modal"
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-red-50 p-3 text-xs font-medium text-red-700 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-800 border border-emerald-200">
            <Check className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        {!isForgotMode ? (
          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                Admin Password
              </label>
              <div className="relative">
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                  autoFocus
                  required
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200 pr-10"
                />
                <KeyRound className="absolute right-3.5 top-3.5 w-4 h-4 text-slate-400" />
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Protected access. Password can be updated anytime inside Admin Settings.
              </p>
            </div>

            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 cursor-pointer select-none text-slate-600">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Remember this device</span>
              </label>
              <button
                type="button"
                onClick={() => setIsForgotMode(true)}
                className="font-medium text-emerald-600 hover:underline"
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#087F5B] py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#06684A] active:scale-[0.99] disabled:opacity-50 transition"
            >
              <Lock className="w-4 h-4" />
              <span>{loading ? 'Verifying...' : 'Unlock Finance Workspace'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                enterDemoMode();
                onClose();
              }}
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-[#E3EAE5] bg-[#EEF3F0] py-2.5 text-xs font-bold text-[#173B32] hover:bg-[#E1ECE6] transition"
            >
              <FlaskConical className="w-4 h-4 text-[#087F5B]" />
              <span>Try Demo Mode (Safe Practice Sandbox)</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetPassword} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Security Question
              </label>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 font-medium">
                {db?.settings.securityQuestion || 'What is your family security keyword?'}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Your Answer
              </label>
              <input
                type="text"
                value={securityAnswer}
                onChange={(e) => setSecurityAnswer(e.target.value)}
                placeholder="Enter your security answer"
                required
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                New Admin Password
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter at least 4 characters"
                minLength={4}
                required
                className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-200"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setIsForgotMode(false)}
                className="w-1/3 rounded-xl border border-slate-300 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="w-2/3 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {loading ? 'Saving...' : 'Reset & Save'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
