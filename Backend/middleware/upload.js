const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { removeFile } = require('../utils/gridfs');

// ---------------------------------------------------------------------
// Where uploads are stored (first match wins):
//
//   1. Cloudinary   — when CLOUDINARY_CLOUD_NAME / _API_KEY / _API_SECRET are set.
//   2. Local disk   — only when UPLOAD_STORAGE=disk (local development).
//   3. MongoDB      — the default. Photos and videos are kept in GridFS, in the
//                     same database as the rest of the data.
//
// Why MongoDB is the default: Render's free tier has an EPHEMERAL disk, so
// anything written to it is wiped on every restart, sleep and deploy — the
// photo records stayed in the database but the files vanished. MongoDB is
// persistent, and needs no extra account or API key.
//
// Whichever is active, controllers just call getFileUrl(file) and store the
// result: a full https:// URL (Cloudinary), or a relative path such as
// /api/files/<id> or /uploads/<name> which the frontend prefixes with the
// API origin.
// ---------------------------------------------------------------------

const cloudinaryConfigured = !!(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);
const useDisk = !cloudinaryConfigured && String(process.env.UPLOAD_STORAGE).trim() === 'disk';

const ALLOWED_TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'video/mp4', 'video/webm', 'video/quicktime', 'video/ogg',
];

const rejectType = (imagesOnly) => {
  const err = new Error(
    imagesOnly
      ? 'Only JPG, PNG, WebP or GIF photos are allowed.'
      : 'Only JPG, PNG, WebP or GIF photos and MP4, WebM or MOV videos are allowed.'
  );
  err.status = 400;
  return err;
};

function buildStorage() {
  if (cloudinaryConfigured) {
    const cloudinary = require('cloudinary').v2;
    const { CloudinaryStorage } = require('multer-storage-cloudinary');
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
    });
    return new CloudinaryStorage({
      cloudinary,
      params: {
        folder: 'himalaya-connect',
        resource_type: 'auto', // images AND videos
        public_id: (req, file) => `${Date.now()}-${path.parse(file.originalname).name}`,
      },
    });
  }
  if (useDisk) {
    return multer.diskStorage({
      destination: (req, file, cb) => cb(null, path.join(__dirname, '..', 'uploads')),
      filename: (req, file, cb) => cb(null, `${Date.now()}${path.extname(file.originalname)}`),
    });
  }
  return require('./mongoStorage');
}

const storage = buildStorage();

/**
 * Creates a multer instance on the active storage.
 *   imagesOnly  reject videos
 *   maxSize     per-file cap in bytes (photos are separately capped at 10 MB)
 */
function makeUploader({ imagesOnly = false, maxSize = 100 * 1024 * 1024 } = {}) {
  return multer({
    storage,
    limits: { fileSize: maxSize },
    fileFilter: (req, file, cb) => {
      const allowed = imagesOnly ? ALLOWED_TYPES.filter((t) => t.startsWith('image/')) : ALLOWED_TYPES;
      if (allowed.includes(file.mimetype)) return cb(null, true);
      cb(rejectType(imagesOnly));
    },
  });
}

// Default uploader: photos and videos (posts). `upload.imagesOnly` is for
// products, homestays, rooms and experiences, which never take video.
const upload = makeUploader();
upload.imagesOnly = makeUploader({ imagesOnly: true });
upload.makeUploader = makeUploader;

if (cloudinaryConfigured) console.log('📷 File uploads: Cloudinary');
else if (useDisk) console.log('⚠️  File uploads: local disk (UPLOAD_STORAGE=disk) — files are LOST on Render restarts');
else console.log('📷 File uploads: MongoDB (persistent, no extra service needed)');

/** The URL to save in the database for an uploaded file. */
function getFileUrl(file, subfolder = '') {
  if (!file) return undefined;
  if (file.path && /^https?:/.test(file.path)) return file.path;        // Cloudinary
  if (file.path && file.path.startsWith('/api/files/')) return file.path; // MongoDB
  return `/uploads/${subfolder ? subfolder + '/' : ''}${file.filename}`;  // local disk
}

/** Deletes a previously stored file given the URL that was saved for it. */
async function deleteStoredFile(url) {
  if (!url || typeof url !== 'string') return;
  if (url.startsWith('/api/files/')) {
    await removeFile(url.slice('/api/files/'.length));
    return;
  }
  if (url.startsWith('/uploads/')) {
    const root = path.resolve(__dirname, '..', 'uploads');
    const target = path.resolve(root, '.' + url.slice('/uploads'.length));
    if (target.startsWith(root + path.sep) && fs.existsSync(target)) fs.unlinkSync(target);
  }
  // https:// (Cloudinary) URLs are left alone.
}

module.exports = upload;
module.exports.getFileUrl = getFileUrl;
module.exports.deleteStoredFile = deleteStoredFile;
