const mongoose = require('mongoose');

// One row per Razorpay checkout. It is created when the checkout opens,
// marked verified when the signature check passes, and consumed exactly once
// when the order/booking is written. That chain is what stops a client from
// saying "I paid" without actually having paid.
const paymentSchema = new mongoose.Schema({
  razorpayOrderId: { type: String, required: true, unique: true, index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amount: { type: Number, required: true },          // rupees
  paymentId: { type: String, index: true },          // razorpay_payment_id
  verified: { type: Boolean, default: false },
  used: { type: Boolean, default: false },
  usedFor: { type: String, enum: ['order', 'booking', null], default: null },
  purpose: String,                                    // notes.type from checkout
}, { timestamps: true });

module.exports = mongoose.models.Payment || mongoose.model('Payment', paymentSchema);
