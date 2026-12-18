import path from 'node:path';
import { AppError } from '../utils/errors.js';
import { ingestFocusBuffer, ingestSampleDataset } from '../services/ingestService.js';

export async function uploadDataset(req, res) {
  if (!req.file) {
    throw new AppError(400, 'MISSING_FILE', 'Multipart file field "file" is required');
  }

  const ext = path.extname(req.file.originalname || '').toLowerCase();
  const format = ext === '.json' ? 'json' : 'csv';

  // User uploads are always marked non-synthetic regardless of client body input
  const result = await ingestFocusBuffer({
    buffer: req.file.buffer,
    filename: req.file.originalname || `upload.${format}`,
    format,
    sourceType: 'upload',
    isSynthetic: false,
  });

  res.status(201).json({
    data: result,
  });
}

export async function ingestSample(_req, res) {
  const result = await ingestSampleDataset();
  res.status(201).json({
    data: result,
  });
}
