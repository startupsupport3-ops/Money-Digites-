import React, { useEffect, useState } from 'react';
import { auth } from '../firebase';
import {
  FIRESTORE_ATTACHMENT_PREFIX,
  resolveUserAttachmentDataUrl,
} from '../services/userFirestoreDb';
import {
  getMemoryCachedMediaDataUrl,
  getOfflineMediaItem,
  saveOfflineMediaItem,
} from '../utils/offlineDb';
import { getISTTimestamp } from '../utils/dateIST';

export function useResolvedMediaUrl(src?: string | null): string | null {
  const [resolved, setResolved] = useState<string | null>(() => {
    if (!src) return null;
    if (src.startsWith('offline-media://')) {
      const id = src.slice('offline-media://'.length);
      return getMemoryCachedMediaDataUrl(id);
    }
    if (src.startsWith(FIRESTORE_ATTACHMENT_PREFIX)) {
      const id = src.slice(FIRESTORE_ATTACHMENT_PREFIX.length);
      return getMemoryCachedMediaDataUrl(id);
    }
    return src;
  });

  useEffect(() => {
    let cancelled = false;
    if (!src) {
      setResolved(null);
      return;
    }

    if (src.startsWith(FIRESTORE_ATTACHMENT_PREFIX)) {
      const attId = src.slice(FIRESTORE_ATTACHMENT_PREFIX.length);
      const mem = getMemoryCachedMediaDataUrl(attId);
      if (mem) {
        setResolved(mem);
        return;
      }
      const uid = auth.currentUser?.uid;
      if (!uid) {
        getOfflineMediaItem(attId)
          .then((item) => {
            if (!cancelled) setResolved(item?.dataUrl || null);
          })
          .catch(() => {
            if (!cancelled) setResolved(null);
          });
        return () => {
          cancelled = true;
        };
      }
      resolveUserAttachmentDataUrl(uid, src)
        .then(async (dataUrl) => {
          if (dataUrl) {
            await saveOfflineMediaItem({
              id: attId,
              documentType: 'general',
              filename: `${attId}.jpg`,
              mimeType: 'image/jpeg',
              dataUrl,
              uploadedUrl: src,
              status: 'uploaded',
              createdAt: getISTTimestamp(),
            }).catch(() => {});
          }
          if (!cancelled) setResolved(dataUrl || null);
        })
        .catch(() => {
          if (!cancelled) setResolved(null);
        });

      return () => {
        cancelled = true;
      };
    }

    if (!src.startsWith('offline-media://')) {
      setResolved(src);
      return;
    }

    const mediaId = src.slice('offline-media://'.length);
    const mem = getMemoryCachedMediaDataUrl(mediaId);
    if (mem) {
      setResolved(mem);
      return;
    }

    getOfflineMediaItem(mediaId)
      .then((item) => {
        if (!cancelled) {
          setResolved(item?.uploadedUrl || item?.dataUrl || null);
        }
      })
      .catch(() => {
        if (!cancelled) setResolved(null);
      });

    return () => {
      cancelled = true;
    };
  }, [src]);

  return resolved;
}

interface ResolvedImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
}

export const ResolvedImage: React.FC<ResolvedImageProps> = ({ src, alt, ...rest }) => {
  const resolvedUrl = useResolvedMediaUrl(src);

  if (!resolvedUrl) {
    return (
      <div className="flex items-center justify-center bg-slate-800 text-slate-400 text-xs rounded-lg p-4 min-h-[64px]">
        Loading photo...
      </div>
    );
  }

  return <img src={resolvedUrl} alt={alt} {...rest} />;
};
