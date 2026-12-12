import React, { useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import {
  buildCsvImportPreview,
  CsvImportCandidateRow,
  CsvParseResult,
  parseBankCsvText,
} from '../utils/csvStatementImport';
import { formatINR } from '../utils/finance';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react';

export const StatementImportView: React.FC = () => {
  const { db, canSection, importCsvStatementRows, actionError } = useFinance();
  const canImport = canSection('bankAccounts', 'add');

  const [csvText, setCsvText] = useState('');
  const [parsed, setParsed] = useState<CsvParseResult | null>(null);
  const [columns, setColumns] = useState<CsvParseResult['suggestedColumns']>({
    dateIndex: 0,
    descriptionIndex: 1,
    amountIndex: 2,
    debitIndex: -1,
    creditIndex: -1,
    typeIndex: -1,
  });
  const [targetType, setTargetType] = useState<'bank' | 'credit_card'>('bank');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [candidates, setCandidates] = useState<CsvImportCandidateRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!db) return null;

  const bankAccounts = (db.bankAccounts || []).filter((a) => a.accountStatus !== 'Inactive');
  const creditCards = (db.creditCards || []).filter((c) => c.status !== 'inactive');

  const effectiveTargetId = useMemo(() => {
    if (targetAccountId) return targetAccountId;
    return targetType === 'bank' ? bankAccounts[0]?.id || '' : creditCards[0]?.id || '';
  }, [targetAccountId, targetType, bankAccounts, creditCards]);

  const regeneratePreview = (
    nextParsed: CsvParseResult | null,
    nextCols: CsvParseResult['suggestedColumns'],
    accId: string,
    tType: 'bank' | 'credit_card'
  ) => {
    if (!nextParsed || !accId) {
      setCandidates([]);
      return;
    }
    const list = buildCsvImportPreview(nextParsed, nextCols, db, accId, tType);
    setCandidates(list);
  };

  const handleLoadCsv = (rawText: string) => {
    setErrorMsg(null);
    setResultMsg(null);
    setCsvText(rawText);
    const p = parseBankCsvText(rawText);
    setParsed(p);
    setColumns(p.suggestedColumns);
    regeneratePreview(p, p.suggestedColumns, effectiveTargetId, targetType);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    handleLoadCsv(text);
  };

  const updateRow = (rowId: string, patch: Partial<CsvImportCandidateRow>) => {
    setCandidates((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const selectedRows = candidates.filter((c) => c.selected);
  const dupCount = candidates.filter((c) => c.isDuplicate).length;

  const handleImportSelected = async () => {
    setErrorMsg(null);
    setResultMsg(null);
    if (!canImport) {
      setErrorMsg('You do not have permission to import statement rows into this workspace.');
      return;
    }
    if (!effectiveTargetId) {
      setErrorMsg('Please select a target bank account or credit card.');
      return;
    }
    if (selectedRows.length === 0) {
      setErrorMsg('Select at least one non-duplicate row to import.');
      return;
    }
    setImporting(true);
    const res = await importCsvStatementRows(selectedRows, effectiveTargetId, targetType);
    setImporting(false);
    if (!res.success) {
      setErrorMsg(res.error || actionError || 'Import failed.');
      return;
    }
    setResultMsg(`Imported ${res.importedCount} statement entries safely.`);
    setCsvText('');
    setParsed(null);
    setCandidates([]);
  };

  return (
    <div className="space-y-6">
      <div className="luxury-hero-emerald rounded-3xl p-5 sm:p-6 text-white shadow-sm">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
          Bank &amp; Card Sync
        </span>
        <h2 className="text-xl sm:text-2xl font-extrabold font-display text-white flex items-center gap-2 mt-0.5">
          <FileSpreadsheet className="w-6 h-6 text-[#D4AF37]" />
          <span>CSV Bank &amp; Credit Card Statement Import</span>
        </h2>
        <p className="text-xs sm:text-sm text-emerald-100/90 mt-1">
          Upload or paste a downloaded CSV bank or credit card statement. Automatically flags duplicates and recalculates balances.
        </p>
      </div>

      <div className="rounded-2xl aurora-glass-card p-3.5 text-xs text-[#064E3B] flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
        <span>
          <strong>Privacy First:</strong> All CSV files are parsed directly in your workspace with duplicate detection before anything is saved.
        </span>
      </div>

      {resultMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-bold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{resultMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-bold text-red-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Step 1: Target Account & Upload / Paste */}
      <div className="rounded-2xl aurora-glass-card p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Statement Type</label>
            <select
              value={targetType}
              onChange={(e) => {
                const nextType = e.target.value as 'bank' | 'credit_card';
                const nextAcc =
                  nextType === 'bank' ? bankAccounts[0]?.id || '' : creditCards[0]?.id || '';
                setTargetType(nextType);
                setTargetAccountId(nextAcc);
                regeneratePreview(parsed, columns, nextAcc, nextType);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
            >
              <option value="bank">Bank / Cash Account CSV</option>
              <option value="credit_card">Credit Card Statement CSV</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">
              {targetType === 'bank' ? 'Target Bank / Cash Account' : 'Target Credit Card'}
            </label>
            <select
              value={effectiveTargetId}
              onChange={(e) => {
                setTargetAccountId(e.target.value);
                regeneratePreview(parsed, columns, e.target.value, targetType);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
            >
              {targetType === 'bank'
                ? bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} (Bal: {formatINR(b.currentBalance)})
                    </option>
                  ))
                : creditCards.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.cardName} (•••• {c.last4})
                    </option>
                  ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 cursor-pointer hover:border-emerald-500 transition">
            <Upload className="w-6 h-6 text-emerald-600 mb-2" />
            <span className="text-xs font-bold text-slate-800">Upload .CSV Bank Statement</span>
            <span className="text-[11px] text-slate-500 mt-0.5">Standard CSV exported from your bank portal</span>
            <input type="file" accept=".csv,text/csv" onChange={(e) => void handleFileUpload(e)} className="hidden" />
          </label>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700">Or Paste CSV Rows Directly</label>
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => handleLoadCsv(e.target.value)}
              placeholder={'Date,Description,Debit,Credit\n2026-04-01,Nandini Milk,450,0\n2026-04-02,Salary Credit,0,45000'}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Column Mapping if parsed */}
        {parsed && parsed.headers.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100 text-xs">
            {(
              [
                { key: 'dateIndex', label: 'Date Col' },
                { key: 'descriptionIndex', label: 'Description Col' },
                { key: 'debitIndex', label: 'Debit Col' },
                { key: 'creditIndex', label: 'Credit Col' },
                { key: 'amountIndex', label: 'Single Amount Col' },
              ] as const
            ).map((col) => (
              <div key={col.key}>
                <label className="block font-bold text-slate-600 mb-1">{col.label}</label>
                <select
                  value={columns[col.key]}
                  onChange={(e) => {
                    const nextCols = { ...columns, [col.key]: Number(e.target.value) };
                    setColumns(nextCols);
                    regeneratePreview(parsed, nextCols, effectiveTargetId, targetType);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value={-1}>None</option>
                  {parsed.headers.map((h, i) => (
                    <option key={`${h}-${i}`} value={i}>
                      {i + 1}: {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Step 2: Review & Import Preview Table */}
      {candidates.length > 0 && (
        <div className="rounded-2xl aurora-glass-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Preview &amp; Duplicate Check ({candidates.length} rows found · {dupCount} duplicates flagged)
              </h3>
              <p className="text-xs text-slate-500">
                Unchecked duplicates will be skipped automatically. Edit payees or categories before importing.
              </p>
            </div>
            <button
              type="button"
              disabled={importing || selectedRows.length === 0}
              onClick={() => void handleImportSelected()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{importing ? 'Importing...' : `Import ${selectedRows.length} Selected`}</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2 pr-2">Use</th>
                  <th className="py-2 pr-2">Date</th>
                  <th className="py-2 pr-2">Payee / Description</th>
                  <th className="py-2 pr-2">Type</th>
                  <th className="py-2 pr-2">Category</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidates.map((row) => (
                  <tr key={row.rowId} className={row.isDuplicate ? 'bg-amber-50/50' : ''}>
                    <td className="py-2 pr-2">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(e) => updateRow(row.rowId, { selected: e.target.checked })}
                      />
                    </td>
                    <td className="py-2 pr-2 whitespace-nowrap font-medium text-slate-700">{row.date}</td>
                    <td className="py-2 pr-2 min-w-[180px]">
                      <input
                        value={row.payee}
                        onChange={(e) => updateRow(row.rowId, { payee: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold"
                      />
                      {row.isDuplicate && (
                        <p className="text-[10px] font-bold text-amber-700 mt-0.5">{row.duplicateReason}</p>
                      )}
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        value={row.type}
                        onChange={(e) =>
                          updateRow(row.rowId, { type: e.target.value as 'debit' | 'credit' })
                        }
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold"
                      >
                        <option value="debit">Debit (-)</option>
                        <option value="credit">Credit (+)</option>
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      {row.type === 'debit' ? (
                        <select
                          value={row.categoryId}
                          onChange={(e) => {
                            const cat = db.categories.find((c) => c.id === e.target.value);
                            updateRow(row.rowId, {
                              categoryId: e.target.value,
                              categoryName: cat?.name || row.categoryName,
                            });
                          }}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
                        >
                          {db.categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-emerald-700 font-bold">Income</span>
                      )}
                    </td>
                    <td className="py-2 text-right font-extrabold tabular-nums">
                      {formatINR(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
