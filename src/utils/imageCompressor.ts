import type React from 'react';

/**
 * High-performance, memory-efficient client-side image compression utility.
 * Resizes large images (screenshots, high-res photos) and encodes them to WebP (or JPEG fallback)
 * keeping file sizes down to ~30KB - 80KB while retaining crisp readability for text/screenshots.
 */

export interface CompressedImageResult {
  dataUrl: string;
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
  format: 'image/webp' | 'image/jpeg';
  compressionRatio: number;
}

export interface CompressionOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  preferredFormat?: 'image/webp' | 'image/jpeg';
}

const DEFAULT_OPTIONS: CompressionOptions = {
  maxWidth: 1200,
  maxHeight: 1200,
  quality: 0.82,
  preferredFormat: 'image/webp',
};

/**
 * Compresses an image File or Blob using an off-screen HTML5 Canvas.
 */
export async function compressImageBlob(
  fileOrBlob: Blob | File,
  options: CompressionOptions = {}
): Promise<CompressedImageResult> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const originalSize = fileOrBlob.size;

  const objectUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(fileOrBlob) : null;

  return new Promise((resolve, reject) => {
    const img = new Image();

    const cleanupObjectUrl = () => {
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {}
      }
    };

    img.onerror = () => {
      cleanupObjectUrl();
      reject(new Error('Format gambar tidak dapat diproses'));
    };

    img.onload = () => {
      cleanupObjectUrl();
      try {
        let { width, height } = img;
        const maxWidth = opts.maxWidth || 1200;
        const maxHeight = opts.maxHeight || 1200;

        if (width > maxWidth || height > maxHeight) {
          const widthRatio = maxWidth / width;
          const heightRatio = maxHeight / height;
          const bestRatio = Math.min(widthRatio, heightRatio);
          width = Math.max(1, Math.round(width * bestRatio));
          height = Math.max(1, Math.round(height * bestRatio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);

        const ctx = canvas.getContext('2d', { alpha: opts.preferredFormat !== 'image/jpeg' });
        if (!ctx) {
          throw new Error('Gagal mendapatkan konteks render 2D canvas');
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let format: 'image/webp' | 'image/jpeg' =
          opts.preferredFormat === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
        let dataUrl = canvas.toDataURL(format, opts.quality);

        if (format === 'image/webp' && !dataUrl.startsWith('data:image/webp')) {
          format = 'image/jpeg';
          dataUrl = canvas.toDataURL('image/jpeg', opts.quality);
        }

        // Release canvas backing store immediately
        canvas.width = 0;
        canvas.height = 0;

        const base64Length = dataUrl.length - (dataUrl.indexOf(',') + 1);
        const compressedSize = Math.round((base64Length * 3) / 4);
        const compressionRatio = Number(
          ((1 - compressedSize / Math.max(originalSize, 1)) * 100).toFixed(1)
        );

        resolve({
          dataUrl,
          originalSize,
          compressedSize,
          width,
          height,
          format,
          compressionRatio: Math.max(0, compressionRatio),
        });
      } catch (err) {
        reject(err);
      }
    };

    if (objectUrl) {
      img.src = objectUrl;
    } else {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca data gambar dari clipboard/file'));
      reader.onload = () => {
        img.src = reader.result as string;
      };
      reader.readAsDataURL(fileOrBlob);
    }
  });
}

/**
 * Extracts an image Blob from a ClipboardEvent (Ctrl+V) if present.
 */
export function extractImageFromClipboardEvent(event: React.ClipboardEvent | ClipboardEvent): File | null {
  const items = event.clipboardData?.items;
  if (!items) return null;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }

  return null;
}

/**
 * Formats byte size into clean human-readable unit.
 */
export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
