const axios = require('axios');

const FAST2SMS_URL = 'https://www.fast2sms.com/dev/bulkV2';

// .env values sometimes arrive with stray spaces or quotes.
const clean = (v) => String(v || '').trim().replace(/^["']|["']$/g, '');

/**
 * Fast2SMS only delivers to Indian mobile numbers. Anything with a different
 * country code can never be reached through it.
 */
function isIndianNumber(fullPhoneNumber) {
  const raw = String(fullPhoneNumber).trim();
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) return digits.startsWith('91') && digits.length === 12;
  return digits.length === 10 || (digits.startsWith('91') && digits.length === 12);
}

/** Builds the request body for each Fast2SMS route. */
function buildPayload(route, otp, number) {
  const text = `Your Himalaya Connect verification code is ${otp}. Valid for 10 minutes. Do not share it.`;

  if (route === 'q') {
    // Quick SMS — free-text message, no DLT template needed.
    return { route: 'q', message: text, language: 'english', flash: 0, numbers: number };
  }
  if (route === 'dlt') {
    // DLT route — needs an approved sender ID and template.
    return {
      route: 'dlt',
      sender_id: clean(process.env.SMS_SENDER_ID),
      message: clean(process.env.SMS_TEMPLATE_ID),
      variables_values: String(otp),
      numbers: number,
    };
  }
  // OTP Message route (default).
  return { route: 'otp', variables_values: String(otp), numbers: number };
}

async function callFast2Sms(route, otp, number, apiKey) {
  const response = await axios.post(FAST2SMS_URL, buildPayload(route, otp, number), {
    headers: { authorization: apiKey, 'Content-Type': 'application/json' },
    timeout: 10000,
  });
  // Fast2SMS answers HTTP 200 even for some logical failures (e.g. low balance).
  if (!(response.data && response.data.return === true)) {
    const err = new Error(response.data?.message || 'Fast2SMS dispatch failed');
    err.response = { data: response.data };
    throw err;
  }
}

const explain = (error) => {
  const data = error.response?.data;
  const msg = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
  return msg || error.message || 'unknown error';
};

/**
 * Sends an OTP by SMS through Fast2SMS.
 *
 * Environment:
 *   SMS_API_KEY            Fast2SMS API key (without it, nothing is sent)
 *   SMS_ROUTE              otp (default) | q | dlt
 *   SMS_QUICK_FALLBACK     when the 'otp' route is rejected, retry once with
 *                          the Quick route 'q'. Default: true
 *   SMS_SENDER_ID/_TEMPLATE_ID   only for the 'dlt' route
 *   OTP_REQUIRE_SMS        true on a live site: never print OTPs to the logs,
 *                          and report failure instead of pretending it worked
 *
 * @returns {Promise<{usingRealSMS: boolean, reason?: string, detail?: string, routeUsed?: string}>}
 *   reason: 'no_api_key' | 'unsupported_country' | 'gateway_rejected'
 */
async function sendSmsOtp(fullPhoneNumber, otp) {
  const apiKey = clean(process.env.SMS_API_KEY);
  const requireSms = clean(process.env.OTP_REQUIRE_SMS) === 'true';
  const number = String(fullPhoneNumber).replace(/\D/g, '').slice(-10);

  // Developer convenience only — on a live site the OTP must never be logged.
  const logForDeveloper = (why) => {
    if (requireSms) return;
    console.log('\n================ SMS (not delivered — developer fallback) ================');
    console.log('To:  ', fullPhoneNumber);
    console.log('OTP: ', otp);
    console.log('Why: ', why);
    console.log('==========================================================================\n');
  };

  if (!apiKey) {
    console.warn('⚠️  SMS_API_KEY is not set on this server, so no SMS can be sent. Add it to the environment variables and redeploy.');
    logForDeveloper('SMS_API_KEY is not set');
    return { usingRealSMS: false, reason: 'no_api_key' };
  }

  if (!isIndianNumber(fullPhoneNumber)) {
    console.warn(`⚠️  ${fullPhoneNumber} is not an Indian (+91) number; Fast2SMS cannot deliver to it.`);
    return { usingRealSMS: false, reason: 'unsupported_country' };
  }

  const primary = ['otp', 'q', 'dlt'].includes(clean(process.env.SMS_ROUTE)) ? clean(process.env.SMS_ROUTE) : 'otp';
  const routes = [primary];
  if (primary === 'otp' && clean(process.env.SMS_QUICK_FALLBACK) !== 'false') routes.push('q');

  let lastError = null;
  for (const route of routes) {
    try {
      await callFast2Sms(route, otp, number, apiKey);
      console.log(`✅ [SMS SENT] route=${route} to ${number}`);
      return { usingRealSMS: true, routeUsed: route };
    } catch (error) {
      lastError = error;
      const code = error.response?.data?.status_code;
      if (code === 996) {
        console.warn(`⚠️  Fast2SMS route "${route}" refused: the account has not finished website/DLT verification (code 996).`);
      } else {
        console.warn(`⚠️  Fast2SMS route "${route}" failed: ${explain(error)}`);
      }
    }
  }

  const detail = explain(lastError);
  logForDeveloper(`Fast2SMS rejected the request: ${detail}`);
  return { usingRealSMS: false, reason: 'gateway_rejected', detail };
}

console.log(
  clean(process.env.SMS_API_KEY)
    ? `📱 SMS gateway: Fast2SMS configured (route=${clean(process.env.SMS_ROUTE) || 'otp'}${clean(process.env.SMS_QUICK_FALLBACK) === 'false' ? '' : ', quick-route fallback on'})`
    : '📱 SMS gateway: NOT configured — set SMS_API_KEY to send real SMS'
);

module.exports = { sendSmsOtp, isIndianNumber, buildPayload };
