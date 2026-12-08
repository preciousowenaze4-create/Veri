export interface DetectedBrand {
  id: string;
  name: string;
  viaName?: string;
}

export interface DetectedMessageCategory {
  label: string;
  tone: 'gold' | 'emerald' | 'sky' | 'amber' | 'neutral';
}

interface BrandPattern {
  id: string;
  name: string;
  patterns: RegExp[];
}

const APP_BRAND_PATTERNS: BrandPattern[] = [
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    patterns: [/\bwhatsapp\b/i, /\bwa\.me\b/i, /\bwhats\s*app\b/i],
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    patterns: [/\btiktok\b/i, /\bbytedance\b/i, /\btiktokv\b/i],
  },
  {
    id: 'instagram',
    name: 'Instagram',
    patterns: [/\binstagram\b/i, /\bmail\.instagram\.com\b/i, /\big\.me\b/i],
  },
  {
    id: 'threads',
    name: 'Threads',
    patterns: [/\bthreads\.net\b/i, /\bthreads\b/i],
  },
  {
    id: 'facebook',
    name: 'Facebook',
    patterns: [/\bfacebook\b/i, /\bfacebookmail\.com\b/i, /\bfb\.com\b/i, /\bfbmessenger\b/i],
  },
  {
    id: 'meta',
    name: 'Meta',
    patterns: [/\bmeta\.com\b/i, /\baccountscenter\.meta\b/i, /\bmetamail\b/i, /\bfrom meta\b/i],
  },
  {
    id: 'telegram',
    name: 'Telegram',
    patterns: [/\btelegram\b/i, /\bt\.me\b/i],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    patterns: [/\byoutube\b/i, /\byoutu\.be\b/i],
  },
  {
    id: 'google',
    name: 'Google',
    patterns: [/\bgoogle\b/i, /\bgmail\b/i, /\baccounts\.google\b/i],
  },
  {
    id: 'twitter',
    name: 'X / Twitter',
    patterns: [/\btwitter\b/i, /\bx\.com\b/i, /\btweetdeck\b/i],
  },
  {
    id: 'snapchat',
    name: 'Snapchat',
    patterns: [/\bsnapchat\b/i],
  },
  {
    id: 'discord',
    name: 'Discord',
    patterns: [/\bdiscord\b/i, /\bdiscordapp\.com\b/i],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    patterns: [/\bopenai\b/i, /\bchatgpt\b/i],
  },
  {
    id: 'paypal',
    name: 'PayPal',
    patterns: [/\bpaypal\b/i],
  },
  {
    id: 'apple',
    name: 'Apple',
    patterns: [/\bapple\b/i, /\bicloud\b/i, /\bid\.apple\.com\b/i],
  },
  {
    id: 'microsoft',
    name: 'Microsoft',
    patterns: [/\bmicrosoft\b/i, /\boutlook\b/i, /\bxbox\b/i, /\blive\.com\b/i, /\bhotmail\b/i],
  },
  {
    id: 'amazon',
    name: 'Amazon',
    patterns: [/\bamazon\b/i, /\baws\b/i],
  },
  {
    id: 'netflix',
    name: 'Netflix',
    patterns: [/\bnetflix\b/i],
  },
  {
    id: 'uber',
    name: 'Uber',
    patterns: [/\buber\b/i],
  },
  {
    id: 'spotify',
    name: 'Spotify',
    patterns: [/\bspotify\b/i],
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    patterns: [/\blinkedin\b/i],
  },
  {
    id: 'viber',
    name: 'Viber',
    patterns: [/\bviber\b/i],
  },
  {
    id: 'line',
    name: 'Line',
    patterns: [/\bline\b/i, /\bline\.me\b/i],
  },
  {
    id: 'tinder',
    name: 'Tinder',
    patterns: [/\btinder\b/i],
  },
  {
    id: 'signal',
    name: 'Signal',
    patterns: [/\bsignal\.org\b/i, /\bsignal verification\b/i, /\bsignal code\b/i],
  },
  {
    id: 'wechat',
    name: 'WeChat',
    patterns: [/\bwechat\b/i, /\bweixin\b/i],
  },
  {
    id: 'twitch',
    name: 'Twitch',
    patterns: [/\btwitch\b/i],
  },
  {
    id: 'pinterest',
    name: 'Pinterest',
    patterns: [/\bpinterest\b/i],
  },
  {
    id: 'reddit',
    name: 'Reddit',
    patterns: [/\breddit\b/i, /\bredditmail\b/i],
  },
  {
    id: 'stripe',
    name: 'Stripe',
    patterns: [/\bstripe\b/i],
  },
  {
    id: 'coinbase',
    name: 'Coinbase',
    patterns: [/\bcoinbase\b/i],
  },
  {
    id: 'binance',
    name: 'Binance',
    patterns: [/\bbinance\b/i],
  },
  {
    id: 'shopify',
    name: 'Shopify',
    patterns: [/\bshopify\b/i],
  },
  {
    id: 'github',
    name: 'GitHub',
    patterns: [/\bgithub\b/i],
  },
  {
    id: 'paystack',
    name: 'Paystack',
    patterns: [/\bpaystack\b/i],
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    patterns: [/\bcloudflare\b/i],
  },
  {
    id: 'twilio',
    name: 'Twilio',
    patterns: [/\btwilio\b/i, /\bsendgrid\b/i],
  },
];

