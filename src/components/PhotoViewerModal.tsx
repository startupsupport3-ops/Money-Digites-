import React, { useEffect, useRef, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { DocumentPhoto } from '../types/finance';
import { getISTTimestamp } from '../utils/dateIST';
import { ResolvedImage, useResolvedMediaUrl } from './ResolvedImage';
import { Camera, Image, Trash2, X, Download, Loader2 } from 'lucide-react';

interface PhotoViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  photos: DocumentPhoto[];
  onSavePhotos: (updatedPhotos: DocumentPhoto[]) => Promise<boolean | void> | void;
  documentType: DocumentPhoto['type'];
}

export const PhotoViewerModal: React.FC<PhotoViewerModalProps> = ({
  isOpen,
  onClose,
  title,
  photos,
  onSavePhotos,
  documentType,
}) => {
  const { uploadPhoto } = useFinance();

  useBackOverlay(isOpen, onClose);
  const [selectedPhoto, setSelectedPhoto] = useState<DocumentPhoto | null>(
    photos.length > 0 ? photos[0] : null
  );
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (photos.length === 0) {
      setSelectedPhoto(null);
      return;
    }
    setSelectedPhoto((prev) => {
      if (prev && photos.some((p) => p.id === prev.id)) {
        return photos.find((p) => p.id === prev.id) || photos[0];
      }
      return photos[0];
    });
  }, [isOpen, photos]);

  const resolvedSelectedUrl = useResolvedMediaUrl(selectedPhoto?.url);

  if (!isOpen) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please select an image file (JPG, PNG, WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Image file size must be under 10MB.');
      return;
    }

    setError(null);
    setUploading(true);

    try {
      const result = await uploadPhoto(file, documentType);
      if (result) {
        const newPhoto: DocumentPhoto = {
          id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: documentType,
          name: file.name,
          url: result.url,
          uploadedAt: getISTTimestamp(),
        };
        const updated = [...photos, newPhoto];
        const saveRes = await onSavePhotos(updated);
        if (saveRes === false) {
          setError('Photo captured locally, but saving record failed. Please try again.');
        } else {
          setSelectedPhoto(newPhoto);
        }
      } else {
        setError('Failed to save photo. Please try again.');
      }
    } catch (err: any) {
      setError(err.message || 'Upload error');
    } finally {
      setUploading(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    const updated = photos.filter((p) => p.id !== photoId);
    const saveRes = await onSavePhotos(updated);
    if (saveRes === false) {
      setError('Failed to remove photograph.');
      return;
    }
    setSelectedPhoto(updated.length > 0 ? updated[0] : null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-xs">
      <div className="flex flex-col h-[90vh] max-h-[750px] w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50">
          <div>
            <h3 className="text-base font-bold text-slate-800">{title}</h3>
            <p className="text-xs text-slate-500">
              {photos.length} {photos.length === 1 ? 'document' : 'documents'} attached
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close photo viewer"
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-200 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Main Preview Area */}
        <div className="flex-1 overflow-auto p-4 bg-slate-900 flex items-center justify-center relative">
          {selectedPhoto ? (
            <div className="relative max-h-full max-w-full flex flex-col items-center">
              <ResolvedImage
                src={selectedPhoto.url}
                alt={selectedPhoto.name}
                className="max-h-[50vh] sm:max-h-[55vh] max-w-full object-contain rounded-lg shadow-md"
              />
              <div className="mt-2 text-xs text-slate-300 text-center flex items-center gap-3">
                <span>{selectedPhoto.name}</span>
                {selectedPhoto.url.startsWith('offline-media://') && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                    Saved Offline (Pending Sync)
                  </span>
                )}
                {resolvedSelectedUrl && (
                  <a
                    href={resolvedSelectedUrl}
                    download={selectedPhoto.name || 'document.jpg'}
                    className="text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> Save Copy
                  </a>
                )}
              </div>
            </div>
          ) : (
            <div className="text-center text-slate-400 p-8">
              <Image className="w-16 h-16 mx-auto mb-3 opacity-40 text-slate-300" />
              <p className="text-sm font-medium">No photographs attached yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Take a photo with your mobile camera or pick from gallery below
              </p>
            </div>
          )}

          {uploading && (
            <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-white">
              <Loader2 className="w-8 h-8 animate-spin text-emerald-400 mb-2" />
              <span className="text-sm font-medium">Saving photograph...</span>
            </div>
          )}
        </div>

        {error && (
          <div className="px-4 py-2 bg-red-50 text-red-700 text-xs border-t border-red-200">
            {error}
          </div>
        )}

        {/* Thumbnails list */}
        {photos.length > 0 && (
          <div className="px-4 py-2 border-t border-slate-200 bg-white flex items-center gap-2 overflow-x-auto">
            {photos.map((p) => (
              <div
                key={p.id}
                onClick={() => setSelectedPhoto(p)}
                className={`group relative h-16 w-16 shrink-0 rounded-lg overflow-hidden border-2 cursor-pointer transition ${
                  selectedPhoto?.id === p.id
                    ? 'border-emerald-600 ring-2 ring-emerald-200'
                    : 'border-slate-200 hover:border-slate-400'
                }`}
              >
                <ResolvedImage src={p.url} alt={p.name} className="h-full w-full object-cover" />
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeletePhoto(p.id);
                  }}
                  className="absolute top-1 right-1 p-1 bg-red-600 text-white rounded-full opacity-80 hover:opacity-100 shadow transition"
                  title="Delete this photo"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Upload Action Bar */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            {/* Camera Input */}
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleFileUpload}
            />
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={uploading}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow hover:bg-emerald-700 transition"
            >
              <Camera className="w-4 h-4" />
              <span>Camera</span>
            </button>

            {/* Gallery Input */}
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileUpload}
              data-testid="photo-gallery-input"
            />
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              disabled={uploading}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              <Image className="w-4 h-4 text-slate-500" />
              <span>Gallery</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto rounded-xl px-4 py-2 text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-200 transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
