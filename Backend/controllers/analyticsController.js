const PageView = require('../models/PageView');
const User = require('../models/User');

// POST /api/analytics/track
// Body: { path, sessionId, referrer }
// Called once per page navigation from the frontend (see
// Frontend/src/utils/analytics.js). Fire-and-forget from the client's
// perspective — failures here should never block the user's actual page.
exports.trackPageView = async (req, res) => {
  try {
    const { path, sessionId, referrer } = req.body;
    if (!path) {
      return res.status(400).json({ success: false, message: 'path is required' });
    }

    await PageView.create({
      path,
      sessionId: sessionId || undefined,
      user: req.user?.id || req.user?._id || null,
      userAgent: req.headers['user-agent'],
      referrer: referrer || req.headers['referer'] || '',
    });

    res.status(201).json({ success: true });
  } catch (error) {
    // Analytics failing should never surface as an error to the user.
    res.status(200).json({ success: false });
  }
};

// GET /api/analytics/summary
// Admin-only. Returns visit counts, unique-visitor estimate, registered
// user counts, and simple time-series/breakdown data for a dashboard.
exports.getSummary = async (req, res) => {
  try {
    const now = new Date();
    const since24h = new Date(now - 24 * 60 * 60 * 1000);
    const since7d = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const since30d = new Date(now - 30 * 24 * 60 * 60 * 1000);

    const [
      totalViews,
      views24h,
      views7d,
      views30d,
      totalUsers,
      usersByRole,
      newUsers7d,
      topPages,
      dailySeries,
    ] = await Promise.all([
      PageView.countDocuments({}),
      PageView.countDocuments({ createdAt: { $gte: since24h } }),
      PageView.countDocuments({ createdAt: { $gte: since7d } }),
      PageView.countDocuments({ createdAt: { $gte: since30d } }),
      User.countDocuments({}),
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      User.countDocuments({ createdAt: { $gte: since7d } }),
      PageView.aggregate([
        { $match: { createdAt: { $gte: since30d } } },
        { $group: { _id: '$path', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]),
      PageView.aggregate([
        { $match: { createdAt: { $gte: since30d } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            views: { $sum: 1 },
            uniqueSessions: { $addToSet: '$sessionId' },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    // Unique-visitor estimate over the last 30 days (distinct anonymous
    // session ids — not perfectly precise, but a real, honest approximation
    // rather than a fake number, and doesn't require cookies/tracking pixels).
    const uniqueSessions30d = (await PageView.distinct('sessionId', { createdAt: { $gte: since30d } })).filter(Boolean).length;

    res.status(200).json({
      success: true,
      traffic: {
        totalViews,
        views24h,
        views7d,
        views30d,
        uniqueVisitors30d: uniqueSessions30d,
        topPages: topPages.map((p) => ({ path: p._id, views: p.count })),
        dailySeries: dailySeries.map((d) => ({ date: d._id, views: d.views, uniqueVisitors: d.uniqueSessions.filter(Boolean).length })),
      },
      users: {
        total: totalUsers,
        newLast7Days: newUsers7d,
        byRole: usersByRole.reduce((acc, r) => ({ ...acc, [r._id || 'unknown']: r.count }), {}),
      },
    });
  } catch (error) {
    console.error('Analytics summary error:', error.message);
    res.status(500).json({ success: false, message: 'Could not load analytics' });
  }
};

// ---------------------------------------------------------------------------
// GET /api/analytics/business — admin-only money + activity overview:
// every order, booking and tourism request on the platform, who made it,
// who it was for, and how much it was worth.
// ---------------------------------------------------------------------------
exports.getBusinessOverview = async (req, res) => {
  try {
    const Order = require('../models/Order');
    const Booking = require('../models/Booking');
    const Experience = require('../models/Experience');

    const since = new Date();
    since.setDate(since.getDate() - 29);
    since.setHours(0, 0, 0, 0);

    const day = (field) => ({ $dateToString: { format: '%Y-%m-%d', date: field } });

    const [
      orderTotals, bookingTotals, ordersByDay, bookingsByDay,
      recentOrders, recentBookings, experiences,
    ] = await Promise.all([
      Order.aggregate([{ $group: {
        _id: null,
        count: { $sum: 1 },
        value: { $sum: '$totalAmount' },
        paid: { $sum: { $cond: [{ $and: [{ $eq: ['$payment.status', 'paid'] }, { $ne: ['$status', 'cancelled'] }] }, '$totalAmount', 0] } },
        pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
      } }]),
      Booking.aggregate([{ $group: {
        _id: null,
        count: { $sum: 1 },
        value: { $sum: '$pricing.totalAmount' },
        paid: { $sum: { $cond: [{ $and: [{ $eq: ['$payment.status', 'paid'] }, { $ne: ['$status', 'cancelled'] }] }, '$pricing.totalAmount', 0] } },
        pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
      } }]),
      Order.aggregate([
        { $match: { createdAt: { $gte: since } } },
        { $group: { _id: day('$createdAt'), count: { $sum: 1 }, value: { $sum: '$totalAmount' } } },
        { $sort: { _id: 1 } },
      ]),
      Booking.aggregate([
        { $match: { createdAt: { $gte: since } } },
        { $group: { _id: day('$createdAt'), count: { $sum: 1 }, value: { $sum: '$pricing.totalAmount' } } },
        { $sort: { _id: 1 } },
      ]),
      Order.find().sort({ createdAt: -1 }).limit(10)
        .populate('buyer', 'name email phone').populate('farmer', 'name').lean(),
      Booking.find().sort({ createdAt: -1 }).limit(10)
        .populate('customer', 'name email phone')
        .populate({ path: 'homestay', select: 'homestayName ownerId', populate: { path: 'ownerId', select: 'name' } })
        .lean(),
      Experience.find({ 'inquiries.0': { $exists: true } }).select('inquiries title').lean(),
    ]);

    let inquiryTotal = 0, inquiryPending = 0;
    experiences.forEach((e) => (e.inquiries || []).forEach((q) => {
      inquiryTotal += 1;
      if ((q.status || 'pending') === 'pending') inquiryPending += 1;
    }));

    const t = (arr) => arr[0] || { count: 0, value: 0, paid: 0, pending: 0 };
    res.json({
      success: true,
      orders: t(orderTotals),
      bookings: t(bookingTotals),
      inquiries: { count: inquiryTotal, pending: inquiryPending },
      ordersByDay,
      bookingsByDay,
      recentOrders: recentOrders.map((o) => ({
        _id: o._id,
        createdAt: o.createdAt,
        buyer: o.contact?.name || o.buyer?.name || o.buyerName,
        buyerPhone: o.contact?.phone || o.buyer?.phone,
        seller: o.farmer?.name,
        items: (o.items || []).map((i) => `${i.productName} × ${i.quantity}`).join(', '),
        address: o.deliveryAddress,
        totalAmount: o.totalAmount,
        paymentStatus: o.payment?.status,
        status: o.status,
      })),
      recentBookings: recentBookings.map((b) => ({
        _id: b._id,
        bookingId: b.bookingId,
        createdAt: b.createdAt,
        guest: b.guestDetails?.name || b.customer?.name,
        guestPhone: b.guestDetails?.phone || b.customer?.phone,
        homestay: b.homestay?.homestayName,
        owner: b.homestay?.ownerId?.name,
        checkIn: b.booking?.checkIn,
        checkOut: b.booking?.checkOut,
        totalAmount: b.pricing?.totalAmount,
        paymentStatus: b.payment?.status,
        status: b.status,
      })),
    });
  } catch (error) {
    console.error('Business overview error:', error.message);
    res.status(500).json({ success: false, message: 'Could not load business overview' });
  }
};
