const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const authMiddleware = require('../middleware/auth');
const { claimPayment } = require('../utils/paymentGuard');

const protect = authMiddleware.verifyAccessToken || authMiddleware.protect || authMiddleware;

router.get('/', protect, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const { status, page = 1, limit = 10 } = req.query;

        const query = { buyer: userId };
        if (status) query.status = status;

        const skip = (page - 1) * limit;

        const orders = await Order.find(query)
            .populate('items.product', 'productName imageURL basePrice')
            .populate('farmer', 'name email phone')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(parseInt(limit));

        const total = await Order.countDocuments(query);

        res.json({
            success: true,
            count: orders.length,
            total,
            page: parseInt(page),
            totalPages: Math.ceil(total / limit),
            orders
        });
    } catch (error) {
        console.error('Fetch consumer orders error:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching orders',
            error: error.message
        });
    }
});

router.post('/', protect, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const { items, deliveryAddress, notes, payment, contact } = req.body;

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'Cart items are required' });
        }

        // Check stock BEFORE creating any orders — reject the whole order
        // if anything is short, rather than partially fulfilling it.
        const productItems = items.filter((i) => i.type === 'product' && i.id);
        const productDocs = await Product.find({ _id: { $in: productItems.map((i) => i.id) } });
        const productMap = new Map(productDocs.map((p) => [String(p._id), p]));

        for (const item of productItems) {
            const product = productMap.get(String(item.id));
            if (!product) {
                return res.status(404).json({ success: false, message: `Product "${item.name}" no longer exists.` });
            }
            const available = product.availability?.quantity ?? 0;
            if (!product.availability?.inStock || available <= 0) {
                return res.status(400).json({ success: false, message: `"${product.productName}" is out of stock.` });
            }
            if (item.qty > available) {
                return res.status(400).json({ success: false, message: `Only ${available} ${product.pricing?.unit || 'unit(s)'} of "${product.productName}" left in stock.` });
            }
        }

        // An "online" order must be backed by a real, verified Razorpay payment
        // that belongs to this user and covers the total. Without this, anyone
        // could POST {method:'online', transactionId:'x'} and get a paid order.
        const isOnline = payment && payment.method === 'online';
        if (isOnline) {
            const cartTotal = items.reduce((sum, i) => sum + Number(i.qty) * Number(i.price), 0);
            const claim = await claimPayment({
                paymentId: payment.transactionId,
                userId,
                amount: cartTotal,
                usedFor: 'order',
            });
            if (!claim.ok) {
                return res.status(402).json({ success: false, message: claim.message });
            }
        }

        // Group cart items by seller so each seller gets their own order.
        const bySeller = {};
        for (const item of items) {
            const sellerId = item.sellerId;
            if (!sellerId) continue;
            if (!bySeller[sellerId]) bySeller[sellerId] = [];
            bySeller[sellerId].push(item);
        }

        const createdOrders = await Order.insertMany(
            Object.entries(bySeller).map(([sellerId, sellerItems]) => ({
                farmer: sellerId,
                buyer: userId,
                buyerName: (contact && contact.name) || req.user.name || '',
                contact: {
                    name: (contact && contact.name) || req.user.name || '',
                    email: (contact && contact.email) || req.user.email || '',
                    phone: (contact && contact.phone) || req.user.phone || ''
                },
                items: sellerItems.map((i) => ({
                    product: i.type === 'product' ? i.id : undefined,
                    itemType: ['product', 'homestay', 'experience'].includes(i.type) ? i.type : 'product',
                    productName: i.name,
                    quantity: i.qty,
                    price: i.price
                })),
                totalAmount: sellerItems.reduce((sum, i) => sum + i.qty * i.price, 0),
                deliveryAddress: deliveryAddress || '',
                notes: notes || '',
                payment: payment && payment.method === 'online'
                    ? { method: 'online', status: 'paid', transactionId: payment.transactionId, paidAt: new Date() }
                    : { method: 'cash', status: 'pending' },
                status: payment && payment.method === 'online' ? 'confirmed' : 'pending'
            }))
        );

        // Now that the order is placed, deduct the purchased quantity from
        // each product's stock, and flip it to "Out of Stock" automatically
        // the moment it hits zero.
        await Promise.all(
            productItems.map((item) =>
                Product.findOneAndUpdate(
                    { _id: item.id, 'availability.quantity': { $gte: item.qty } },
                    [
                        {
                            $set: {
                                'availability.quantity': { $subtract: ['$availability.quantity', item.qty] }
                            }
                        },
                        {
                            $set: {
                                'availability.inStock': { $gt: ['$availability.quantity', 0] }
                            }
                        }
                    ]
                )
            )
        );

        // Tell each seller straight away, so a new order shows up on their
        // dashboard without them having to refresh.
        const io = req.app.get('io');
        if (io) {
            createdOrders.forEach((o) => {
                io.to(`user-${o.farmer}`).emit('new-order', {
                    orderId: o._id,
                    buyerName: o.buyerName,
                    totalAmount: o.totalAmount,
                });
            });
        }

        res.status(201).json({
            success: true,
            message: 'Order request placed successfully',
            orders: createdOrders
        });
    } catch (error) {
        console.error('Create order error:', error);
        res.status(500).json({
            success: false,
            message: 'Error creating order',
            error: error.message
        });
    }
});

