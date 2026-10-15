import multer from 'multer';
import type { RequestHandler } from 'express';
import { ApiError } from '../../lib/ApiError.js';
import { MAX_UPLOAD_BYTES } from '../../services/media.js';

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5, fieldSize: 1024 },
  fileFilter: (_req, file, cb) => (ALLOWED.has(file.mimetype) ? cb(null, true) : cb(ApiError.of('UNSUPPORTED_MEDIA_TYPE', 'Only jpeg, png and webp images are allowed'))),
});

/** Single "file" field. Declared type is only a first filter; the real check is the magic-byte sniff in the media service. */
export const singleImage: RequestHandler = uploader.single('file');
