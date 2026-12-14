const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Booking = require('../models/Booking');
const Homestay = require('../models/Homestay');
const { protect, authorize } = require('../middleware/auth');
const { claimPayment } = require('../utils/paymentGuard');

const idOf = (req) => String(req.user.id || req.user._id);

// POST /api/bookings — customer books a homestay.
// The customer is always the logged-in user (never trusted from the request
// body), and an online booking must be backed by a verified payment.
router.post('/', protect, async (req, res) => {
  try {
    const userId = idOf(req);
    const { homestay: homestayId, guestDetails, booking, pricing, payment } = req.body;

    const homestay = await Homestay.findById(homestayId).select('ownerId homestayName');
    if (!homestay) {
      return res.status(404).json({ success: false, message: 'Homestay not found' });
    }
    if (!booking?.checkIn || !booking?.checkOut) {
      return res.status(400).json({ success: false, message: 'Check-in and check-out dates are required' });
    }

    const isOnline = payment && payment.method === 'online';
    if (isOnline) {
      const claim = await claimPayment({
        paymentId: payment.transactionId,
        userId,
        amount: pricing?.totalAmount,
        usedFor: 'booking',
      });
      if (!claim.ok) {
        return res.status(402).json({ success: false, message: claim.message });
      }
    }

    const created = await Booking.create({
      homestay: homestay._id,
      customer: userId,
      guestDetails,
      booking,
      pricing,
      payment: isOnline
        ? { method: 'online', status: 'paid', transactionId: payment.transactionId, paidAmount: pricing?.totalAmount, paidAt: new Date() }
        : { method: payment?.method || 'cash', status: 'pending' },
      // A paid booking is confirmed straight away; otherwise the owner confirms it.
      status: isOnline ? 'confirmed' : 'pending',
    });

    // Tell the owner immediately.
    const io = req.app.get('io');
    if (io && homestay.ownerId) {
      io.to(`user-${homestay.ownerId}`).emit('new-booking', {
        bookingId: created.bookingId,
        guest: guestDetails?.name,
        homestay: homestay.homestayName,
        totalAmount: pricing?.totalAmount,
      });
    }

    res.status(201).json({ success: true, message: 'Booking created successfully', data: created });
  } catch (error) {
    console.error('Create booking error:', error.message);
    res.status(500).json({
      success: false,
      message: 'Booking creation failed',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
});

// GET /api/bookings/mine — the logged-in customer's own bookings.
router.get('/mine', protect, async (req, res) => {
  try {
    const bookings = await Booking.find({ customer: idOf(req) })
      .populate('homestay', 'homestayName location images')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, count: bookings.length, data: bookings });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch your bookings' });
  }
});

// GET /api/bookings/received — bookings made on the logged-in owner's homestays.
router.get('/received', protect, async (req, res) => {
  try {
    const userId = idOf(req);
    const { status, page = 1, limit = 20 } = req.query;

    const myStays = await Homestay.find({ ownerId: userId }).select('_id');
    const stayIds = myStays.map((h) => h._id);

    const query = { homestay: { $in: stayIds } };
    if (status && status !== 'all') query.status = status;

    const pageNum = Math.max(parseInt(page) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit) || 20, 1), 100);

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [bookings, filteredTotal, byStatus, revenueAgg, todayCount] = await Promise.all([
      Booking.find(query)
        .populate('homestay', 'homestayName location')
        .populate('customer', 'name email phone')
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .lean(),
      Booking.countDocuments(query),
      Booking.aggregate([
        { $match: { homestay: { $in: stayIds } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Booking.aggregate([
        { $match: { homestay: { $in: stayIds }, 'payment.status': 'paid', status: { $ne: 'cancelled' } } },
        { $group: { _id: null, total: { $sum: '$pricing.totalAmount' } } },
      ]),
      Booking.countDocuments({ homestay: { $in: stayIds }, createdAt: { $gte: startOfToday } }),
    ]);

    const counts = byStatus.reduce((acc, r) => ({ ...acc, [r._id]: r.count }), {});
    const total = Object.values(counts).reduce((a, b) => a + b, 0);

    res.json({
      success: true,
      data: bookings,
      page: pageNum,
      totalPages: Math.ceil(filteredTotal / limitNum),
      stats: {
        totalBookings: total,
        today: todayCount,
        pending: counts.pending || 0,
        confirmed: counts.confirmed || 0,
        checkedIn: counts.checked_in || 0,
        checkedOut: counts.checked_out || 0,
        cancelled: counts.cancelled || 0,
        revenue: revenueAgg[0]?.total || 0,
      },
    });
  } catch (error) {
    console.error('Received bookings error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to fetch bookings' });
  }
});

// GET /api/bookings — EVERY booking on the platform. Admin only: this used
// to be open to any logged-in user, which exposed other people's bookings.
router.get('/', protect, authorize('admin'), async (req, res) => {
  try {
    const bookings = await Booking.find()
      .populate('homestay', 'homestayName')
      .populate('customer', 'name email')
      .sort({ createdAt: -1 })
      .lean();
    res.status(200).json({ success: true, count: bookings.length, data: bookings });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch bookings' });
  }
});

// PATCH /api/bookings/:id/status — owner confirms / checks in / checks out /
// cancels; the customer may only cancel their own booking.
const OWNER_FLOW = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['checked_in', 'cancelled'],
  checked_in: ['checked_out'],
  checked_out: [],
  cancelled: [],
};

router.patch('/:id/status', protect, async (req, res) => {
  try {
    const userId = idOf(req);
    const { status, reason } = req.body;

    const filter = mongoose.Types.ObjectId.isValid(req.params.id)
      ? { $or: [{ _id: req.params.id }, { bookingId: req.params.id }] }
      : { bookingId: req.params.id };
    const booking = await Booking.findOne(filter).populate('homestay', 'ownerId homestayName');
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    const isOwner = booking.homestay && String(booking.homestay.ownerId) === userId;
    const isCustomer = String(booking.customer) === userId;
    if (!isOwner && !isCustomer) {
      return res.status(403).json({ success: false, message: 'Not allowed to change this booking' });
    }
    if (!isOwner && status !== 'cancelled') {
      return res.status(403).json({ success: false, message: 'Guests can only cancel their booking' });
    }

    const allowed = OWNER_FLOW[booking.status] || [];
    if (!allowed.includes(status)) {
      return res.status(400).json({ success: false, message: `A "${booking.status}" booking cannot be changed to "${status}".` });
    }

    booking.status = status;
    if (status === 'cancelled') {
      booking.cancellation = {
        cancelled: true,
        cancelledBy: isOwner ? 'owner' : 'customer',
        cancelledAt: new Date(),
        reason: reason || '',
      };
    }
    await booking.save();

    const io = req.app.get('io');
    if (io) {
      const notify = isOwner ? booking.customer : booking.homestay.ownerId;
      io.to(`user-${notify}`).emit('booking-updated', { bookingId: booking.bookingId, status });
    }

    res.json({ success: true, data: booking });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not update booking' });
  }
});

// GET /api/bookings/:id — only the guest, the homestay's owner, or an admin.
router.get('/:id', protect, async (req, res) => {
  try {
    const booking = await Booking.findOne({ bookingId: req.params.id })
      .populate('homestay')
      .populate('customer', 'name email phone')
      .lean();

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    const userId = idOf(req);
    const isGuest = String(booking.customer?._id || booking.customer) === userId;
    const isOwner = String(booking.homestay?.ownerId) === userId;
    if (!isGuest && !isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'You do not have access to this booking' });
    }

    res.status(200).json({ success: true, data: booking });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch booking' });
  }
});

module.exports = router;
