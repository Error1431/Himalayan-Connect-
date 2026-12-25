const mongoose = require('mongoose');

// Uploaded photos and videos live in MongoDB (GridFS), not on the server's
// disk. Hosts like Render wipe the disk on every restart, sleep and deploy;
// the database is the one thing that survives, and you already have it.
let cached = { db: null, bucket: null };

function getBucket() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database is not connected yet');
  // Rebuild if the connection was replaced (e.g. after a reconnect).
  if (cached.db !== db) {
    cached = { db, bucket: new mongoose.mongo.GridFSBucket(db, { bucketName: 'uploads' }) };
  }
  return cached.bucket;
}

const toObjectId = (id) =>
  mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(String(id)) : null;

/** Stores a Buffer, resolves with the new file's id. */
function saveBuffer(buffer, { filename, contentType, metadata }) {
  return new Promise((resolve, reject) => {
    const stream = getBucket().openUploadStream(filename, { contentType, metadata });
    stream.on('error', reject);
    stream.on('finish', () => resolve(stream.id));
    stream.end(buffer);
  });
}

/** Streams a readable into GridFS (used for videos, which can be large). */
function saveStream(readable, { filename, contentType, metadata }) {
  return new Promise((resolve, reject) => {
    const stream = getBucket().openUploadStream(filename, { contentType, metadata });
    stream.on('error', reject);
    stream.on('finish', () => resolve({ id: stream.id, size: stream.length }));
    readable.on('error', (err) => { stream.destroy(); reject(err); });
    readable.pipe(stream);
  });
}

async function findFile(id) {
  const oid = toObjectId(id);
  if (!oid) return null;
  const [doc] = await getBucket().find({ _id: oid }).limit(1).toArray();
  return doc || null;
}

/** `end` is inclusive here, matching HTTP Range semantics. */
function openRead(id, range) {
  const opts = range ? { start: range.start, end: range.end + 1 } : undefined;
  return getBucket().openDownloadStream(toObjectId(id), opts);
}

async function removeFile(id) {
  const oid = toObjectId(id);
  if (!oid) return false;
  try {
    await getBucket().delete(oid);
    return true;
  } catch (e) {
    return false; // already gone
  }
}

module.exports = { getBucket, saveBuffer, saveStream, findFile, openRead, removeFile, toObjectId };
