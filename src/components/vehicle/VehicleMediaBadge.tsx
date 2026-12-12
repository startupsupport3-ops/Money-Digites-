import React, { useEffect, useState } from 'react';
import { useFinance } from '../../context/FinanceContext';
import { ResponsiveModal } from '../ResponsiveModal';
import { FileText, Image as ImageIcon, Loader2, Paperclip, Upload, X } from 'lucide-react';

interface VehicleAttachmentInputProps {
  label: string;
  url?: string;
  fileName?: string;
  documentType: string;
  accept?: string;
  onChange: (next: { url?: string; fileName?: string }) => void;
}

export const VehicleAttachmentInput: React.FC<VehicleAttachmentInputProps> = ({
  label,
  url,
  fileName,
  documentType,
  accept = 'image/*,application/pdf',
  onChange,
}) => {
  const { uploadPhoto } = useFinance();
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErr(null);
    try {
      const res = await uploadPhoto(file, documentType);
      if (res?.url) {
        onChange({ url: res.url, fileName: res.name || file.name });
      } else {
        setErr('Unable to upload file. Please try a smaller image or PDF.');
      }
    } catch {
      setErr('Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-bold text-[#173B32]">{label}</label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] hover:bg-[#EEF3F0] text-xs font-bold text-[#173B32] cursor-pointer min-h-[44px] transition">
          {uploading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#087F5B]" />
          ) : (
            <Upload className="w-3.5 h-3.5 text-[#087F5B]" />
          )}
          <span>{uploading ? 'Uploading...' : url ? 'Replace File' : 'Upload Photo / PDF'}</span>
          <input
            type="file"
            accept={accept}
            onChange={handleFileChange}
            className="hidden"
            disabled={uploading}
          />
        </label>
        {url && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#087F5B]/30 bg-[#EEF3F0] text-xs font-semibold text-[#173B32]">
            <Paperclip className="w-3.5 h-3.5 text-[#087F5B]" />
            <span className="max-w-[160px] truncate">{fileName || 'Attached file'}</span>
            <button
              type="button"
              onClick={() => onChange({ url: undefined, fileName: undefined })}
              aria-label="Remove attachment"
              className="p-0.5 rounded hover:bg-white text-slate-500 hover:text-red-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
      {err && <p className="text-[11px] font-semibold text-red-600">{err}</p>}
    </div>
  );
};

interface VehicleAttachmentViewerButtonProps {
  url?: string;
  fileName?: string;
  label?: string;
}

export const VehicleAttachmentViewerButton: React.FC<VehicleAttachmentViewerButtonProps> = ({
  url,
  fileName,
  label = 'View File',
}) => {
  const { resolveMediaUrl } = useFinance();
  const [open, setOpen] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !url) return;
    let active = true;
    setLoading(true);
    void resolveMediaUrl(url)
      .then((res) => {
        if (active) setResolvedUrl(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, url, resolveMediaUrl]);

  if (!url) return null;

  const isPdf =
    (fileName || url).toLowerCase().includes('.pdf') ||
    (resolvedUrl || '').startsWith('data:application/pdf');

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E3EAE5] bg-[#F8FAF8] hover:bg-[#EEF3F0] text-[11px] font-bold text-[#087F5B] transition"
      >
        {isPdf ? <FileText className="w-3.5 h-3.5" /> : <ImageIcon className="w-3.5 h-3.5" />}
        <span>{label}</span>
      </button>

      {open && (
        <ResponsiveModal
          isOpen={open}
          onClose={() => setOpen(false)}
          maxWidthClass="max-w-2xl"
          title={fileName || 'Attached Receipt / Document'}
          subtitle="Stored securely in your finance workspace"
        >
          {loading ? (
            <div className="flex items-center justify-center py-12 text-slate-500 gap-2 text-sm">
              <Loader2 className="w-5 h-5 animate-spin text-[#087F5B]" />
              <span>Loading attachment...</span>
            </div>
          ) : !resolvedUrl ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Attachment unavailable offline or pending upload.
            </div>
          ) : isPdf ? (
            <div className="space-y-3">
              <iframe
                src={resolvedUrl}
                title={fileName || 'PDF Document'}
                className="w-full h-[65vh] rounded-xl border border-[#E3EAE5]"
              />
              <a
                href={resolvedUrl}
                download={fileName || 'document.pdf'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#087F5B] text-white text-xs font-bold"
              >
                Download PDF
              </a>
            </div>
          ) : (
            <div className="space-y-3">
              <img
                src={resolvedUrl}
                alt={fileName || 'Uploaded attachment'}
                className="max-h-[65vh] mx-auto rounded-xl border border-[#E3EAE5] object-contain"
              />
              <div className="text-right">
                <a
                  href={resolvedUrl}
                  download={fileName || 'attachment.jpg'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#087F5B] text-white text-xs font-bold"
                >
                  Download Image
                </a>
              </div>
            </div>
          )}
        </ResponsiveModal>
      )}
    </>
  );
};