function matchBrandInCorpus(corpus: string): { id: string; name: string } | null {
  if (!corpus) return null;
  for (const brand of APP_BRAND_PATTERNS) {
    if (brand.patterns.some((re) => re.test(corpus))) {
      return { id: brand.id, name: brand.name };
    }
  }
  return null;
}

export function detectMessageBrand(input: {
  senderName?: string | null;
  senderAddress?: string | null;
  subject?: string | null;
  text?: string | null;
  serviceId?: string | null;
  serviceName?: string | null;
}): DetectedBrand {
  const senderName = (input.senderName || '').trim();
  const senderAddress = (input.senderAddress || '').trim();
  const subject = (input.subject || '').trim();
  const text = (input.text || '').trim();
  const serviceId = (input.serviceId || '').trim();
  const serviceName = (input.serviceName || '').trim();

  const senderCorpus = `${senderName} ${senderAddress}`.trim();
  const messageCorpus = `${subject} ${text.slice(0, 600)}`.trim();
  const orderCorpus = `${serviceId} ${serviceName}`.trim();

  const senderBrand = matchBrandInCorpus(senderCorpus);
  const messageBrand = matchBrandInCorpus(messageCorpus);
  const orderBrand = matchBrandInCorpus(orderCorpus);

  // If sent via Twilio/SendGrid on behalf of a real app (e.g. WhatsApp/TikTok/Instagram),
  // show the real app's logo first and keep Twilio as the delivery relay label.
  if (senderBrand?.id === 'twilio') {
    const relayTarget = messageBrand && messageBrand.id !== 'twilio'
      ? messageBrand
      : orderBrand && orderBrand.id !== 'twilio'
        ? orderBrand
        : null;
    if (relayTarget) {
      return {
        id: relayTarget.id,
        name: relayTarget.name,
        viaName: 'Twilio',
      };
    }
    return { id: 'twilio', name: 'Twilio' };
  }

  if (senderBrand) {
    return { id: senderBrand.id, name: senderBrand.name };
  }

  if (messageBrand) {
    return { id: messageBrand.id, name: messageBrand.name };
  }

  if (orderBrand) {
    return { id: orderBrand.id, name: orderBrand.name };
  }

  const fallbackName =
    serviceName ||
    senderName ||
    (senderAddress.includes('@') ? senderAddress.split('@')[1]?.split('.')[0] : '') ||
    'Verification';
  const fallbackId =
    serviceId ||
    fallbackName.toLowerCase().replace(/[^a-z0-9]/g, '') ||
    'other';

  return {
    id: fallbackId,
    name: fallbackName,
  };
}

