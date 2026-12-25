const express = require('express');
const router = express.Router();
const { findFile, openRead } = require('../utils/gridfs');

/**
 * GET /api/files/:id — serves a stored photo or video.
 *
 * Files are immutable (a new upload always gets a new id), so they can be
 * cached by the browser for a year. Range requests are supported so videos
 * can be seeked.
 */
router.get('/:id', async (req, res) => {
  try {
    const file = await findFile(req.params.id);
    if (!file) return res.status(404).json({ success: false, message: 'File not found' });

    const etag = `"${file._id}"`;
    res.set({
      'Content-Type': file.contentType || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      ETag: etag,
      'Last-Modified': new Date(file.uploadDate).toUTCString(),
      'Cache-Control': 'public, max-age=31536000, immutable',
      // The site (Vercel) and the API (Render) are different origins.
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    });

    if (req.headers['if-none-match'] === etag) return res.status(304).end();

    const total = file.length;
    let range = null;

    const header = req.headers.range;
    if (header) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
      if (!m || (m[1] === '' && m[2] === '')) {
        res.set('Content-Range', `bytes */${total}`);
        return res.status(416).end();
      }
      let start; let end;
      if (m[1] === '') {                     // "last N bytes"
        start = Math.max(total - Number(m[2]), 0);
        end = total - 1;
      } else {
        start = Number(m[1]);
        end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
      }
      if (start > end || start >= total) {
        res.set('Content-Range', `bytes */${total}`);
        return res.status(416).end();
      }
      range = { start, end };
    }

    if (range) {
      res.status(206).set({
        'Content-Range': `bytes ${range.start}-${range.end}/${total}`,
        'Content-Length': range.end - range.start + 1,
      });
    } else {
      res.set('Content-Length', total);
    }

    if (req.method === 'HEAD' || total === 0) return res.end();

    const stream = openRead(file._id, range);
    stream.on('error', () => res.destroy());
    req.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch (error) {
    console.error('File serve error:', error.message);
    if (!res.headersSent) res.status(500).json({ success: false, message: 'Could not load file' });
  }
});

module.exports = router;
