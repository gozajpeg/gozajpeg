import { createBarstile } from 'barstile/server';

const MAX_SENDER_LENGTH = 100;
const MAX_MESSAGE_LENGTH = 500;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ORIGINS = new Set([
  'https://ragoza.pages.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173'
]);
const PREVIEW_ORIGIN_REGEX = /^https:\/\/[a-z0-9-]+\.ragoza\.pages\.dev$/i;

let barstileInstance = null;
let barstileSecret = null;

function getBarstile(env) {
  const secret = env?.BARSTILE_SECRET;
  if (!secret) {
    throw new Error('Missing BARSTILE_SECRET');
  }
  if (!barstileInstance || barstileSecret !== secret) {
    barstileInstance = createBarstile({
      difficulty: 3,
      ttlMs: 60000,
      secret
    });
    barstileSecret = secret;
  }
  return barstileInstance;
}

function getCorsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const isAllowed = ALLOWED_ORIGINS.has(origin) || PREVIEW_ORIGIN_REGEX.test(origin);
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Barstile-Solution, X-Barstile-Clearance, X-Barstile-Telemetry',
    'Access-Control-Expose-Headers': 'X-Barstile-Challenge, X-Barstile-Clearance',
    Vary: 'Origin'
  };
  if (isAllowed) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function jsonResponse(body, status, corsHeaders, extraHeaders = {}, statusText) {
  return new Response(JSON.stringify(body), {
    status,
    ...(statusText ? { statusText } : {}),
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      ...extraHeaders
    }
  });
}

export default {
  async fetch(request, env) {
    const corsHeaders = getCorsHeaders(request);

    // 1. Handle browser preflight checks
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== 'POST') {
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405, corsHeaders);
    }

    try {
      const barstile = getBarstile(env);

      // 2. Barstile Proof-of-Work Gate
      const solution = request.headers.get('x-barstile-solution');

      if (!solution) {
        // Challenge the client with HTTP 449 Retry With Barstile
        const challenge = barstile.issueChallenge();
        return jsonResponse(
          { success: false, error: 'Verification required', challenge },
          449,
          corsHeaders,
          { 'X-Barstile-Challenge': challenge },
          'Retry With Barstile'
        );
      }

      // Verify the solution using Barstile
      const verification = await barstile.verify(solution);
      if (!verification.valid) {
        return jsonResponse(
          { success: false, error: `Verification failed: ${verification.reason}` },
          403,
          corsHeaders
        );
      }

      // 3. Extract parameters from JSON body
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400, corsHeaders);
      }

      const rawSender = typeof body?.sender === 'string' ? body.sender : '';
      const rawMessage = typeof body?.message === 'string' ? body.message : '';
      const rawTimestamp =
        typeof body?.timestamp === 'string' && body.timestamp.trim()
          ? body.timestamp
          : new Date().toISOString();

      const sender = rawSender.trim();
      const message = rawMessage.trim();
      const timestamp = rawTimestamp.trim().slice(0, 40) || new Date().toISOString();

      if (sender.length > MAX_SENDER_LENGTH) {
        return jsonResponse(
          { success: false, error: 'Email address is too long' },
          400,
          corsHeaders
        );
      }

      if (!message) {
        return jsonResponse(
          { success: false, error: 'Missing message parameter' },
          400,
          corsHeaders
        );
      }

      if (message.length > MAX_MESSAGE_LENGTH) {
        return jsonResponse(
          { success: false, error: 'Message exceeds maximum length' },
          400,
          corsHeaders
        );
      }

      const isValidEmail = Boolean(sender && EMAIL_REGEX.test(sender));
      const displaySender = sender || 'Anonymous User';

      // 4. Verify environment variables (supports both TELEGRAM_ prefix and short names)
      const botToken = env.TELEGRAM_BOT_TOKEN || env.BOT_TOKEN;
      const chatId = env.TELEGRAM_CHAT_ID || env.CHAT_ID;

      if (!botToken || !chatId) {
        return jsonResponse(
          { success: false, error: 'Server configuration error' },
          500,
          corsHeaders
        );
      }

      // 5. Send escaped message to Telegram Bot
      let replyLinks = '';
      if (isValidEmail) {
        const encodedTo = encodeURIComponent(sender);
        const encodedSub = encodeURIComponent('Re: Portfolio Inquiry');
        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodedTo}&su=${encodedSub}`;
        const mailtoUrl = `mailto:${encodedTo}?subject=${encodedSub}`;
        replyLinks = `\n\n✉️ <b>Reply:</b> <a href="${escapeHtml(gmailUrl)}">Open in Gmail</a> | <a href="${escapeHtml(mailtoUrl)}">Mail App</a>`;
      }

      const text = `💬 <b>New Portfolio Message!</b>\n\n<b>From:</b> <code>${escapeHtml(displaySender)}</code>\n<b>Message:</b>\n"${escapeHtml(message)}"${replyLinks}\n\n<i>${escapeHtml(timestamp)}</i>`;
      const telegramUrl = `https://api.telegram.org/bot${botToken}/sendMessage`;

      const telegramRes = await fetch(telegramUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML'
        })
      });

      const telegramData = await telegramRes.json();

      if (!telegramData.ok) {
        return jsonResponse(
          { success: false, telegramError: telegramData.description },
          400,
          corsHeaders
        );
      }

      return jsonResponse(
        { success: true, message: 'Sent to Telegram!', verified: true },
        200,
        corsHeaders
      );
    } catch (err) {
      console.error('Worker error:', err?.name, err?.message);
      const errorMessage =
        err?.message === 'Missing BARSTILE_SECRET'
          ? 'Missing BARSTILE_SECRET'
          : 'Server error';
      return jsonResponse(
        { success: false, error: errorMessage },
        500,
        corsHeaders
      );
    }
  }
};

