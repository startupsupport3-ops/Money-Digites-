import React, { useMemo, useState } from 'react';
import { useFinance } from '../../context/FinanceContext';
import {
  FamilyFinanceDB,
  VehicleDocumentRecord,
  VehicleDocumentType,
  VehicleProfile,
} from '../../types/finance';
import { formatINR } from '../../utils/finance';
import { getISTDateString } from '../../utils/dateIST';
import { VEHICLE_DOCUMENT_LABELS, evaluateVehicleDocument } from '../../utils/vehicleFinance';
import { AdminDeleteModal, DeleteTargetInfo } from '../AdminDeleteModal';
import { VehicleAttachmentInput, VehicleAttachmentViewerButton } from './VehicleMediaBadge';
import { Edit3, FileText, Plus, Trash2 } from 'lucide-react';

interface VehicleDocumentsTabProps {
  db: FamilyFinanceDB;
  vehicles: VehicleProfile[];
  selectedVehicleId: string;
}

export const VehicleDocumentsTab: React.FC<VehicleDocumentsTabProps> = ({
  db,
  vehicles,
  selectedVehicleId,
}) => {
  const { saveVehicleDocument, deleteVehicleDocument, canSection } = useFinance();
  const defaultVeh =
    (selectedVehicleId !== 'all'
      ? vehicles.find((v) => v.id === selectedVehicleId)
      : vehicles.find((v) => v.status === 'active') || vehicles[0]) || null;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState(defaultVeh?.id || '');
  const [documentType, setDocumentType] = useState<VehicleDocumentType>('insurance');
  const [title, setTitle] = useState('');
  const [documentNumber, setDocumentNumber] = useState('');
  const [providerName, setProviderName] = useState('');
  const [issueDate, setIssueDate] = useState(getISTDateString());
  const [expiryDate, setExpiryDate] = useState('');
  const [feeAmount, setFeeAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [bankAccountId, setBankAccountId] = useState(db.bankAccounts[0]?.id || 'acc-cash');
  const [recordAsExpense, setRecordAsExpense] = useState(false);
  const [alertDaysCsv, setAlertDaysCsv] = useState('30, 15, 7, 1');
  const [fileUrl, setFileUrl] = useState<string | undefined>(undefined);
  const [fileName, setFileName] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const handleEdit = (doc: VehicleDocumentRecord) => {
    setEditingId(doc.id);
    setVehicleId(doc.vehicleId);
    setDocumentType(doc.documentType);
    setTitle(doc.title);
    setDocumentNumber(doc.documentNumber || '');
    setProviderName(doc.providerName || '');
    setIssueDate(doc.issueDate || getISTDateString());
    setExpiryDate(doc.expiryDate || '');
    setFeeAmount(doc.feeAmount !== undefined ? String(doc.feeAmount) : '');
    setPaymentMethod(doc.paymentMethod || 'UPI');
    setBankAccountId(doc.bankAccountId || db.bankAccounts[0]?.id || 'acc-cash');
    setRecordAsExpense(Boolean(doc.recordAsExpense));
    setAlertDaysCsv((doc.alertDaysBefore || [30, 15, 7, 1]).join(', '));
    setFileUrl(doc.fileUrl);
    setFileName(doc.fileName);
    setNotes(doc.notes || '');
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDocumentNumber('');
    setProviderName('');
    setExpiryDate('');
    setFeeAmount('');
    setRecordAsExpense(false);
    setFileUrl(undefined);
    setFileName(undefined);
    setNotes('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetVehId = vehicleId || defaultVeh?.id;
    if (!targetVehId) return;
    setSaving(true);
    try {
      const alertDays = alertDaysCsv
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n) && n >= 0);

      const feeNum = feeAmount !== '' ? Number(feeAmount) : undefined;
      const ok = await saveVehicleDocument({
        id: editingId || undefined,
        vehicleId: targetVehId,
        documentType,
        title: title.trim() || VEHICLE_DOCUMENT_LABELS[documentType],
        documentNumber: documentNumber.trim(),
        providerName: providerName.trim(),
        issueDate: issueDate || undefined,
        expiryDate: expiryDate || undefined,
        feeAmount: feeNum,
        paymentMethod,
        bankAccountId: paymentMethod === 'Cash' ? 'acc-cash' : bankAccountId,
        recordAsExpense: Boolean(recordAsExpense && feeNum && feeNum > 0),
        alertDaysBefore: alertDays,
        fileUrl,
        fileName,
        notes: notes.trim(),
      });
      if (ok) resetForm();
    } finally {
      setSaving(false);
    }
  };

  const visibleDocs = useMemo(() => {
    const vehMap = new Map(vehicles.map((v) => [v.id, v]));
    return (db.vehicleDocuments || [])
      .filter((d) => selectedVehicleId === 'all' || d.vehicleId === selectedVehicleId)
      .map((d) => {
        const vehicle = vehMap.get(d.vehicleId);
        return {
          doc: d,
          vehicle,
          evaluated: evaluateVehicleDocument(d, vehicle),
        };
      })
      .sort((a, b) => (a.doc.expiryDate || '9999').localeCompare(b.doc.expiryDate || '9999'));
  }, [db.vehicleDocuments, vehicles, selectedVehicleId]);

  return (
    <div className="space-y-5">
      {canSection('vehicles', 'add') && vehicles.length > 0 && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-[#E3EAE5] bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-[#173B32] flex items-center gap-2">
              <FileText className="w-4 h-4 text-purple-600" />
              <span>
                {editingId ? 'Edit Vehicle Document' : 'Add Vehicle Document & Expiry Alert'}
              </span>
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-bold text-slate-500 hover:underline"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Vehicle *</label>
              <select
                value={vehicleId || defaultVeh?.id || ''}
                onChange={(e) => setVehicleId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Document Category *
              </label>
              <select
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value as VehicleDocumentType)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {Object.entries(VEHICLE_DOCUMENT_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Title / Policy Name *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. HDFC Ergo Comprehensive Policy"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Document / Policy Number
              </label>
              <input
                type="text"
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                placeholder="POL-2026-..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Provider / RTO Authority
              </label>
              <input
                type="text"
                value={providerName}
                onChange={(e) => setProviderName(e.target.value)}
                placeholder="RTO / Acko / New India"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Issue Date</label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Expiry Date</label>
              <input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Alert Lead Days
              </label>
              <input
                type="text"
                value={alertDaysCsv}
                onChange={(e) => setAlertDaysCsv(e.target.value)}
                placeholder="30, 15, 7, 1"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Fee / Premium Paid (Optional ₹)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={feeAmount}
                onChange={(e) => {
                  setFeeAmount(e.target.value);
                  if (Number(e.target.value) > 0 && !editingId) setRecordAsExpense(true);
                }}
                placeholder="Optional ₹"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {Number(feeAmount || 0) > 0 && (
              <>
                <div>
                  <label className="block text-xs font-bold text-[#173B32] mb-1">
                    Payment Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cash">Cash</option>
                  </select>
                </div>
                {paymentMethod !== 'Cash' && (
                  <div>
                    <label className="block text-xs font-bold text-[#173B32] mb-1">Account</label>
                    <select
                      value={bankAccountId}
                      onChange={(e) => setBankAccountId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      {db.bankAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <VehicleAttachmentInput
                label="Upload Image / PDF Copy"
                url={fileUrl}
                fileName={fileName}
                documentType="vehicle_document"
                onChange={(next) => {
                  setFileUrl(next.url);
                  setFileName(next.fileName);
                }}
              />
              {Number(feeAmount || 0) > 0 && (
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[#173B32] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recordAsExpense}
                    onChange={(e) => setRecordAsExpense(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#087F5B]"
                  />
                  <span>Sync Fee to Kutumba Finance Expenses</span>
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#06684A] text-white text-xs font-bold min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'Saving...' : editingId ? 'Update Document' : 'Save Document'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Documents List */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white divide-y divide-[#EEF3F0]">
        {visibleDocs.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            No vehicle documents stored yet. Add RC, Insurance, PUC, Licence, or Warranty cards
            above.
          </p>
        ) : (
          visibleDocs.map(({ doc, vehicle, evaluated }) => (
            <div
              key={doc.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#F8FAF8]"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-[#173B32] text-sm">
                    {vehicle?.name} — {doc.title}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold text-[10px]">
                    {VEHICLE_DOCUMENT_LABELS[doc.documentType]}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold text-[10px] uppercase ${
                      evaluated.status === 'expired'
                        ? 'bg-red-100 text-red-700'
                        : evaluated.status === 'expiring_soon'
                          ? 'bg-amber-100 text-amber-800'
                          : evaluated.status === 'valid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {evaluated.status === 'expired'
                      ? `Expired (${Math.abs(evaluated.daysRemaining || 0)}d ago)`
                      : evaluated.status === 'expiring_soon'
                        ? `Expiring in ${evaluated.daysRemaining}d`
                        : evaluated.status === 'valid'
                          ? `Valid (${evaluated.daysRemaining}d left)`
                          : 'No Expiry'}
                  </span>
                </div>
                <p className="text-slate-500">
                  {doc.documentNumber ? `No: ${doc.documentNumber} • ` : ''}
                  {doc.providerName ? `${doc.providerName} • ` : ''}
                  {doc.issueDate ? `Issued: ${doc.issueDate} • ` : ''}
                  {doc.expiryDate ? `Expires: ${doc.expiryDate}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <VehicleAttachmentViewerButton
                  url={doc.fileUrl}
                  fileName={doc.fileName}
                  label="View Doc"
                />
                {typeof doc.feeAmount === 'number' && doc.feeAmount > 0 && (
                  <span className="font-black text-[#173B32] tabular-nums">
                    {formatINR(doc.feeAmount)}
                  </span>
                )}
                {canSection('vehicles', 'edit') && (
                  <button
                    type="button"
                    onClick={() => handleEdit(doc)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-[#047857] hover:bg-[#F4FBF7]"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                )}
                {canSection('vehicles', 'delete') && (
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({
                        id: doc.id,
                        entityType: 'Vehicle Document',
                        recordName: `${vehicle?.name || 'Vehicle'} — ${doc.title}`,
                        amount: doc.feeAmount,
                        balanceImpactNote: doc.linkedExpenseId
                          ? 'Deleting reverses the linked document renewal expense.'
                          : undefined,
                      })
                    }
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={deleteVehicleDocument}
      />
    </div>
  );
};
