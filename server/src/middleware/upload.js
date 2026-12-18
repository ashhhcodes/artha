import path from 'node:path';
import multer from 'multer';
import { AppError } from '../utils/errors.js';

const ALLOWED_EXTENSIONS = new Set(['.csv', '.json']);
const ALLOWED_MIME_TYPES = new Set([
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'text/plain',
  'application/json',
  'text/json',
  'application/octet-stream',
]);

/**
 * Configures Multer memoryStorage with file size cap and strict .csv/.json allowlist.
 * @param {{ MAX_UPLOAD_MB: number }} env
 */
export function createUploadMiddleware(env) {
  const maxBytes = Math.round(env.MAX_UPLOAD_MB * 1024 * 1024);

  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxBytes,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const mime = (file.mimetype || '').toLowerCase();

      if (!ALLOWED_EXTENSIONS.has(ext)) {
        cb(
          new AppError(
            400,
            'INVALID_FILE_EXTENSION',
            `Unsupported file extension "${ext || '(none)'}". Only .csv and .json files are accepted.`
          )
        );
        return;
      }

      if (mime && !ALLOWED_MIME_TYPES.has(mime)) {
        cb(
          new AppError(
            400,
            'INVALID_FILE_MIME',
            `Unsupported MIME type "${mime}" for FOCUS billing upload.`
          )
        );
        return;
      }

      cb(null, true);
    },
  });
}