// GET /api/orders/received — orders placed AGAINST this user's products
// (i.e. this user is the seller/farmer, not the buyer). Powers the
// "Recent Orders" table on the Farmer Dashboard's Market Analysis tab.
router.get('/received', protect, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const { status, page = 1, limit = 20 } = req.query;
        const sellerId = new mongoose.Types.ObjectId(userId);

        const query = { farmer: userId };
        if (status && status !== 'all') query.status = status;

        const pageNum = Math.max(parseInt(page) || 1, 1);
        const limitNum = Math.min(Math.max(parseInt(limit) || 20, 1), 100);

        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);

        const [orders, filteredTotal, byStatus, revenueAgg, todayCount] = await Promise.all([
            Order.find(query)
                .populate('buyer', 'name email phone')
                .sort({ createdAt: -1 })
                .skip((pageNum - 1) * limitNum)
                .limit(limitNum),
            Order.countDocuments(query),
            Order.aggregate([
                { $match: { farmer: sellerId } },
                { $group: { _id: '$status', count: { $sum: 1 } } }
            ]),
            // Revenue = money actually received, on orders that weren't cancelled.
            Order.aggregate([
                { $match: { farmer: sellerId, 'payment.status': 'paid', status: { $ne: 'cancelled' } } },
                { $group: { _id: null, total: { $sum: '$totalAmount' } } }
            ]),
            Order.countDocuments({ farmer: userId, createdAt: { $gte: startOfToday } })
        ]);

        const counts = byStatus.reduce((acc, r) => ({ ...acc, [r._id]: r.count }), {});
        const totalOrders = Object.values(counts).reduce((a, b) => a + b, 0);

        res.json({
            success: true,
            orders,
            page: pageNum,
            totalPages: Math.ceil(filteredTotal / limitNum),
            totalRevenue: revenueAgg[0]?.total || 0,
            totalOrders,
            stats: {
                totalOrders,
                today: todayCount,
                pending: counts.pending || 0,
                confirmed: counts.confirmed || 0,
                shipped: counts.shipped || 0,
                delivered: (counts.delivered || 0) + (counts.completed || 0),
                cancelled: counts.cancelled || 0,
                revenue: revenueAgg[0]?.total || 0
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Error fetching received orders', error: error.message });
    }
});

// PATCH /api/orders/:id/status — the SELLER moves an order along:
// pending -> confirmed -> shipped -> delivered, or cancelled along the way.
const NEXT_STATUSES = {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['shipped', 'delivered', 'cancelled'],
    shipped: ['delivered', 'cancelled'],
    delivered: [],
    completed: [],
    cancelled: []
};

router.patch('/:id/status', protect, async (req, res) => {
    try {
        const userId = String(req.user.id || req.user._id);
        const { status } = req.body;

        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
        if (String(order.farmer) !== userId) {
            return res.status(403).json({ success: false, message: 'Only the seller of this order can update it' });
        }

        const allowed = NEXT_STATUSES[order.status] || [];
        if (!allowed.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `An order that is "${order.status}" cannot be changed to "${status}".`
            });
        }

        order.status = status;
        // Cash-on-delivery is settled when the order is handed over.
        if (status === 'delivered' && order.payment.method === 'cash' && order.payment.status === 'pending') {
            order.payment.status = 'paid';
            order.payment.paidAt = new Date();
        }
        await order.save();

        // Cancelling puts the stock back, so the product doesn't stay wrongly sold-out.
        if (status === 'cancelled') {
            await Promise.all(
                order.items
                    .filter((i) => i.product && i.itemType === 'product')
                    .map((i) =>
                        Product.findByIdAndUpdate(i.product, {
                            $inc: { 'availability.quantity': i.quantity },
                            $set: { 'availability.inStock': true }
                        })
                    )
            );
        }

        // Let the buyer's screen know, too.
        const io = req.app.get('io');
        if (io) io.to(`user-${order.buyer}`).emit('order-updated', { orderId: order._id, status });

        res.json({ success: true, order });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Could not update order', error: error.message });
    }
});

module.exports = router;