export function detectMessageCategory(input: {
  subject?: string | null;
  text?: string | null;
  otp?: string | null;
}): DetectedMessageCategory {
  const corpus = `${input.subject || ''} ${(input.text || '').slice(0, 1200)}`;
  if (
    input.otp ||
    /\b(verification code|confirm your|confirmation code|one-time password|security code|passcode|otp|auth code|login code|two-factor)\b/i.test(
      corpus
    )
  ) {
    return { label: 'Verification Code', tone: 'gold' };
  }

  if (
    /\b(new follower|started following|followed you|following you|follower request|friend request|accepted your friend request|people to follow)\b/i.test(
      corpus
    )
  ) {
    return { label: 'New Follower', tone: 'emerald' };
  }

  if (
    /\b(missed call|voice call|video call|called you|incoming call|sent you a message|new message|direct message|messaged you|replied to|commented on|mentioned you)\b/i.test(
      corpus
    )
  ) {
    return { label: 'Message / Call', tone: 'sky' };
  }

  if (
    /\b(new login|new sign-in|signed in|password reset|reset your password|security alert|suspicious|unrecognized login)\b/i.test(
      corpus
    )
  ) {
    return { label: 'Security Alert', tone: 'amber' };
  }

  return { label: 'Notification', tone: 'neutral' };
}

export function cleanReadableMessageText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF\u034F\u00AD]+/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function sanitizeEmailHtmlForIframe(rawHtml: string, darkMode: boolean): string {
  let clean = (rawHtml || '').slice(0, 140000);

  // Strip executable and active container elements before rendering in sandboxed iframe
  clean = clean
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[\s\S]*?>/gi, '')
    .replace(/<applet[\s\S]*?<\/applet>/gi, '')
    .replace(/<form[\s\S]*?<\/form>/gi, '')
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<link\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*>/gi, '');

  // Strip CSS imports/expressions from inline style blocks
  clean = clean.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_full, css: string) => {
    const safeCss = css
      .replace(/@import[^;]*;?/gi, '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/url\s*\(\s*['"]?\s*(?:javascript:|data:text\/html)/gi, 'url(about:blank');
    return `<style>${safeCss}</style>`;
  });

  // Strip inline event handlers (onClick, onLoad, onError, etc.)
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutralize javascript:/vbscript:/data: URIs in href/src/action attributes
  clean = clean.replace(
    /\b(href|src|action|background)\s*=\s*(["'])\s*(?:javascript:|vbscript:|data:text\/html|data:image\/svg\+xml)[^"']*\2/gi,
    '$1="#"'
  );
  clean = clean.replace(
    /\b(href|src|action|background)\s*=\s*(?:javascript:|vbscript:|data:text\/html|data:image\/svg\+xml)[^\s>]+/gi,
    '$1="#"'
  );

  // Ensure external links open safely in new tab outside the sandboxed preview
  clean = clean.replace(/<a\b([^>]*)>/gi, (_full, attrs: string) => {
    const cleanedAttrs = attrs
      .replace(/\s+target\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\s+rel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<a${cleanedAttrs} target="_blank" rel="noopener noreferrer">`;
  });

  const bg = darkMode ? '#0B0A07' : '#FFFFFF';
  const fg = darkMode ? '#F4EFE4' : '#1A160D';
  const link = darkMode ? '#F5D77A' : '#8A6208';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: ${bg};
    color: ${fg};
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 14px;
    line-height: 1.55;
    word-break: break-word;
    overflow-x: hidden;
  }
  .vb-email-frame {
    padding: 16px;
    max-width: 100%;
    box-sizing: border-box;
  }
  img {
    max-width: 100% !important;
    height: auto !important;
  }
  table {
    max-width: 100% !important;
  }
  a {
    color: ${link};
  }
  pre, code {
    white-space: pre-wrap;
    word-break: break-word;
  }
</style>
</head>
<body>
  <div class="vb-email-frame">${clean}</div>
</body>
</html>`;
}
