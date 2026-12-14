const nodemailer = require('nodemailer');

// Reads SMTP settings from the environment. If none are configured, the
// transporter falls back to logging the email to the console so that
// registration and email-verification still work in local/dev setups
// without requiring real SMTP credentials.
let transporter = null;
let usingRealSMTP = false;

const clean = (v) => String(v || '').trim().replace(/^["']|["']$/g, '');

/** Turns a raw SMTP failure into advice that says what to actually fix. */
function explainSmtpError(error) {
  const host = clean(process.env.SMTP_HOST);
  if (error && error.code === 'ENOTFOUND') {
    const hint = /gmail/i.test(host) || /^smt\./i.test(host) ? ' (Gmail\'s server is smtp.gmail.com — check for a typo)' : '';
    return `SMTP_HOST "${host}" does not exist${hint}. Fix SMTP_HOST in Backend/.env.`;
  }
  if (error && (error.code === 'EAUTH' || error.responseCode === 535)) {
    return 'The SMTP server rejected the login. For Gmail, use an App Password (not your normal password) as SMTP_PASS.';
  }
  if (error && (error.code === 'ECONNECTION' || error.code === 'ETIMEDOUT' || error.code === 'ECONNREFUSED')) {
    return `Could not connect to the SMTP server at ${host}:${process.env.SMTP_PORT || 587}. Check SMTP_HOST and SMTP_PORT.`;
  }
  return error && error.message ? error.message : 'Unknown SMTP error';
}

function getTransporter() {
  if (transporter) return transporter;

  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    transporter = nodemailer.createTransport({
      host: clean(process.env.SMTP_HOST),
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: {
        user: clean(process.env.SMTP_USER),
        pass: clean(process.env.SMTP_PASS)
      }
    });
    usingRealSMTP = true;
  } else {
    // Dev fallback: "send" the email by logging it, so nothing crashes
    // when SMTP credentials aren't set up yet.
    transporter = {
      sendMail: async (options) => {
        console.log('\n================ EMAIL (dev fallback, no SMTP configured) ================');
        console.log('To:', options.to);
        console.log('Subject:', options.subject);
        console.log('Body:\n', options.text || options.html);
        console.log('=============================================================================\n');
        return { messageId: 'dev-fallback' };
      }
    };
    usingRealSMTP = false;
  }

  return transporter;
}

async function sendVerificationEmail(user, token) {
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  const verifyUrl = `${frontendUrl}/verify-email/${token}`;

  const mailer = getTransporter();
  try {
  await mailer.sendMail({
    from: process.env.SMTP_FROM || 'Himalaya Connect <no-reply@himalayaconnect.app>',
    to: user.email,
    subject: 'Verify your Himalaya Connect email address',
    text: `Hi ${user.name},\n\nWelcome to Himalaya Connect! Please verify your email address by opening this link:\n${verifyUrl}\n\nThis link expires in 24 hours. If you didn't create this account, you can ignore this email.\n\n— Himalaya Connect Team`,
    html: `<p>Hi ${user.name},</p><p>Welcome to Himalaya Connect! Please verify your email address by clicking the button below.</p><p><a href="${verifyUrl}" style="background:#059669;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block;">Verify Email</a></p><p>Or open this link: ${verifyUrl}</p><p>This link expires in 24 hours. If you didn't create this account, you can ignore this email.</p><p>— Himalaya Connect Team</p>`
  });
  } catch (error) {
    // Re-throw with a message that says what to fix; callers already log it.
    const friendly = new Error(explainSmtpError(error));
    friendly.original = error;
    throw friendly;
  }

  return { usingRealSMTP };
}

module.exports = { sendVerificationEmail, getTransporter };
