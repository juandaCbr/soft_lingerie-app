const MB = 1024 * 1024;

function setting(name: string, fallback: number, max: number): number {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 && value <= max ? value : fallback;
}

/** Configuración del servidor; valores inválidos mantienen los límites seguros predeterminados. */
export function imageSecurityLimits() {
  return {
    files: setting('IMAGE_UPLOAD_MAX_FILES', 8, 30),
    originalBytes: setting('IMAGE_UPLOAD_MAX_ORIGINAL_MB', 100, 500) * MB,
    fileBytes: setting('IMAGE_UPLOAD_MAX_FILE_MB', 5, 50) * MB,
    requestBytes: setting('IMAGE_UPLOAD_MAX_MB', 20, 100) * MB,
    pixels: setting('IMAGE_UPLOAD_MAX_MEGAPIXELS', 40, 100) * 1_000_000,
    requestsPerMinute: setting('IMAGE_API_REQUESTS_PER_MINUTE', 120, 1000),
    uploadsPerMinute: setting('IMAGE_UPLOADS_PER_MINUTE', 20, 120),
    storageBytes: setting('IMAGE_STORAGE_MAX_MB', 2048, 102400) * MB,
    productBytes: setting('IMAGE_PRODUCT_MAX_MB', 20, 1024) * MB,
    freeBytes: setting('IMAGE_STORAGE_MIN_FREE_MB', 512, 102400) * MB,
  };
}
