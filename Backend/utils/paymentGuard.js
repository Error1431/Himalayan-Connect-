const Payment = require('../models/Payment');

/**
 * Atomically claims a verified Razorpay payment for an order or booking.
 *
 * A payment can be claimed only if it:
 *   - was signature-verified by /api/payments/verify-payment,
 *   - belongs to the user making the request,
 *   - has not already been used for something else, and
 *   - covers the amount being charged.
 *
 * The update is a single findOneAndUpdate, so two simultaneous requests with
 * the same payment id cannot both succeed.
 *
 * @returns {Promise<{ok: boolean, message?: string}>}
 */
async function claimPayment({ paymentId, userId, amount, usedFor }) {
  if (!paymentId) return { ok: false, message: 'Payment reference is missing.' };

  const claimed = await Payment.findOneAndUpdate(
    {
      paymentId,
      user: userId,
      verified: true,
      used: false,
      // 1 rupee of tolerance for rounding between paise and rupees
      amount: { $gte: Number(amount) - 1 },
    },
    { $set: { used: true, usedFor } },
    { new: true }
  );

  if (!claimed) {
    return {
      ok: false,
      message: 'This payment could not be verified for your account, was already used, or does not cover the order total.',
    };
  }
  return { ok: true, payment: claimed };
}

module.exports = { claimPayment };
