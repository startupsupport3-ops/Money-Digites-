import React, { useEffect, useState } from 'react';
import { ResponsiveModal } from './ResponsiveModal';
import { formatINR } from '../utils/finance';
import { useFinance } from '../context/FinanceContext';
import { ShieldAlert, Trash2, Lock, AlertCircle, CheckSquare } from 'lucide-react';

export interface DeleteTargetInfo {
  id: string;
  entityType: string;
  recordName: string;
  amount?: number;
  balanceImpactNote?: string;
}

interface AdminDeleteModalProps {
  target: DeleteTargetInfo | null;
  onClose: () => void;
  onConfirmDelete: (
    id: string,
    adminPassword: string
  ) => Promise<{ success: boolean; error?: string }>;
}

export const AdminDeleteModal: React.FC<AdminDeleteModalProps> = ({
  target,
  onClose,
  onConfirmDelete,
}) => {
  const { accountMode } = useFinance();
  const isPersonalCloud = accountMode === 'firebase_user';

  const [password, setPassword] = useState('');
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (target) {
      setPassword('');
      setConfirmChecked(false);
      setError(null);
      setSubmitting(false);
    }
  }, [target]);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPersonalCloud) {
      if (!confirmChecked) {
        setError('Please check the confirmation box to delete this record.');
        return;
      }
    } else if (!password.trim()) {
      setError('Please enter your Admin password.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const res = await onConfirmDelete(target.id, isPersonalCloud ? 'CONFIRM_OWNER_DELETE' : password);
    setSubmitting(false);
    if (res.success) {
      setPassword('');
      setConfirmChecked(false);
      onClose();
    } else {
      setError(res.error || 'Deletion cancelled.');
    }
  };

  return (
    <ResponsiveModal
      isOpen={Boolean(target)}
      onClose={onClose}
      maxWidthClass="max-w-md"
      headerBgClass="bg-red-50/70"
      title={
        <span className="flex items-center gap-2 text-red-700">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <span>Confirm Deletion</span>
        </span>
      }
      subtitle={
        isPersonalCloud
          ? 'Verify permanent deletion from your cloud account'
          : 'Admin password verification required'
      }
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="w-1/3 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="admin-delete-confirm-form"
            disabled={submitting || (isPersonalCloud ? !confirmChecked : !password.trim())}
            className="w-2/3 flex items-center justify-center gap-1.5 rounded-xl bg-red-600 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50 transition"
          >
            <Trash2 className="w-4 h-4" />
            <span>
              {submitting
                ? isPersonalCloud
                  ? 'Deleting...'
                  : 'Verifying & Deleting...'
                : isPersonalCloud
                  ? 'Confirm & Delete'
                  : 'Verify & Delete'}
            </span>
          </button>
        </div>
      }
    >
      <form id="admin-delete-confirm-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-500 uppercase tracking-wider">
              {target.entityType}
            </span>
            {typeof target.amount === 'number' && (
              <span className="font-black text-red-700 text-sm tabular-nums">
                {formatINR(target.amount)}
              </span>
            )}
          </div>
          <p className="text-sm font-bold text-slate-800 break-words">{target.recordName}</p>
          {target.balanceImpactNote && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
              {target.balanceImpactNote}
            </p>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-semibold text-red-700"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {isPersonalCloud ? (
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={confirmChecked}
              onChange={(e) => setConfirmChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
            />
            <span>
              <strong className="flex items-center gap-1 text-slate-900">
                <CheckSquare className="w-3.5 h-3.5 text-red-600" />
                I confirm deleting this record permanently
              </strong>
              Linked bank or cash balances will automatically be recalculated.
            </span>
          </label>
        ) : (
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Enter Admin Password to Delete
            </label>
            <div className="relative">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter Admin password"
                autoFocus
                required
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 text-sm focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-200"
              />
              <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              This action permanently removes the selected record and recalculates linked balances.
            </p>
          </div>
        )}
      </form>
    </ResponsiveModal>
  );
};
