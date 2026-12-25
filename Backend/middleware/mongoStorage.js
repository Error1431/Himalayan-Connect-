const path = require('path');
const { saveBuffer, saveStream, removeFile } = require('../utils/gridfs');

let sharp = null;
try { sharp = require('sharp'); } catch (e) { /* photos are then stored as uploaded */ }

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;   // a single photo
const MAX_EDGE = 1600;                       // longest side, in pixels
const WEBP_QUALITY = 82;

const badRequest = (message) => {
  const err = new Error(message);
  err.status = 400;
  return err;
};

/**
 * Multer storage engine that keeps uploads in MongoDB GridFS.
 *
 * Photos are auto-rotated from their EXIF data, shrunk to at most 1600px and
 * re-encoded as WebP. A 5 MB phone photo ends up around 150 KB, which is what
 * keeps a free 512 MB Atlas cluster from filling up after a few dozen uploads.
 * Videos are streamed straight in without being held in memory.
 */
class MongoStorage {
  _handleFile(req, file, cb) {
    const owner = req.user && (req.user.id || req.user._id);
    const base = path.parse(file.originalname || 'upload').name.slice(0, 60);
    const metadata = { owner: owner ? String(owner) : null, originalName: file.originalname };

    // ---- video: stream it in as is
    if (file.mimetype.startsWith('video/')) {
      saveStream(file.stream, { filename: file.originalname, contentType: file.mimetype, metadata })
        .then(({ id, size }) => cb(null, { id, filename: String(id), path: `/api/files/${id}`, size, mimetype: file.mimetype }))
        .catch(cb);
      return;
    }

    // ---- images: collect, cap the size, optimise, store
    const chunks = [];
    let bytes = 0;
    let tooBig = false;

    file.stream.on('data', (chunk) => {
      if (tooBig) return;
      bytes += chunk.length;
      if (bytes > MAX_IMAGE_BYTES) {
        tooBig = true;
        chunks.length = 0;
        file.stream.resume(); // drain the rest, we are discarding it
        cb(badRequest('Each photo must be smaller than 10 MB.'));
        return;
      }
      chunks.push(chunk);
    });
    file.stream.on('error', cb);
    file.stream.on('end', async () => {
      if (tooBig) return;
      try {
        let buffer = Buffer.concat(chunks);
        let contentType = file.mimetype;
        let filename = file.originalname;

        // GIFs may be animated; everything else is optimised.
        if (sharp && contentType !== 'image/gif') {
          try {
            buffer = await sharp(buffer)
              .rotate()
              .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
              .webp({ quality: WEBP_QUALITY })
              .toBuffer();
            contentType = 'image/webp';
            filename = `${base}.webp`;
          } catch (e) {
            return cb(badRequest('That file is not a valid image. Please choose a JPG, PNG or WebP photo.'));
          }
        }

        const id = await saveBuffer(buffer, { filename, contentType, metadata });
        cb(null, { id, filename: String(id), path: `/api/files/${id}`, size: buffer.length, mimetype: contentType });
      } catch (e) {
        cb(e);
      }
    });
  }

  _removeFile(req, file, cb) {
    removeFile(file.id).then(() => cb(null), cb);
  }
}

module.exports = new MongoStorage();
module.exports.MongoStorage = MongoStorage;
