import {
  NotificationSoundSettings,
  UploadedNotificationSound,
} from '../types/finance';

export const DEFAULT_SOUND_ID = 'default_chime';

export const DEFAULT_NOTIFICATION_SOUND: NotificationSoundSettings = {
  activeSoundId: DEFAULT_SOUND_ID,
  activeSoundUrl: null,
  activeSoundName: 'Default Two-Note Chime',
  uploadedSounds: [],
};

export const ALLOWED_MP3_MIME_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/x-mpeg',
  'audio/mpeg3',
  'audio/x-mp3',
] as const;

export const MAX_MP3_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export function sanitizeNotificationSoundUrl(rawUrl?: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.includes('..') || trimmed.startsWith('//')) return null;
  if (!/^\/api\/uploads\/sounds\/[a-zA-Z0-9._-]+\.mp3$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function validateMp3FileMeta(
  mimeType: string,
  filename: string,
  sizeBytes: number
): { valid: boolean; error?: string } {
  const cleanMime = (mimeType || '').toLowerCase().trim();
  const cleanName = (filename || '').toLowerCase().trim();
  const hasMp3Ext = cleanName.endsWith('.mp3');
  const hasMp3Mime = ALLOWED_MP3_MIME_TYPES.includes(cleanMime as any);

  if (!hasMp3Ext && !hasMp3Mime) {
    return {
      valid: false,
      error: 'Only MP3 audio files (.mp3) are supported.',
    };
  }
  if (cleanMime && !hasMp3Mime && cleanMime !== 'application/octet-stream') {
    return {
      valid: false,
      error: 'Unsupported audio format. Please upload a valid .mp3 audio file.',
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return {
      valid: false,
      error: 'Selected MP3 file appears to be empty.',
    };
  }
  if (sizeBytes > MAX_MP3_SIZE_BYTES) {
    return {
      valid: false,
      error: 'MP3 file is too large. Maximum allowed size is 5 MB.',
    };
  }
  return { valid: true };
}

/**
 * Verifies MP3/ID3 magic bytes:
 * - ID3v2 header (`ID3` = 0x49 0x44 0x33)
 * - Or MPEG ADTS/MP3 frame sync (`0xFF` followed by `(b & 0xE0) === 0xE0` with valid MPEG version/layer bits)
 */
export function isValidMp3Buffer(buffer: Uint8Array): boolean {
  if (!buffer || buffer.length < 4) return false;

  // Check ID3v2 header at start
  if (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) {
    return true;
  }

  // Scan initial bytes for valid MPEG frame sync header (skipping optional zero padding)
  const scanLimit = Math.min(buffer.length - 1, 4096);
  for (let i = 0; i < scanLimit; i++) {
    if (buffer[i] === 0xff && (buffer[i + 1] & 0xe0) === 0xe0) {
      const versionBits = (buffer[i + 1] >> 3) & 0x03;
      const layerBits = (buffer[i + 1] >> 1) & 0x03;
      // versionBits !== 1 (reserved) and layerBits === 1 (Layer III = MP3) or valid MPEG audio layer
      if (versionBits !== 1 && layerBits !== 0) {
        return true;
      }
    }
  }

  return false;
}

export function sanitizeSoundDisplayName(rawName: string): string {
  const base = (rawName || 'notification.mp3')
    .replace(/^.*[/\\]/, '')
    .replace(/\.mp3$/i, '')
    .replace(/[^a-zA-Z0-9 _.-]/g, '')
    .trim();
  return (base || 'Custom Notification Sound').slice(0, 80);
}

export function mergeNotificationSoundWithDefaults(
  raw?: Partial<NotificationSoundSettings> | null
): NotificationSoundSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_NOTIFICATION_SOUND,
      uploadedSounds: [],
    };
  }

  const uploadedSounds: UploadedNotificationSound[] = Array.isArray(raw.uploadedSounds)
    ? raw.uploadedSounds
        .filter((item): item is UploadedNotificationSound => Boolean(item && typeof item === 'object'))
        .map((item) => {
          const safeUrl = sanitizeNotificationSoundUrl(item.url);
          if (!safeUrl || typeof item.id !== 'string' || !item.id.trim()) return null;
          return {
            id: item.id.trim(),
            name: sanitizeSoundDisplayName(item.name || 'Notification Sound'),
            url: safeUrl,
            sizeBytes: Number.isFinite(Number(item.sizeBytes)) ? Math.max(0, Number(item.sizeBytes)) : 0,
            uploadedAt:
              typeof item.uploadedAt === 'string' && item.uploadedAt
                ? item.uploadedAt
                : new Date().toISOString(),
          };
        })
        .filter((item): item is UploadedNotificationSound => Boolean(item))
    : [];

  const requestedId =
    typeof raw.activeSoundId === 'string' && raw.activeSoundId.trim()
      ? raw.activeSoundId.trim()
      : DEFAULT_SOUND_ID;

  if (requestedId !== DEFAULT_SOUND_ID) {
    const matched = uploadedSounds.find((s) => s.id === requestedId);
    if (matched) {
      return {
        activeSoundId: matched.id,
        activeSoundUrl: matched.url,
        activeSoundName: matched.name,
        uploadedSounds,
        updatedAt: raw.updatedAt,
      };
    }
  }

  // Also tolerate a direct activeSoundUrl if sound list wasn't stripped on public payload
  if (requestedId !== DEFAULT_SOUND_ID && raw.activeSoundUrl) {
    const safeActiveUrl = sanitizeNotificationSoundUrl(raw.activeSoundUrl);
    if (safeActiveUrl) {
      return {
        activeSoundId: requestedId,
        activeSoundUrl: safeActiveUrl,
        activeSoundName:
          typeof raw.activeSoundName === 'string' && raw.activeSoundName.trim()
            ? raw.activeSoundName.trim().slice(0, 80)
            : 'Custom Notification Sound',
        uploadedSounds,
        updatedAt: raw.updatedAt,
      };
    }
  }

  return {
    activeSoundId: DEFAULT_SOUND_ID,
    activeSoundUrl: null,
    activeSoundName: DEFAULT_NOTIFICATION_SOUND.activeSoundName,
    uploadedSounds,
    updatedAt: raw.updatedAt,
  };
}
