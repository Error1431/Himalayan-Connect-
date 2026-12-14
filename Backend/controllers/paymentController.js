const crypto = require('crypto');
const Payment = require('../models/Payment');

let razorpayInstance = null;

// .env values often arrive with stray spaces or quotes (KEY_ID=" rzp_test_x "),
// which Razorpay rejects as "Authentication failed".
const clean = (v) => String(v || '').trim().replace(/^["']|["']$/g, '');

/**
 * Returns { razorpay } when the keys look usable, otherwise { problem } with a
 * message that says exactly what to fix.
 */
function getRazorpay() {
    const keyId = clean(process.env.RAZORPAY_KEY_ID);
    const keySecret = clean(process.env.RAZORPAY_KEY_SECRET);

    if (!keyId || !keySecret) {
        return { problem: { status: 503, code: 'PAYMENTS_NOT_CONFIGURED',
            message: 'Online payments are not configured on this server yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to Backend/.env.' } };
    }
    if (/your_|xxxx|placeholder/i.test(keyId + keySecret)) {
        return { problem: { status: 503, code: 'PAYMENTS_NOT_CONFIGURED',
            message: 'Razorpay keys in Backend/.env are still the placeholder values. Paste your real keys from the Razorpay dashboard (Settings → API Keys).' } };
    }
    if (!/^rzp_(test|live)_/.test(keyId)) {
        return { problem: { status: 503, code: 'RAZORPAY_KEY_INVALID',
            message: 'RAZORPAY_KEY_ID should start with rzp_test_ or rzp_live_. Check that you copied the Key ID (not the secret).' } };
    }

    if (!razorpayInstance || razorpayInstance.key_id !== keyId) {
        const Razorpay = require('razorpay');
        razorpayInstance = new Razorpay({ key_id: keyId, key_secret: keySecret });
    }
    return { razorpay: razorpayInstance, keyId };
}

/**
 * The Razorpay SDK rejects with a plain object like
 *   { statusCode: 401, error: { code, description } }
 * so `error.message` is undefined — which is why the old log just said
 * "undefined". This pulls out the real reason and turns it into advice.
 */
function explainRazorpayError(error) {
    const statusCode = error && (error.statusCode || error.status);
    const description = (error && error.error && error.error.description) || (error && error.description) || (error && error.message) || '';

    if (statusCode === 401 || /authentication failed/i.test(description)) {
        return { status: 502, code: 'RAZORPAY_AUTH_FAILED', description,
            message: 'Razorpay rejected the API keys. Make sure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Backend/.env are a matching pair from the same mode (both test or both live), then restart the server.' };
    }
    if (statusCode === 400) {
        return { status: 400, code: 'RAZORPAY_BAD_REQUEST', description,
            message: description || 'Razorpay could not accept this payment request.' };
    }
    if (error && (error.code === 'ENOTFOUND' || error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT')) {
        return { status: 502, code: 'RAZORPAY_UNREACHABLE', description,
            message: 'The server could not reach Razorpay. Check the internet connection and try again.' };
    }
    return { status: 500, code: 'PAYMENT_ORDER_FAILED', description,
        message: 'Could not create payment order' };
}

// POST /api/payments/create-order
// Body: { amount: number (in rupees), notes?: object }
// Creates a real Razorpay order so the frontend can open the Razorpay
// Checkout modal (which itself offers UPI, cards, netbanking and wallets).
exports.createOrder = async (req, res) => {
    try {
        const { amount, notes } = req.body;
        const numericAmount = Number(amount);

        if (!numericAmount || numericAmount <= 0) {
            return res.status(400).json({ success: false, message: 'A valid amount is required' });
        }

        const { razorpay, keyId, problem } = getRazorpay();
        if (problem) {
            console.error(`Payments unavailable [${problem.code}]: ${problem.message}`);
            return res.status(problem.status).json({ success: false, code: problem.code, message: problem.message });
        }

        const order = await razorpay.orders.create({
            amount: Math.round(numericAmount * 100), // paise
            currency: 'INR',
            receipt: `receipt_${Date.now()}`,
            notes: notes || {},
        });

        // Remember who is paying and how much, so the payment can be verified
        // and later claimed by exactly one order/booking.
        await Payment.create({
            razorpayOrderId: order.id,
            user: req.user.id || req.user._id,
            amount: numericAmount,
            purpose: notes && notes.type,
        });

        res.status(200).json({
            success: true,
            order: {
                id: order.id,
                amount: order.amount,
                currency: order.currency,
            },
            keyId,
        });
    } catch (error) {
        const info = explainRazorpayError(error);
        console.error(`Create payment order error [${info.code}]: ${info.description || '(no description from Razorpay)'}`);
        res.status(info.status).json({ success: false, code: info.code, message: info.message });
    }
};

// POST /api/payments/verify-payment
// Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature }
// Verifies the HMAC signature Razorpay returns after a successful checkout,
// so the frontend can't just claim "payment succeeded" without proof.
exports.verifyPayment = async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ success: false, verified: false, message: 'Missing payment details' });
        }
        if (!clean(process.env.RAZORPAY_KEY_SECRET)) {
            return res.status(503).json({ success: false, verified: false, message: 'Payments are not configured on this server yet.' });
        }

        const expectedSignature = crypto
            .createHmac('sha256', clean(process.env.RAZORPAY_KEY_SECRET))
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest('hex');

        const verified = expectedSignature === razorpay_signature;

        if (!verified) {
            return res.status(400).json({ success: false, verified: false, message: 'Payment signature could not be verified' });
        }

        const record = await Payment.findOneAndUpdate(
            { razorpayOrderId: razorpay_order_id, user: req.user.id || req.user._id },
            { $set: { verified: true, paymentId: razorpay_payment_id } },
            { new: true }
        );
        if (!record) {
            return res.status(400).json({ success: false, verified: false, message: 'No matching payment found for your account' });
        }

        res.status(200).json({
            success: true,
            verified: true,
            transactionId: razorpay_payment_id,
            orderId: razorpay_order_id,
        });
    } catch (error) {
        console.error('Verify payment error:', error.message);
        res.status(500).json({ success: false, verified: false, message: 'Payment verification failed' });
    }
};
