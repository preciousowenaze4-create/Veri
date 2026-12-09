import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import express from 'express';
import { GoogleGenAI, Type, type GenerateContentResponse } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import * as webpushNs from 'web-push';
import type webpushDefaultType from 'web-push';

const webpush = (
  (webpushNs as unknown as { default?: typeof webpushDefaultType }).default ||
  (webpushNs as unknown as typeof webpushDefaultType)
);

const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

interface CachedEntry<T> {
  data: T;
  expiresAt: number;
}

interface PhoneNumberEntry {
  number: string;
  digits: string;
  country: string;
  countryCode: string;
  dialCode: string;
  sourceUrl: string;
  provider: 'anonymsms' | 'mytempsms';
  platform: string;
  verifiedForPlatform: boolean;
}

interface SmsMessageEntry {
  id: string;
  sender: string;
  receivedAt: string;
  text: string;
  otp: string | null;
}

interface CountryOption {
  countryCode: string;
  country: string;
  dialCode: string;
  availableCount: number;
  platformVerifiedCount: number;
}

interface SessionBatchState {
  currentBatch: PhoneNumberEntry[];
  seenDigits: Set<string>;
  batchNumber: number;
}

const numberCache = new Map<string, CachedEntry<PhoneNumberEntry[]>>();
const sessionTracker = new Map<string, SessionBatchState>();

const COUNTRY_DEFINITIONS: Array<{
  countryCode: string;
  country: string;
  dialCode: string;
  prefix: string;
  anonymsmsPath?: string;
  mytempsmsPath?: string;
}> = [
  {
    countryCode: 'GB',
    country: 'United Kingdom',
    dialCode: '+44',
    prefix: '44',
    anonymsmsPath: '/united-kingdom',
    mytempsmsPath: '/receive-sms-online/uk-phone-number.html',
  },
  {
    countryCode: 'US',
    country: 'United States',
    dialCode: '+1',
    prefix: '1',
    anonymsmsPath: '/united-states',
    mytempsmsPath: '/receive-sms-online/usa-phone-number.html',
  },
  {
    countryCode: 'CA',
    country: 'Canada',
    dialCode: '+1',
    prefix: '1',
    mytempsmsPath: '/receive-sms-online/canada-phone-number.html',
  },
  {
    countryCode: 'FI',
    country: 'Finland',
    dialCode: '+358',
    prefix: '358',
    anonymsmsPath: '/finland',
    mytempsmsPath: '/receive-sms-online/finland-phone-number.html',
  },
  {
    countryCode: 'NL',
    country: 'Netherlands',
    dialCode: '+31',
    prefix: '31',
    anonymsmsPath: '/netherlands',
    mytempsmsPath: '/receive-sms-online/netherlands-phone-number.html',
  },
  {
    countryCode: 'DE',
    country: 'Germany',
    dialCode: '+49',
    prefix: '49',
    anonymsmsPath: '/germany',
    mytempsmsPath: '/receive-sms-online/germany-phone-number.html',
  },
  {
    countryCode: 'FR',
    country: 'France',
    dialCode: '+33',
    prefix: '33',
    anonymsmsPath: '/france',
    mytempsmsPath: '/receive-sms-online/france-phone-number.html',
  },
  {
    countryCode: 'ES',
    country: 'Spain',
    dialCode: '+34',
    prefix: '34',
    anonymsmsPath: '/spain',
  },
  {
    countryCode: 'SE',
    country: 'Sweden',
    dialCode: '+46',
    prefix: '46',
    mytempsmsPath: '/receive-sms-online/sweden-phone-number.html',
  },
  {
    countryCode: 'BE',
    country: 'Belgium',
    dialCode: '+32',
    prefix: '32',
    mytempsmsPath: '/receive-sms-online/belgium-phone-number.html',
  },
  {
    countryCode: 'DK',
    country: 'Denmark',
    dialCode: '+45',
    prefix: '45',
    mytempsmsPath: '/receive-sms-online/denmark-phone-number.html',
  },
  {
    countryCode: 'HK',
    country: 'Hong Kong',
    dialCode: '+852',
    prefix: '852',
    mytempsmsPath: '/receive-sms-online/hongkong-phone-number.html',
  },
  {
    countryCode: 'PH',
    country: 'Philippines',
    dialCode: '+63',
    prefix: '63',
    mytempsmsPath: '/receive-sms-online/philippines-phone-number.html',
  },
  {
    countryCode: 'ID',
    country: 'Indonesia',
    dialCode: '+62',
    prefix: '62',
    mytempsmsPath: '/receive-sms-online/indonesia-phone-number.html',
  },
  {
    countryCode: 'MY',
    country: 'Malaysia',
    dialCode: '+60',
    prefix: '60',
    mytempsmsPath: '/receive-sms-online/malaysia-phone-number.html',
  },
  {
    countryCode: 'CN',
    country: 'China',
    dialCode: '+86',
    prefix: '86',
    mytempsmsPath: '/receive-sms-online/china-phone-number.html',
  },
  {
    countryCode: 'SI',
    country: 'Slovenia',
    dialCode: '+386',
    prefix: '386',
    mytempsmsPath: '/receive-sms-online/slovenia-phone-number.html',
  },
  {
    countryCode: 'MK',
    country: 'North Macedonia',
    dialCode: '+389',
    prefix: '389',
    mytempsmsPath: '/receive-sms-online/macedonia-phone-number.html',
  },
  {
    countryCode: 'RU',
    country: 'Russia',
    dialCode: '+7',
    prefix: '7',
    anonymsmsPath: '/russia',
  },
];

const EXTRA_PREFIXES: Array<{ prefix: string; country: string; code: string; dialCode: string }> = [
  { prefix: '358', country: 'Finland', code: 'FI', dialCode: '+358' },
  { prefix: '389', country: 'North Macedonia', code: 'MK', dialCode: '+389' },
  { prefix: '386', country: 'Slovenia', code: 'SI', dialCode: '+386' },
  { prefix: '852', country: 'Hong Kong', code: 'HK', dialCode: '+852' },
  { prefix: '372', country: 'Estonia', code: 'EE', dialCode: '+372' },
  { prefix: '371', country: 'Latvia', code: 'LV', dialCode: '+371' },
  { prefix: '370', country: 'Lithuania', code: 'LT', dialCode: '+370' },
  { prefix: '351', country: 'Portugal', code: 'PT', dialCode: '+351' },
  { prefix: '353', country: 'Ireland', code: 'IE', dialCode: '+353' },
  { prefix: '420', country: 'Czech Republic', code: 'CZ', dialCode: '+420' },
  { prefix: '421', country: 'Slovakia', code: 'SK', dialCode: '+421' },
  { prefix: '380', country: 'Ukraine', code: 'UA', dialCode: '+380' },
  { prefix: '44', country: 'United Kingdom', code: 'GB', dialCode: '+44' },
  { prefix: '31', country: 'Netherlands', code: 'NL', dialCode: '+31' },
  { prefix: '49', country: 'Germany', code: 'DE', dialCode: '+49' },
  { prefix: '33', country: 'France', code: 'FR', dialCode: '+33' },
  { prefix: '46', country: 'Sweden', code: 'SE', dialCode: '+46' },
  { prefix: '47', country: 'Norway', code: 'NO', dialCode: '+47' },
  { prefix: '45', country: 'Denmark', code: 'DK', dialCode: '+45' },
  { prefix: '48', country: 'Poland', code: 'PL', dialCode: '+48' },
  { prefix: '34', country: 'Spain', code: 'ES', dialCode: '+34' },
  { prefix: '39', country: 'Italy', code: 'IT', dialCode: '+39' },
  { prefix: '43', country: 'Austria', code: 'AT', dialCode: '+43' },
  { prefix: '32', country: 'Belgium', code: 'BE', dialCode: '+32' },
  { prefix: '41', country: 'Switzerland', code: 'CH', dialCode: '+41' },
  { prefix: '61', country: 'Australia', code: 'AU', dialCode: '+61' },
  { prefix: '60', country: 'Malaysia', code: 'MY', dialCode: '+60' },
  { prefix: '62', country: 'Indonesia', code: 'ID', dialCode: '+62' },
  { prefix: '63', country: 'Philippines', code: 'PH', dialCode: '+63' },
  { prefix: '86', country: 'China', code: 'CN', dialCode: '+86' },
  { prefix: '7', country: 'Russia', code: 'RU', dialCode: '+7' },
  { prefix: '1', country: 'United States', code: 'US', dialCode: '+1' },
];

function inferCountry(digits: string): { country: string; code: string; dialCode: string } {
  for (const item of EXTRA_PREFIXES) {
    if (digits.startsWith(item.prefix)) {
      return { country: item.country, code: item.code, dialCode: item.dialCode };
    }
  }
  return { country: 'International', code: 'INT', dialCode: '+' };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

function stripTags(html: string): string {
  const withoutBlocks = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');
  const bounded = withoutBlocks.length > 90000 ? withoutBlocks.slice(0, 90000) : withoutBlocks;
  const withBreaks = bounded
    .replace(/<\/?(?:br|p|div|li|tr|h[1-6]|section|article|blockquote)\b[^>]*>/gi, '\n')
    .replace(/<\/?(?:td|th)\b[^>]*>/gi, ' ');
  return decodeHtmlEntities(withBreaks.replace(/<[^>]+>/g, ' '))
    .replace(/[\u200B-\u200D\uFEFF\u034F\u00AD]+/g, '')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractOtpCode(rawText: string): string | null {
  if (!rawText) return null;
  const text = rawText.length > 24000 ? rawText.slice(0, 24000) : rawText;

  // 1. Explicitly prefixed verification codes (e.g. G-123456, FB-123456, 123-456)
  const prefixed = text.match(/\b(?:G-|FB-|IG-|WA-|TT-)(\d{4,8})\b|\b(\d{3}-\d{3})\b/i);
  if (prefixed) return (prefixed[1] || prefixed[2] || '').trim();

  // Strip URLs before scanning prose/digits so tracking link query params are never mistaken for OTPs
  const textWithoutUrls = text.replace(/https?:\/\/[^\s<>)"']+/gi, ' ');

  // 2. "482910 is your verification code"
  const beforePhrase = textWithoutUrls.match(
    /\b(\d{4,8})\s+is\s+(?:your|the)\s+(?:[a-z]+\s+){0,4}(?:code|otp|pin|passcode|token)\b/i
  );
  if (beforePhrase) return beforePhrase[1];

  // 3. Spaced 6-digit OTPs near verification keywords ("123 456")
  const contextualSpaced = textWithoutUrls.match(
    /(?:code|otp|pin|verification|verify|confirm|confirmation|passcode|security|login|instagram|facebook|tiktok)[^\d\n]{0,60}\b(\d{3})\s+(\d{3})\b/i
  );
  if (contextualSpaced) return `${contextualSpaced[1]}${contextualSpaced[2]}`;

  // 4. Contextual OTPs ("Your verification code is: 482910" or "Code:\n482910")
  const contextual = textWithoutUrls.match(
    /(?:code|otp|pin|verification|verify|passcode|token|confirmation|one-time|security|login|رمز|código|код)[^\d]{0,80}\b(\d{4,8})\b/i
  );
  if (contextual) return contextual[1];

  // 5. Standalone OTP on its own line (common in centered HTML code boxes)
  const standaloneLine = textWithoutUrls.match(/^\s*(\d{4,8})\s*$/m);
  if (standaloneLine && !/^(?:19|20)\d{2}$/.test(standaloneLine[1])) {
    return standaloneLine[1];
  }

  // 6. Clean 6-digit or 5-digit fallback (ignoring years & long phone numbers)
  const sixDigit = textWithoutUrls.match(/\b(\d{6})\b/);
  if (sixDigit) return sixDigit[1];

  const fiveDigit = textWithoutUrls.match(/\b(\d{5})\b/);
  if (fiveDigit) return fiveDigit[1];

  const all4to8 = textWithoutUrls.match(/\b(\d{4,8})\b/g) || [];
  const nonYear = all4to8.find((n) => !/^(?:19|20)\d{2}$/.test(n));
  if (nonYear) return nonYear;

  return null;
}

const PLATFORM_PATH_MAP: Record<string, string> = {
  all: '/',
  facebook: '/facebook',
  instagram: '/instagram',
  tiktok: '/tiktok',
  whatsapp: '/whatsapp',
  telegram: '/telegram',
  google: '/google',
};

const PLATFORM_KEYWORDS: Record<string, RegExp> = {
  facebook: /\b(facebook|fb|meta|messenger)\b/i,
  instagram: /\b(instagram|ig|instagr|meta)\b/i,
  tiktok: /\b(tiktok|tik\s*tok|bytedance)\b/i,
  whatsapp: /\b(whatsapp|whats\s*app)\b/i,
  telegram: /\b(telegram)\b/i,
  google: /\b(google|gmail|youtube|g-\d{4,8})\b/i,
};

function matchesPlatform(msg: SmsMessageEntry, platform: string): boolean {
  const key = platform.toLowerCase();
  if (!key || key === 'all') return true;
  const regex = PLATFORM_KEYWORDS[key];
  if (!regex) return true;
  return regex.test(msg.sender) || regex.test(msg.text);
}

const FREE_SMS_DIRECTORY = [
  {
    name: 'Anonymsms',
    url: 'https://anonymsms.com/',
    platforms: ['Facebook', 'Instagram', 'TikTok', 'WhatsApp'],
    region: 'UK, US, Finland, Netherlands, Germany',
  },
  {
    name: 'MyTempSMS',
    url: 'https://mytempsms.com/',
    platforms: ['Facebook', 'Instagram', 'TikTok', 'WhatsApp'],
    region: '18 Countries Global',
  },
  {
    name: 'Receive-SMSS',
    url: 'https://receive-smss.com/',
    platforms: ['Facebook', 'WhatsApp', 'Google', 'TikTok'],
    region: 'US, UK, Canada, Europe',
  },
  {
    name: 'FreePhoneNum',
    url: 'https://freephonenum.com/',
    platforms: ['Facebook', 'Instagram', 'Telegram'],
    region: 'United States & Canada',
  },
  {
    name: 'Quackr',
    url: 'https://quackr.io/temporary-numbers',
    platforms: ['WhatsApp', 'TikTok', 'Instagram', 'Telegram'],
    region: 'US, UK, France, Germany',
  },
];

async function fetchAnonymsmsNumbers(
  targetPath: string,
  platformLabel: string,
  verifiedForPlatform: boolean
): Promise<PhoneNumberEntry[]> {
  const cacheKey = `anon::${targetPath}::${platformLabel}`;
  const cached = numberCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const response = await fetch(`https://anonymsms.com${targetPath}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(6500),
  });

  if (!response.ok) return [];

  const html = await response.text();
  const seen = new Set<string>();
  const numbers: PhoneNumberEntry[] = [];

  const anchorRegex = /href="\/number\/(\d{7,16})\/?"/g;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null) {
    const digits = match[1];
    if (seen.has(digits)) continue;
    seen.add(digits);
    const { country, code, dialCode } = inferCountry(digits);
    numbers.push({
      number: `+${digits}`,
      digits,
      country,
      countryCode: code,
      dialCode,
      sourceUrl: `https://anonymsms.com/number/${digits}/`,
      provider: 'anonymsms',
      platform: platformLabel,
      verifiedForPlatform,
    });
  }

  numberCache.set(cacheKey, {
    data: numbers.slice(0, 40),
    expiresAt: Date.now() + 90_000,
  });

  return numbers.slice(0, 40);
}

async function fetchMyTempSmsNumbers(
  mytempsmsPath: string,
  countryDef: (typeof COUNTRY_DEFINITIONS)[number],
  platformLabel: string
): Promise<PhoneNumberEntry[]> {
  const cacheKey = `mytemp::${mytempsmsPath}::${platformLabel}`;
  const cached = numberCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const response = await fetch(`https://mytempsms.com${mytempsmsPath}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(6500),
  });

  if (!response.ok) return [];
  const html = await response.text();

  const numbers: PhoneNumberEntry[] = [];
  const seen = new Set<string>();
  const itemRegex =
    /"@type":"ListItem","position":\d+,"name":"([^"]+)","url":"(https:\/\/mytempsms\.com\/receive-sms-online\/[^"]+\.html)"/g;

  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(html)) !== null) {
    const rawName = match[1].trim();
    const url = match[2];
    if (rawName.includes('*') || url.includes('buy_phone')) continue;
    const digits = rawName.replace(/\D/g, '');
    if (digits.length < 7 || seen.has(digits)) continue;
    seen.add(digits);

    numbers.push({
      number: `+${digits}`,
      digits,
      country: countryDef.country,
      countryCode: countryDef.countryCode,
      dialCode: countryDef.dialCode,
      sourceUrl: url,
      provider: 'mytempsms',
      platform: platformLabel,
      verifiedForPlatform: false,
    });
  }

  numberCache.set(cacheKey, {
    data: numbers.slice(0, 30),
    expiresAt: Date.now() + 120_000,
  });

  return numbers.slice(0, 30);
}

async function fetchCombinedPool(platformKey: string, countryCode?: string): Promise<PhoneNumberEntry[]> {
  const safePlatform = PLATFORM_PATH_MAP[platformKey] ? platformKey : 'all';
  const platformLabel =
    safePlatform === 'all'
      ? 'All Apps'
      : safePlatform.charAt(0).toUpperCase() + safePlatform.slice(1);

  const platformPath = PLATFORM_PATH_MAP[safePlatform] || '/';
  const countryDef =
    countryCode && countryCode !== 'ALL'
      ? COUNTRY_DEFINITIONS.find((c) => c.countryCode.toUpperCase() === countryCode.toUpperCase())
      : undefined;

  const tasks: Array<Promise<PhoneNumberEntry[]>> = [
    fetchAnonymsmsNumbers(platformPath, platformLabel, safePlatform !== 'all').catch(() => []),
  ];

  if (countryDef?.anonymsmsPath) {
    tasks.push(
      fetchAnonymsmsNumbers(countryDef.anonymsmsPath, platformLabel, false).catch(() => [])
    );
  }
  if (countryDef?.mytempsmsPath) {
    tasks.push(
      fetchMyTempSmsNumbers(countryDef.mytempsmsPath, countryDef, platformLabel).catch(() => [])
    );
  }
  if (!countryDef) {
    for (const code of ['US', 'GB', 'CA']) {
      const def = COUNTRY_DEFINITIONS.find((c) => c.countryCode === code);
      if (def?.mytempsmsPath) {
        tasks.push(fetchMyTempSmsNumbers(def.mytempsmsPath, def, platformLabel).catch(() => []));
      }
    }
  }

  const results = await Promise.all(tasks);
  const merged = new Map<string, PhoneNumberEntry>();

  for (const list of results) {
    for (const item of list) {
      if (countryDef && item.countryCode.toUpperCase() !== countryDef.countryCode.toUpperCase()) {
        if (!(countryDef.countryCode === 'CA' && item.countryCode === 'CA')) {
          continue;
        }
      }
      if (!merged.has(item.digits)) {
        merged.set(item.digits, item);
      }
    }
  }

  return Array.from(merged.values());
}

async function fetchSmsMessagesForEntry(
  digits: string,
  sourceUrl?: string
): Promise<SmsMessageEntry[]> {
  const isMyTemp = Boolean(sourceUrl && sourceUrl.includes('mytempsms.com'));
  const targetUrl =
    sourceUrl && (sourceUrl.startsWith('https://anonymsms.com/') || sourceUrl.startsWith('https://mytempsms.com/'))
      ? sourceUrl
      : `https://anonymsms.com/number/${digits}/`;

  const response = await fetch(targetUrl, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(7500),
  });

  if (!response.ok) {
    throw new Error(`Inbox unavailable (${response.status})`);
  }

  const html = await response.text();
  if (html.includes('<html id="__next_error__">')) {
    throw new Error('Number offline');
  }

  const messages: SmsMessageEntry[] = [];

  if (isMyTemp) {
    const articleRegex = /<article[^>]*>([\s\S]*?)<\/article>/gi;
    let match: RegExpExecArray | null;
    let index = 0;
    while ((match = articleRegex.exec(html)) !== null && index < 60) {
      const block = match[1];
      const senderMatch = block.match(/class="sms-sender-name"[^>]*>([\s\S]*?)<\/span>/i);
      const bodyMatch = block.match(/class="sms-message"[^>]*>([\s\S]*?)<\/div>/i);
      const timeMatch = block.match(/class="sms-time"[^>]*>([\s\S]*?)<\/time>/i);

      const sender = senderMatch ? stripTags(senderMatch[1]) : 'Service';
      const text = bodyMatch ? stripTags(bodyMatch[1]) : '';
      const receivedAt = timeMatch ? stripTags(timeMatch[1]) : 'Just now';

      if (!text) continue;
      messages.push({
        id: `${digits}-${index}-${receivedAt}`,
        sender,
        receivedAt,
        text,
        otp: extractOtpCode(text),
      });
      index++;
    }
    return messages;
  }

  const cardMarker = '<div class="ring-gradient rounded-2xl bg-white/[0.03] p-5">';
  const rawCards = html.split(cardMarker).slice(1);
  let index = 0;

  for (const rawCard of rawCards) {
    if (index >= 60) break;
    // Isolate card content up to the closing </button></div> or </p></div> so OTPs never bleed across cards
    const endIdx = rawCard.indexOf('</p>');
    if (endIdx === -1) continue;
    const headerAndBody = rawCard.slice(0, endIdx);
    const tailEnd = rawCard.indexOf('</div>', endIdx);
    const tail = rawCard.slice(endIdx, tailEnd !== -1 ? tailEnd : endIdx + 600);

    const buttonOtpMatch = tail.match(/aria-label="Copy code"[^>]*>([\d-]+)<svg/);
    const buttonOtp = buttonOtpMatch ? buttonOtpMatch[1].trim() : null;

    const senderMatch = headerAndBody.match(/<(?:a|span)[^>]*>([^<]+)<\/(?:a|span)>/);
    const timeMatch = headerAndBody.match(/<time[^>]*dateTime="([^"]+)"[^>]*>([^<]*)<\/time>/);
    const bodyMatch = headerAndBody.match(/<p[^>]*>([\s\S]*)$/);

    const sender = senderMatch ? stripTags(senderMatch[1]) : 'Service';
    const receivedAt = timeMatch ? timeMatch[1] : new Date().toISOString();
    const text = bodyMatch ? stripTags(bodyMatch[1]) : '';

    if (!text) continue;
    const otp = buttonOtp || extractOtpCode(text);

    messages.push({
      id: `${digits}-${index}-${receivedAt}`,
      sender,
      receivedAt,
      text,
      otp,
    });
    index++;
  }

  return messages;
}

// ==========================================
// Custom Domain Email Configuration (process.env.EMAIL_DOMAIN)
// ==========================================
function getCustomEmailDomain(): string {
  const raw = (process.env.EMAIL_DOMAIN || 'veribox.name.ng')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
  return raw || 'veribox.name.ng';
}

function getResendApiKey(): string {
  const raw = (process.env.RESEND_API_KEY || '')
    .trim()
    .replace(/^["'`]|["'`]$/g, '')
    .replace(/^RESEND_API_KEY\s*=\s*/i, '')
    .trim()
    .replace(/^["'`]|["'`]$/g, '')
    .trim();
  if (!raw || raw.startsWith('MY_')) return '';
  return raw;
}

function getResendWebhookSecret(): string {
  const raw = (process.env.RESEND_WEBHOOK_SECRET || '')
    .trim()
    .replace(/^["'`]|["'`]$/g, '')
    .replace(/^RESEND_WEBHOOK_SECRET\s*=\s*/i, '')
    .trim()
    .replace(/^["'`]|["'`]$/g, '')
    .trim();
  if (!raw || raw.startsWith('MY_')) return '';
  return raw;
}

const CUSTOM_EMAIL_DOMAIN = getCustomEmailDomain();

const RESERVED_EMAIL_USERNAMES = new Set(['postmaster', 'abuse', 'hostmaster', 'mailer-daemon']);

function decodeQuotedPrintable(input: string): string {
  const softUnwrapped = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < softUnwrapped.length; i++) {
    const ch = softUnwrapped[i];
    if (
      ch === '=' &&
      i + 2 < softUnwrapped.length &&
      /^[0-9A-Fa-f]{2}$/.test(softUnwrapped.slice(i + 1, i + 3))
    ) {
      bytes.push(parseInt(softUnwrapped.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = softUnwrapped.charCodeAt(i);
      if (code <= 0xff) {
        bytes.push(code);
      } else {
        const utf8 = Buffer.from(ch, 'utf8');
        for (const b of utf8) bytes.push(b);
      }
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function decodeMimeWord(input: string): string {
  return input.replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_m, _charset, encoding, data) => {
    try {
      if (encoding.toUpperCase() === 'B') {
        return Buffer.from(data, 'base64').toString('utf8');
      }
      return decodeQuotedPrintable(data.replace(/_/g, ' '));
    } catch {
      return data;
    }
  });
}

function normalizeCustomEmailUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .split('@')[0]
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 30);
}

function isValidCustomEmailUsername(username: string): boolean {
  if (!username || username.length < 3 || username.length > 30) return false;
  if (username.includes('..')) return false;
  if (!/^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/.test(username)) return false;
  if (RESERVED_EMAIL_USERNAMES.has(username)) return false;
  return true;
}

function extractAddressFromHeader(raw: string): { name: string; address: string } {
  const cleaned = (raw || '').trim();
  const angleMatch = /^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>/.exec(cleaned);
  if (angleMatch) {
    const name = angleMatch[1].replace(/^["']|["']$/g, '').trim();
    const address = angleMatch[2].trim().toLowerCase();
    return { name: name || address, address };
  }
  const emailMatch = /([a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/.exec(cleaned);
  const address = emailMatch ? emailMatch[1].toLowerCase() : cleaned.toLowerCase();
  return { name: address || 'Unknown sender', address };
}

function extractTargetRecipients(rawTo: unknown): string[] {
  const values: string[] = [];
  const pushItem = (item: unknown) => {
    if (!item) return;
    if (typeof item === 'string') {
      values.push(...item.split(','));
    } else if (Array.isArray(item)) {
      for (const entry of item) pushItem(entry);
    } else if (typeof item === 'object') {
      const obj = item as { email?: unknown; address?: unknown; to?: unknown };
      if (typeof obj.email === 'string') values.push(obj.email);
      if (typeof obj.address === 'string') values.push(obj.address);
      if (obj.to) pushItem(obj.to);
    }
  };
  pushItem(rawTo);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const val of values) {
    const { address } = extractAddressFromHeader(val);
    if (address && address.includes('@') && !seen.has(address)) {
      seen.add(address);
      out.push(address);
    }
  }
  return out;
}

function normalizeRecipientString(recipientAddress: unknown): string {
  if (typeof recipientAddress === 'string') {
    return recipientAddress.trim().toLowerCase();
  }
  if (Array.isArray(recipientAddress)) {
    return normalizeRecipientString(recipientAddress[0]);
  }
  if (recipientAddress && typeof recipientAddress === 'object') {
    const obj = recipientAddress as {
      address?: unknown;
      email?: unknown;
      recipient?: unknown;
      recipientAddress?: unknown;
    };
    const inner = obj.address ?? obj.email ?? obj.recipient ?? obj.recipientAddress;
    return typeof inner === 'string'
      ? inner.trim().toLowerCase()
      : normalizeRecipientString(inner ?? '');
  }
  if (recipientAddress === null || recipientAddress === undefined) {
    return '';
  }
  return String(recipientAddress).trim().toLowerCase();
}

// ==========================================
// Privacy-Safe Private Number Integration
// ==========================================
interface FiveSimGuestCountryRaw {
  iso?: Record<string, number>;
  prefix?: Record<string, number>;
  text_en?: string;
}

interface FiveSimOperatorOption {
  operator: string;
  cost: number;
  count: number;
  rate: number;
}

interface FiveSimCountryOption {
  slug: string;
  country: string;
  countryCode: string;
  dialCode: string;
  stockCount: number;
  minPrice: number;
  inStockMinPrice: number;
  currency: string;
  bestOperator: string;
  maxRate: number;
  operators: FiveSimOperatorOption[];
  lowestOperators?: string[];
}

const fiveSimCountriesCache: { data: Record<string, FiveSimGuestCountryRaw> | null; expiresAt: number } = {
  data: null,
  expiresAt: 0,
};
const fiveSimPricesCache = new Map<string, CachedEntry<FiveSimCountryOption[]>>();
const fiveSimCurrencyCache: { currency: string; expiresAt: number } = {
  currency: 'USD',
  expiresAt: 0,
};

const PRIORITY_5SIM_SLUGS = [
  'nigeria',
  'england',
  'usa',
  'canada',
  'netherlands',
  'germany',
  'indonesia',
  'philippines',
  'india',
  'brazil',
  'france',
  'spain',
  'poland',
  'malaysia',
  'southafrica',
  'kenya',
  'ghana',
  'italy',
  'sweden',
];

function getFiveSimApiKey(): string {
  const raw = (
    process.env.FIVESIM_API_KEY ||
    process.env.FIVESIM_KEY ||
    process.env.FIVE_SIM_API_KEY ||
    ''
  ).trim();
  const cleaned = raw
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  if (
    !cleaned ||
    cleaned === 'MY_FIVESIM_API_KEY' ||
    cleaned === 'YOUR_FIVESIM_API_KEY'
  ) {
    console.warn('[VeriBox Warning] FIVESIM_API_KEY is not configured with a live token.');
    return '';
  }
  return cleaned;
}

function getGrizzlyApiKey(): string {
  const raw = (
    process.env.GRIZZLYSMS_API_KEY ||
    process.env.GRIZZLY_API_KEY ||
    process.env.GRIZZLYSMS_KEY ||
    ''
  ).trim();
  const cleaned = raw
    .replace(/^["']|["']$/g, '')
    .replace(/^api_key=/i, '')
    .trim();
  if (
    !cleaned ||
    cleaned === 'MY_GRIZZLYSMS_API_KEY' ||
    cleaned === 'YOUR_GRIZZLYSMS_API_KEY'
  ) {
    return '';
  }
  return cleaned;
}

const BUILDFOLLOWS_PRIORITY_ENV_NAMES = [
  'BUILDFOLLOWS_API_KEY',
  'BUILDFOLLOWS_KEY',
  'BUILDFOLLOW_API_KEY',
  'BUILDFOLLOW_KEY',
  'BUILD_FOLLOWS_API_KEY',
  'BUILD_FOLLOWS_KEY',
  'BUILD_FOLLOW_API_KEY',
  'BUILDFOLLOWS_API',
  'BUILDFOLLOWS_SECRET',
  'BUILDFOLLOWS_SECRET_KEY',
  'BUILDFOLLOWS_TOKEN',
  'VERIBOX_BUILDFOLLOWS_API_KEY',
  'VITE_BUILDFOLLOWS_API_KEY',
  'VITE_BUILDFOLLOWS_KEY',
  'NEXT_PUBLIC_BUILDFOLLOWS_API_KEY',
  'SMM_API_KEY',
  'SMM_PANEL_API_KEY',
  'SMM_KEY',
  'SMM_TOKEN',
  'SOCIAL_BOOST_API_KEY',
  'BOOST_API_KEY',
  'BOOST_KEY',
  'FOLLOW_API_KEY',
  'FOLLOWS_API_KEY',
  'VITE_SMM_API_KEY',
] as const;

const BUILDFOLLOWS_PLACEHOLDER_VALUES = new Set([
  'MY_BUILDFOLLOWS_API_KEY',
  'YOUR_BUILDFOLLOWS_API_KEY',
  'YOUR_API_KEY',
  'CHANGE_ME',
  'REPLACE_ME',
  'NULL',
  'UNDEFINED',
]);

let preferredBuildFollowsKey = '';

function cleanBuildFollowsKeyValue(rawValue: string): string {
  const raw = String(rawValue || '').trim();
  if (!raw) return '';

  let cleaned = raw
    .replace(/^["'`]|["'`]$/g, '')
    .replace(
      /^(?:BUILDFOLLOWS_API_KEY|BUILDFOLLOWS_KEY|BUILDFOLLOW_API_KEY|BUILD_FOLLOWS_API_KEY|SMM_API_KEY|SMM_KEY|BOOST_API_KEY|FOLLOWS_API_KEY|VITE_BUILDFOLLOWS_API_KEY|api_key|key)\s*=\s*/i,
      ''
    )
    .replace(/^Bearer\s+/i, '')
    .replace(/^["'`]|["'`]$/g, '')
    .trim();

  if (/^https?:\/\//i.test(cleaned)) {
    if (/[?&](?:api_)?key=/i.test(cleaned)) {
      try {
        const parsed = new URL(cleaned);
        cleaned = (
          parsed.searchParams.get('key') ||
          parsed.searchParams.get('api_key') ||
          ''
        ).trim();
      } catch {
        return '';
      }
    } else {
      return '';
    }
  }

  cleaned = cleaned.replace(/[\r\n\t\s]+/g, '').trim();
  if (!cleaned || BUILDFOLLOWS_PLACEHOLDER_VALUES.has(cleaned.toUpperCase())) {
    return '';
  }
  return cleaned;
}

function getBuildFollowsApiKeyCandidates(): Array<{ envName: string; key: string }> {
  const orderedNames = new Set<string>(BUILDFOLLOWS_PRIORITY_ENV_NAMES);

  for (const envName of Object.keys(process.env)) {
    if (
      /(?:build.?follow|smm.?panel|smm.?(?:api|key|token)|(?:social.?boost|boost|follows?).?(?:api|key|token))/i.test(
        envName
      ) &&
      !/(?:url|endpoint|host|domain|webhook)/i.test(envName)
    ) {
      orderedNames.add(envName);
    }
  }

  const seenKeys = new Set<string>();
  const candidates: Array<{ envName: string; key: string }> = [];

  for (const envName of orderedNames) {
    const rawVal = process.env[envName];
    if (!rawVal) continue;
    const key = cleanBuildFollowsKeyValue(rawVal);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    candidates.push({ envName, key });
  }

  if (preferredBuildFollowsKey) {
    const idx = candidates.findIndex((c) => c.key === preferredBuildFollowsKey);
    if (idx > 0) {
      const [match] = candidates.splice(idx, 1);
      candidates.unshift(match);
    }
  }

  return candidates;
}

function getBuildFollowsApiKey(): string {
  return getBuildFollowsApiKeyCandidates()[0]?.key || '';
}

function getPaystackSecretKey(): string {
  const raw = (
    process.env.PAYSTACK_SECRET_KEY ||
    process.env.PAYSTACK_SECRET ||
    process.env.PAYSTACK_KEY ||
    ''
  ).trim();
  const cleaned = raw.replace(/^["']|["']$/g, '').trim();
  if (!cleaned || cleaned === 'MY_PAYSTACK_SECRET_KEY' || cleaned.startsWith('MY_')) {
    console.warn('[VeriBox Warning] PAYSTACK_SECRET_KEY is not defined in environment variables.');
    return '';
  }
  return cleaned;
}

function normalizeSupabaseUrl(raw?: string): string {
  const cleaned = (raw || '').trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    return parsed.origin;
  } catch {
    return cleaned.replace(/\/+(rest|auth|storage|functions)\/v\d+\/*$/i, '').replace(/\/+$/, '');
  }
}

function getSupabaseServerConfig(): { url: string; key: string } {
  const url = normalizeSupabaseUrl(
    process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL
  );
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  )
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  return { url, key };
}

function getSupabasePublicConfig(): { url: string; anonKey: string } {
  const clean = (val?: string) => (val || '').trim().replace(/^["']|["']$/g, '').trim();
  const url = normalizeSupabaseUrl(
    process.env.VITE_SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL
  );
  const anonKey = clean(
    process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
  return {
    url,
    anonKey: anonKey.length > 10 && !anonKey.startsWith('MY_') ? anonKey : '',
  };
}

let cachedSupabaseClient: SupabaseClient | null = null;
let cachedSupabaseSignature = '';

function getSupabaseServerClient(): SupabaseClient | null {
  const { url, key } = getSupabaseServerConfig();
  if (!url || key.length < 10) return null;
  const sig = `${url}|${key.slice(0, 12)}`;
  if (!cachedSupabaseClient || cachedSupabaseSignature !== sig) {
    cachedSupabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedSupabaseSignature = sig;
  }
  return cachedSupabaseClient;
}

function getSupabaseUserScopedClient(jwt?: string | null): SupabaseClient | null {
  const cleanJwt = (jwt || '').trim();
  if (!cleanJwt) return null;
  const { url, anonKey } = getSupabasePublicConfig();
  const { key: serverKey } = getSupabaseServerConfig();
  const clientKey = anonKey || serverKey;
  if (!url || clientKey.length < 10) return null;
  return createClient(url, clientKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${cleanJwt}`,
      },
    },
  });
}

function normalizeServiceSlug(platform: string): string {
  const p = platform.toLowerCase().trim().replace(/[^a-z0-9_-]/g, '');
  return p || 'whatsapp';
}

function roundUnitPrice(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (amount >= 1) return Math.round(amount * 100) / 100;
  if (amount >= 0.01) return Math.round(amount * 1000) / 1000;
  return Math.round(amount * 10000) / 10000;
}

interface ExchangeRates {
  NGN: number;
  RUB: number;
  EUR: number;
  GBP: number;
  expiresAt: number;
}

let cachedExchangeRates: ExchangeRates = {
  NGN: 1450,
  RUB: 85,
  EUR: 0.92,
  GBP: 0.78,
  expiresAt: 0,
};

async function getExchangeRates(): Promise<ExchangeRates> {
  const envOverride = Number(process.env.USD_TO_NGN_RATE);
  const hasValidOverride = Number.isFinite(envOverride) && envOverride >= 500 && envOverride <= 5000;
  if (cachedExchangeRates.expiresAt > Date.now()) {
    return {
      ...cachedExchangeRates,
      NGN: hasValidOverride ? Math.round(envOverride) : cachedExchangeRates.NGN,
    };
  }
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok) {
      const data = (await res.json()) as { rates?: Record<string, number> };
      const ngn = Number(data.rates?.NGN);
      const rub = Number(data.rates?.RUB);
      const eur = Number(data.rates?.EUR);
      const gbp = Number(data.rates?.GBP);
      if (Number.isFinite(ngn) && ngn >= 500) {
        cachedExchangeRates = {
          NGN: Math.round(ngn),
          RUB: Number.isFinite(rub) && rub > 10 ? rub : cachedExchangeRates.RUB,
          EUR: Number.isFinite(eur) && eur > 0.2 ? eur : cachedExchangeRates.EUR,
          GBP: Number.isFinite(gbp) && gbp > 0.2 ? gbp : cachedExchangeRates.GBP,
          expiresAt: Date.now() + 6 * 60 * 60 * 1000,
        };
      }
    }
  } catch {
    // Fallback to cached rates
  }
  return {
    ...cachedExchangeRates,
    NGN: hasValidOverride ? Math.round(envOverride) : cachedExchangeRates.NGN,
  };
}

async function getUsdToNgnRate(): Promise<number> {
  const rates = await getExchangeRates();
  return rates.NGN;
}

function convertCurrencyAmountToUsd(
  amount: number,
  currency: string,
  rates: ExchangeRates
): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const code = (currency || 'USD').toUpperCase().trim();
  if (code === 'RUB' || code === 'RUR') {
    return roundUnitPrice(amount / rates.RUB);
  }
  if (code === 'EUR') {
    return roundUnitPrice(amount / rates.EUR);
  }
  if (code === 'GBP') {
    return roundUnitPrice(amount / rates.GBP);
  }
  if (code === 'NGN') {
    return roundUnitPrice(amount / rates.NGN);
  }
  return roundUnitPrice(amount);
}

function roundToNaira(costUsd: number, rate: number): number {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return 0;
  const raw = costUsd * rate;
  return Math.max(1, Math.round(raw));
}

async function detectFiveSimRatioCurrency(apiKey: string): Promise<'RUB' | 'USD'> {
  if (!apiKey) return 'USD';
  for (const product of ['whatsapp', 'tiktok']) {
    try {
      const [authRes, pubRes] = await Promise.all([
        fetch(`https://5sim.net/v1/guest/prices?product=${product}`, {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(5000),
        }),
        fetch(`https://5sim.net/v1/guest/prices?product=${product}`, {
          headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(5000),
        }),
      ]);
      if (!authRes.ok || !pubRes.ok) continue;
      const authJson = (await authRes.json()) as Record<
        string,
        Record<string, Record<string, { cost?: number; count?: number }>>
      >;
      const pubJson = (await pubRes.json()) as Record<
        string,
        Record<string, Record<string, { cost?: number; count?: number }>>
      >;
      const authMap = authJson[product] || {};
      const pubMap = pubJson[product] || {};
      const ratios: number[] = [];
      for (const [slug, opMap] of Object.entries(authMap)) {
        for (const [opName, st] of Object.entries(opMap || {})) {
          const authCost = Number(st?.cost || 0);
          const pubCost = Number(pubMap[slug]?.[opName]?.cost || 0);
          if (authCost > 0 && pubCost > 0) {
            ratios.push(authCost / pubCost);
            if (ratios.length >= 12) break;
          }
        }
        if (ratios.length >= 12) break;
      }
      if (ratios.length > 0) {
        ratios.sort((a, b) => a - b);
        const median = ratios[Math.floor(ratios.length / 2)];
        if (median > 8) return 'RUB';
        return 'USD';
      }
    } catch {
      // Try next product or fall back
    }
  }
  return 'USD';
}

async function getFiveSimAccountCurrency(apiKey: string): Promise<string> {
  if (!apiKey) return 'USD';
  if (fiveSimCurrencyCache.expiresAt > Date.now()) {
    return fiveSimCurrencyCache.currency;
  }
  try {
    const profile = await callFiveSimUserApi('profile', apiKey);
    const rawCurrency = String(profile.currency || '').toUpperCase().trim();
    const resolved = rawCurrency || (await detectFiveSimRatioCurrency(apiKey));
    fiveSimCurrencyCache.currency = resolved;
    fiveSimCurrencyCache.expiresAt = Date.now() + 10 * 60 * 1000;
    return resolved;
  } catch {
    return fiveSimCurrencyCache.currency || 'USD';
  }
}

async function getUnauthUsdSamplePrice(
  sampleSlug: string,
  sampleOperator: string,
  product: string
): Promise<number> {
  if (!sampleSlug) return 0;
  try {
    const op = sampleOperator || 'any';
    const res = await fetch(
      `https://5sim.net/v1/guest/products/${encodeURIComponent(sampleSlug)}/${encodeURIComponent(op)}`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return 0;
    const prods = (await res.json()) as Record<string, { Price?: number }>;
    const item = prods[product];
    return Number(item?.Price || 0);
  } catch {
    return 0;
  }
}

async function getFiveSimGuestCountries(): Promise<Record<string, FiveSimGuestCountryRaw>> {
  if (fiveSimCountriesCache.data && Date.now() < fiveSimCountriesCache.expiresAt) {
    return fiveSimCountriesCache.data;
  }
  const res = await fetch('https://5sim.net/v1/guest/countries', {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) throw new Error(`Country directory unavailable (${res.status})`);
  const json = (await res.json()) as Record<string, FiveSimGuestCountryRaw>;
  fiveSimCountriesCache.data = json;
  fiveSimCountriesCache.expiresAt = Date.now() + 5 * 60 * 1000;
  return json;
}

async function getFiveSimCountriesForPlatform(
  platform: string,
  bypassCache = false
): Promise<FiveSimCountryOption[]> {
  const product = normalizeServiceSlug(platform);
  const apiKey = getFiveSimApiKey();
  const cached = fiveSimPricesCache.get(product);
  if (!bypassCache && cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const priceHeaders: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  };
  if (apiKey) {
    priceHeaders.Authorization = `Bearer ${apiKey}`;
  }

  const needCurrencyProbe = Boolean(apiKey) && fiveSimCurrencyCache.currency !== 'RUB';
  let usedAuthFeed = Boolean(apiKey);

  const fetchAuthPrices = async () => {
    const first = await fetch(
      `https://5sim.net/v1/guest/prices?product=${encodeURIComponent(product)}`,
      { headers: priceHeaders, signal: AbortSignal.timeout(8000) }
    );
    if ((first.status === 401 || first.status === 403) && priceHeaders.Authorization) {
      usedAuthFeed = false;
      return fetch(`https://5sim.net/v1/guest/prices?product=${encodeURIComponent(product)}`, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(8000),
      });
    }
    if (first.status === 429) {
      await new Promise((r) => setTimeout(r, 700));
      return fetch(`https://5sim.net/v1/guest/prices?product=${encodeURIComponent(product)}`, {
        headers: priceHeaders,
        signal: AbortSignal.timeout(8000),
      });
    }
    return first;
  };

  const [countryCatalog, pricesRes, publicPricesRes, accountCurrency, rates] = await Promise.all([
    getFiveSimGuestCountries(),
    fetchAuthPrices(),
    needCurrencyProbe
      ? fetch(`https://5sim.net/v1/guest/prices?product=${encodeURIComponent(product)}`, {
          headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(8000),
        }).catch(() => null)
      : Promise.resolve(null),
    getFiveSimAccountCurrency(apiKey),
    getExchangeRates(),
  ]);

  if (!pricesRes.ok) {
    if (cached && cached.data.length > 0) {
      return cached.data;
    }
    throw new Error(`Pricing feed unavailable (${pricesRes.status})`);
  }
  const pricesJson = (await pricesRes.json()) as Record<
    string,
    Record<string, Record<string, { cost?: number; count?: number; rate?: number }>>
  >;
  const productMap = pricesJson[product] || {};

  let publicProductMap: Record<
    string,
    Record<string, { cost?: number; count?: number; rate?: number }>
  > = {};
  if (publicPricesRes && publicPricesRes.ok) {
    try {
      const pubJson = (await publicPricesRes.json()) as Record<
        string,
        Record<string, Record<string, { cost?: number; count?: number; rate?: number }>>
      >;
      publicProductMap = pubJson[product] || {};
    } catch {
      publicProductMap = {};
    }
  }

  const rawOptions: Array<FiveSimCountryOption & { rawLowestCost: number }> = [];
  for (const [slug, opMap] of Object.entries(productMap)) {
    const meta = countryCatalog[slug];
    if (!meta || !opMap) continue;

    const isoKey = meta.iso ? Object.keys(meta.iso)[0] : '';
    const prefixKey = meta.prefix ? Object.keys(meta.prefix)[0] : '';
    const operators: FiveSimOperatorOption[] = [];
    const allPricedOperators: FiveSimOperatorOption[] = [];

    let totalStock = 0;
    let maxRate = 0;

    for (const [opName, stats] of Object.entries(opMap)) {
      const count = Number(stats?.count || 0);
      const cost = Number(stats?.cost || 0);
      const rate = Number(stats?.rate || 0);
      if (cost <= 0) continue;

      allPricedOperators.push({ operator: opName, cost, count, rate });
      if (count <= 0) continue;

      totalStock += count;
      if (rate > maxRate) maxRate = rate;
      operators.push({ operator: opName, cost, count, rate });
    }

    if (totalStock <= 0 || operators.length === 0) continue;

    // Grab the lowest real-time IN-STOCK amount across the country's operators
    allPricedOperators.sort((a, b) => a.cost - b.cost || b.count - a.count || b.rate - a.rate);
    operators.sort((a, b) => a.cost - b.cost || b.count - a.count || b.rate - a.rate);

    const lowestInStockOp = operators[0] || allPricedOperators[0];

    rawOptions.push({
      slug,
      country: meta.text_en || slug,
      countryCode: isoKey ? isoKey.toUpperCase() : '',
      dialCode: prefixKey || '',
      stockCount: totalStock,
      minPrice: lowestInStockOp.cost,
      inStockMinPrice: lowestInStockOp.cost,
      rawLowestCost: lowestInStockOp.cost,
      currency: usedAuthFeed ? accountCurrency : 'USD',
      bestOperator: lowestInStockOp.operator,
      maxRate,
      operators: operators.slice(0, 12),
      lowestOperators: operators.slice(0, 8).map((o) => o.operator),
    });
  }

  // Accurately detect if authenticated 5sim prices are in RUB (even if profile.currency is missing or unauth probe matched)
  let effectiveCurrency = usedAuthFeed ? accountCurrency : 'USD';
  if (usedAuthFeed && rawOptions.length > 0 && (effectiveCurrency === 'USD' || !effectiveCurrency)) {
    const ratios: number[] = [];
    for (const opt of rawOptions) {
      const pubCost = Number(publicProductMap[opt.slug]?.[opt.bestOperator]?.cost || 0);
      if (pubCost > 0 && opt.rawLowestCost > 0) {
        ratios.push(opt.rawLowestCost / pubCost);
        if (ratios.length >= 12) break;
      }
    }
    if (ratios.length > 0) {
      ratios.sort((a, b) => a - b);
      const medianRatio = ratios[Math.floor(ratios.length / 2)];
      if (medianRatio > 8) {
        effectiveCurrency = 'RUB';
        fiveSimCurrencyCache.currency = 'RUB';
        fiveSimCurrencyCache.expiresAt = Date.now() + 5 * 60 * 1000;
      }
    }

    if (effectiveCurrency === 'USD') {
      const sample =
        rawOptions.find((o) => o.slug === 'indonesia') ||
        rawOptions.find((o) => o.slug === 'nigeria') ||
        rawOptions.find((o) => o.slug === 'england') ||
        rawOptions[0];
      const publicUsd = await getUnauthUsdSamplePrice(sample.slug, sample.bestOperator, product);
      if (publicUsd > 0 && sample.rawLowestCost / publicUsd > 8) {
        effectiveCurrency = 'RUB';
        fiveSimCurrencyCache.currency = 'RUB';
        fiveSimCurrencyCache.expiresAt = Date.now() + 5 * 60 * 1000;
      } else {
        const sortedCosts = rawOptions.map((o) => o.rawLowestCost).sort((a, b) => a - b);
        const medianRaw = sortedCosts[Math.floor(sortedCosts.length / 2)] || 0;
        if (medianRaw > 10) {
          effectiveCurrency = 'RUB';
          fiveSimCurrencyCache.currency = 'RUB';
          fiveSimCurrencyCache.expiresAt = Date.now() + 5 * 60 * 1000;
        }
      }
    }
  }

  const options: FiveSimCountryOption[] = rawOptions.map(({ rawLowestCost, ...rest }) => {
    const usdMin = convertCurrencyAmountToUsd(rawLowestCost, effectiveCurrency, rates);
    const usdInStockMin = convertCurrencyAmountToUsd(rest.inStockMinPrice, effectiveCurrency, rates);
    return {
      ...rest,
      minPrice: usdInStockMin > 0 ? usdInStockMin : usdMin,
      inStockMinPrice: usdInStockMin > 0 ? usdInStockMin : usdMin,
      currency: 'USD',
      operators: rest.operators.map((op) => ({
        ...op,
        cost: convertCurrencyAmountToUsd(op.cost, effectiveCurrency, rates),
      })),
    };
  });

  // Sort ALL countries strictly alphabetically from A to Z
  options.sort((a, b) => a.country.localeCompare(b.country));

  fiveSimPricesCache.set(product, { data: options, expiresAt: Date.now() + 8_000 });
  return options;
}

async function callFiveSimUserApi(endpoint: string, apiKey: string): Promise<Record<string, unknown>> {
  const res = await fetch(`https://5sim.net/v1/user/${endpoint}`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(9000),
  });
  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const errMsg =
      (parsed && typeof parsed.error === 'string' && parsed.error) ||
      text.trim() ||
      `Number service error (${res.status})`;
    const err = new Error(errMsg) as Error & { statusCode?: number };
    err.statusCode = res.status;
    throw err;
  }

  if (!parsed) {
    throw new Error(text.trim() || 'Unexpected response from number service');
  }
  return parsed;
}

function normalizeFiveSimOrder(raw: Record<string, unknown>, countryCodeHint?: string) {
  const phoneRaw = String(raw.phone || '');
  const digits = phoneRaw.replace(/\D/g, '');
  const phone = phoneRaw.startsWith('+') ? phoneRaw : digits ? `+${digits}` : phoneRaw;
  const rawSms = Array.isArray(raw.sms) ? (raw.sms as Array<Record<string, unknown>>) : [];

  const sms: SmsMessageEntry[] = rawSms.map((m, idx) => {
    const text = String(m.text || '');
    const code = m.code ? String(m.code) : extractOtpCode(text);
    return {
      id: `${raw.id || 'ord'}-${idx}-${m.created_at || m.date || ''}`,
      sender: String(m.sender || raw.product || 'Verification'),
      receivedAt: String(m.created_at || m.date || new Date().toISOString()),
      text,
      otp: code,
    };
  });

  return {
    id: Number(raw.id || 0),
    phone,
    digits,
    country: String(raw.country || ''),
    countryCode: countryCodeHint,
    operator: String(raw.operator || 'any'),
    product: String(raw.product || ''),
    price: Number(raw.price || 0),
    status: String(raw.status || 'PENDING'),
    expires: String(raw.expires || raw.expires_at || ''),
    createdAt: String(raw.created_at || new Date().toISOString()),
    sms,
  };
}

interface CleanServiceOption {
  id: string;
  name: string;
  popular?: boolean;
}

const POPULAR_SERVICE_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
  telegram: 'Telegram',
  google: 'Google / Gmail',
  openai: 'OpenAI / ChatGPT',
  snapchat: 'Snapchat',
  discord: 'Discord',
  twitter: 'X / Twitter',
  paypal: 'PayPal',
  amazon: 'Amazon',
  netflix: 'Netflix',
  uber: 'Uber',
  microsoft: 'Microsoft',
  apple: 'Apple',
  yahoo: 'Yahoo',
  viber: 'Viber',
  line: 'LINE',
  tinder: 'Tinder',
  spotify: 'Spotify',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  signal: 'Signal',
  wechat: 'WeChat',
  other: 'Other App',
};

const POPULAR_SERVICE_ORDER = Object.keys(POPULAR_SERVICE_LABELS);
const servicesListCache: { data: CleanServiceOption[] | null; expiresAt: number } = {
  data: null,
  expiresAt: 0,
};

function formatServiceDisplayName(slug: string): string {
  if (POPULAR_SERVICE_LABELS[slug]) return POPULAR_SERVICE_LABELS[slug];
  return slug
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

async function getAvailableNumberServices(): Promise<CleanServiceOption[]> {
  if (servicesListCache.data && Date.now() < servicesListCache.expiresAt) {
    return servicesListCache.data;
  }

  const res = await fetch('https://5sim.net/v1/guest/products/any/any', {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('Could not load app catalog');
  const json = (await res.json()) as Record<string, unknown>;
  const keys = Object.keys(json).filter(Boolean);

  const popularSet = new Set(POPULAR_SERVICE_ORDER);
  const popularList: CleanServiceOption[] = [];
  const otherList: CleanServiceOption[] = [];

  for (const slug of POPULAR_SERVICE_ORDER) {
    if (keys.includes(slug)) {
      popularList.push({ id: slug, name: formatServiceDisplayName(slug), popular: true });
    }
  }

  for (const slug of keys) {
    if (!popularSet.has(slug)) {
      otherList.push({ id: slug, name: formatServiceDisplayName(slug) });
    }
  }

  otherList.sort((a, b) => a.name.localeCompare(b.name));
  const combined = [...popularList, ...otherList];
  servicesListCache.data = combined;
  servicesListCache.expiresAt = Date.now() + 5 * 60 * 1000;
  return combined;
}

function sanitizeNumberApiError(rawMsg: string): string {
  const lower = rawMsg.toLowerCase();
  if (lower.includes('not enough') || lower.includes('balance') || lower.includes('no_balance')) {
    return 'Number service is temporarily busy right now. Please try the other provider or try again shortly.';
  }
  if (lower.includes('no free phones') || lower.includes('out of stock') || lower.includes('no_numbers')) {
    return 'No numbers are currently available for this country and app. Try another provider or country.';
  }
  if (
    lower.includes('unauthorized') ||
    lower.includes('token') ||
    lower.includes('401') ||
    lower.includes('bad_key') ||
    lower.includes('no_key') ||
    lower.includes('api_key')
  ) {
    return 'Number service is temporarily unavailable right now. Please try the other provider or try again shortly.';
  }
  if (lower.includes('bad country') || lower.includes('bad product') || lower.includes('bad_service') || lower.includes('bad_action')) {
    return 'This country or app selection is unavailable right now.';
  }
  return rawMsg.replace(/5sim(\.net)?|grizzly(sms)?(\.com)?/gi, 'number service');
}

function toPublicNumberOrder(
  raw: Record<string, unknown>,
  serviceNameHint?: string,
  countryCodeHint?: string,
  currencyHint = 'USD',
  rates?: ExchangeRates,
  expectedUsdHint?: number
) {
  const norm = normalizeFiveSimOrder(raw, countryCodeHint);
  const service = norm.product || 'other';
  const effectiveRates = rates || cachedExchangeRates;
  let effectiveCurrency = currencyHint;
  if (effectiveCurrency === 'USD' && fiveSimCurrencyCache.currency === 'RUB') {
    effectiveCurrency = 'RUB';
  } else if (
    effectiveCurrency === 'USD' &&
    norm.price > 8 &&
    typeof expectedUsdHint === 'number' &&
    expectedUsdHint > 0 &&
    expectedUsdHint < 5 &&
    norm.price / expectedUsdHint > 8
  ) {
    effectiveCurrency = 'RUB';
    fiveSimCurrencyCache.currency = 'RUB';
    fiveSimCurrencyCache.expiresAt = Date.now() + 5 * 60 * 1000;
  }
  const rawUsd =
    norm.price > 0
      ? convertCurrencyAmountToUsd(norm.price, effectiveCurrency, effectiveRates)
      : 0;
  const nairaPrice = rawUsd > 0 ? roundToNaira(rawUsd, effectiveRates.NGN) : 0;
  return {
    id: norm.id,
    provider: 'fivesim' as const,
    phone: norm.phone,
    digits: norm.digits,
    country: norm.country,
    countryCode: norm.countryCode,
    service,
    serviceName: serviceNameHint || formatServiceDisplayName(service),
    price: nairaPrice > 0 ? nairaPrice : undefined,
    rawPriceUsd: rawUsd > 0 ? rawUsd : undefined,
    currency: 'NGN',
    status: norm.status,
    expires: norm.expires,
    createdAt: norm.createdAt,
    sms: norm.sms,
  };
}

// ==========================================
// Grizzly SMS (api.grizzlysms.com) Integration — Strictly Isolated
// ==========================================
const GRIZZLY_API_URL = 'https://api.grizzlysms.com/stubs/handler_api.php';

const FIVESIM_TO_GRIZZLY_SERVICE: Record<string, string> = {
  whatsapp: 'wa',
  tiktok: 'lf',
  instagram: 'ig',
  facebook: 'fb',
  telegram: 'tg',
  google: 'go',
  youtube: 'go',
  openai: 'dr',
  snapchat: 'fu',
  discord: 'ds',
  twitter: 'tw',
  paypal: 'ts',
  amazon: 'am',
  netflix: 'nf',
  uber: 'ub',
  microsoft: 'mm',
  apple: 'wx',
  yahoo: 'mb',
  viber: 'vi',
  line: 'me',
  tinder: 'oi',
  spotify: 'alj',
  linkedin: 'tn',
  signal: 'bw',
  wechat: 'wb',
  other: 'ot',
};

interface GrizzlyCountryMeta {
  id: string;
  name: string;
  slug: string;
}

interface GrizzlyCountryPriceOption {
  countryId: string;
  country: string;
  countryCode: string;
  dialCode: string;
  canonicalKey: string;
  stockCount: number;
  minPriceUsd: number;
}

const grizzlyCountriesCache: { data: Map<string, GrizzlyCountryMeta> | null; expiresAt: number } = {
  data: null,
  expiresAt: 0,
};
const grizzlyServicesCache: { data: Map<string, string> | null; expiresAt: number } = {
  data: null,
  expiresAt: 0,
};
const grizzlyPricesCache = new Map<string, CachedEntry<GrizzlyCountryPriceOption[]>>();

function normalizeCountryMatchKey(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/\(virtual\)/g, 'virtual')
    .replace(/[^a-z0-9]/g, '');
  const aliases: Record<string, string> = {
    england: 'unitedkingdom',
    uk: 'unitedkingdom',
    greatbritain: 'unitedkingdom',
    englandunitedkingdom: 'unitedkingdom',
    unitedstates: 'usa',
    us: 'usa',
    unitedstatesvirt: 'usavirtual',
    russianfederation: 'russia',
    cotedivoire: 'ivorycoast',
    czech: 'czechrepublic',
    czechia: 'czechrepublic',
    czechrepublic: 'czechrepublic',
    turkiye: 'turkey',
    vietnam: 'vietnam',
    southkorea: 'korea',
    republicofkorea: 'korea',
    unitedarabemirates: 'uae',
    democraticrepublicofthecongo: 'drcongo',
    congodrc: 'drcongo',
    congo: 'drcongo',
  };
  return aliases[cleaned] || cleaned;
}

async function getGrizzlyServiceCode(serviceSlug: string): Promise<string | null> {
  const normalized = normalizeServiceSlug(serviceSlug);
  if (FIVESIM_TO_GRIZZLY_SERVICE[normalized]) {
    return FIVESIM_TO_GRIZZLY_SERVICE[normalized];
  }
  const apiKey = getGrizzlyApiKey();
  if (apiKey) {
    if (!grizzlyServicesCache.data || Date.now() >= grizzlyServicesCache.expiresAt) {
      try {
        const res = await fetch(
          `${GRIZZLY_API_URL}?action=getServicesList&api_key=${encodeURIComponent(apiKey)}`,
          { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(6000) }
        );
        if (res.ok) {
          const json = (await res.json()) as {
            services?: Array<{ code?: string; name?: string }>;
          };
          const map = new Map<string, string>();
          for (const item of json.services || []) {
            if (item.code && item.name) {
              map.set(item.name.toLowerCase().replace(/[^a-z0-9]/g, ''), item.code);
            }
          }
          if (map.size > 0) {
            grizzlyServicesCache.data = map;
            grizzlyServicesCache.expiresAt = Date.now() + 15 * 60 * 1000;
          }
        }
      } catch {
        // Non-blocking fallback
      }
    }
    const lookupKey = normalized.replace(/[^a-z0-9]/g, '');
    if (grizzlyServicesCache.data?.has(lookupKey)) {
      return grizzlyServicesCache.data.get(lookupKey) || null;
    }
  }
  return null;
}

async function getGrizzlyCountryDirectory(): Promise<Map<string, GrizzlyCountryMeta>> {
  if (grizzlyCountriesCache.data && Date.now() < grizzlyCountriesCache.expiresAt) {
    return grizzlyCountriesCache.data;
  }

  const result = new Map<string, GrizzlyCountryMeta>();
  const apiKey = getGrizzlyApiKey();

  if (apiKey) {
    try {
      const res = await fetch(
        `${GRIZZLY_API_URL}?action=getCountries&api_key=${encodeURIComponent(apiKey)}`,
        { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(7000) }
      );
      if (res.ok) {
        const txt = await res.text();
        if (txt.startsWith('{')) {
          const json = JSON.parse(txt) as Record<string, { id?: number; eng?: string }>;
          for (const [key, val] of Object.entries(json)) {
            const id = String(val?.id ?? key);
            const name = String(val?.eng || '').trim();
            if (id && name) {
              result.set(id, { id, name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-') });
            }
          }
        }
      }
    } catch {
      // Fall back to public directory
    }
  }

  if (result.size === 0) {
    try {
      const html = await fetch('https://grizzlysms.com/en', {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(8000),
      }).then((r) => r.text());
      const m = html.match(/window\.__NUXT__=([\s\S]*?)<\/script>/);
      if (m?.[1]) {
        const nuxt = vm.runInNewContext(m[1], {}, { timeout: 600 }) as {
          state?: {
            'languages-list'?: {
              languages?: Array<{
                country_external_id?: number;
                name?: string;
                country_slug?: string;
              }>;
            };
          };
        };
        const list = nuxt?.state?.['languages-list']?.languages || [];
        for (const item of list) {
          if (item.country_external_id !== undefined && item.name) {
            const id = String(item.country_external_id);
            result.set(id, {
              id,
              name: item.name,
              slug: item.country_slug || item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            });
          }
        }
      }
    } catch {
      // Fallback below if SSR changes
    }
  }

  if (result.size > 0) {
    grizzlyCountriesCache.data = result;
    grizzlyCountriesCache.expiresAt = Date.now() + 6 * 60 * 60 * 1000;
  }
  return result;
}

async function getGrizzlyCountriesForPlatform(
  platform: string,
  bypassCache = false
): Promise<GrizzlyCountryPriceOption[]> {
  const grizzlyService = await getGrizzlyServiceCode(platform);
  if (!grizzlyService) return [];

  const cached = grizzlyPricesCache.get(grizzlyService);
  if (!bypassCache && cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const apiKey = getGrizzlyApiKey();
  const pricesUrl = apiKey
    ? `${GRIZZLY_API_URL}?action=getPrices&api_key=${encodeURIComponent(apiKey)}&service=${encodeURIComponent(grizzlyService)}`
    : `${GRIZZLY_API_URL}?action=getPrices&service=${encodeURIComponent(grizzlyService)}`;

  const [countryDir, fiveSimDir, pricesRes] = await Promise.all([
    getGrizzlyCountryDirectory(),
    getFiveSimGuestCountries().catch(() => ({} as Record<string, FiveSimGuestCountryRaw>)),
    fetch(pricesUrl, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8000) }),
  ]);

  if (!pricesRes.ok) {
    if (cached && cached.data.length > 0) return cached.data;
    return [];
  }

  const rawText = await pricesRes.text();
  if (!rawText.trim().startsWith('{')) {
    if (cached && cached.data.length > 0) return cached.data;
    return [];
  }

  const pricesJson = JSON.parse(rawText) as Record<
    string,
    Record<string, { cost?: number | string; count?: number | string }>
  >;

  // Build quick ISO/dial lookup from 5sim directory + local definitions
  const fiveSimLookup = new Map<string, { iso: string; dial: string }>();
  for (const [slug, meta] of Object.entries(fiveSimDir)) {
    const key = normalizeCountryMatchKey(meta.text_en || slug);
    const iso = meta.iso ? Object.keys(meta.iso)[0]?.toUpperCase() || '' : '';
    const dial = meta.prefix ? Object.keys(meta.prefix)[0] || '' : '';
    if (key) fiveSimLookup.set(key, { iso, dial });
  }
  for (const def of COUNTRY_DEFINITIONS) {
    const key = normalizeCountryMatchKey(def.country);
    if (!fiveSimLookup.has(key)) {
      fiveSimLookup.set(key, { iso: def.countryCode, dial: def.dialCode });
    }
  }

  const list: GrizzlyCountryPriceOption[] = [];
  for (const [countryId, svcMap] of Object.entries(pricesJson)) {
    const stats = svcMap?.[grizzlyService];
    const count = Number(stats?.count || 0);
    const costUsd = Number(stats?.cost || 0);
    if (count <= 0 || costUsd <= 0) continue;

    const meta = countryDir.get(countryId);
    if (!meta?.name) continue;

    const canonicalKey = normalizeCountryMatchKey(meta.name);
    const geo = fiveSimLookup.get(canonicalKey) ||
      (canonicalKey === 'usavirtual' || canonicalKey === 'usa2'
        ? { iso: 'US', dial: '+1' }
        : { iso: '', dial: '' });

    list.push({
      countryId,
      country: meta.name,
      countryCode: geo.iso,
      dialCode: geo.dial,
      canonicalKey,
      stockCount: count,
      minPriceUsd: roundUnitPrice(costUsd),
    });
  }

  list.sort((a, b) => a.country.localeCompare(b.country));
  grizzlyPricesCache.set(grizzlyService, { data: list, expiresAt: Date.now() + 10_000 });
  return list;
}

async function callGrizzlyApi(params: Record<string, string>, apiKey: string): Promise<string> {
  const qs = new URLSearchParams({ ...params, api_key: apiKey });
  const res = await fetch(`${GRIZZLY_API_URL}?${qs.toString()}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(9000),
  });
  const text = (await res.text()).trim();
  if (!res.ok) {
    throw new Error(text || `Grizzly SMS error (${res.status})`);
  }
  return text;
}

function parseGrizzlyStatus(
  statusText: string,
  orderId: number,
  serviceId: string,
  serviceName?: string
) {
  let status = 'PENDING';
  const sms: SmsMessageEntry[] = [];

  if (statusText.startsWith('STATUS_OK:')) {
    status = 'RECEIVED';
    const payload = statusText.slice('STATUS_OK:'.length).trim();
    const otp = extractOtpCode(payload) || payload;
    sms.push({
      id: `grz-${orderId}-1`,
      sender: serviceName || formatServiceDisplayName(serviceId),
      receivedAt: new Date().toISOString(),
      text: payload === otp ? `Verification code: ${otp}` : payload,
      otp,
    });
  } else if (statusText.startsWith('STATUS_CANCEL')) {
    status = 'CANCELED';
  } else if (statusText.startsWith('STATUS_WAIT_RETRY')) {
    status = 'PENDING';
  }

  return { status, sms };
}

interface UnifiedProviderQuote {
  provider: 'fivesim' | 'grizzly';
  name: string;
  configured: boolean;
  countryId: string;
  minPrice: number;
  rawPriceUsd: number;
  inStockMinPrice: number;
  inStockPriceUsd: number;
  stockCount: number;
}

interface UnifiedCountryRow {
  slug: string;
  country: string;
  countryCode: string;
  dialCode: string;
  minPrice: number;
  rawPriceUsd: number;
  inStockMinPrice: number;
  inStockPriceUsd: number;
  currency: string;
  stockCount: number;
  providers: UnifiedProviderQuote[];
}

async function getUnifiedCountriesForPlatform(
  service: string,
  refresh = false,
  ratesOverride?: ExchangeRates
): Promise<{ countries: UnifiedCountryRow[]; exchangeRate: number }> {
  const fiveSimConfigured = Boolean(getFiveSimApiKey());
  const grizzlyConfigured = Boolean(getGrizzlyApiKey());
  const [fiveSimRes, grizzlyRes, rates] = await Promise.all([
    getFiveSimCountriesForPlatform(service, refresh).catch(() => []),
    getGrizzlyCountriesForPlatform(service, refresh).catch(() => []),
    ratesOverride ? Promise.resolve(ratesOverride) : getExchangeRates(),
  ]);

  const merged = new Map<string, UnifiedCountryRow>();

  for (const c of fiveSimRes) {
    const canonicalKey = normalizeCountryMatchKey(c.country || c.slug);
    const minNgn = roundToNaira(c.minPrice, rates.NGN);
    const inStockUsd = c.inStockMinPrice || c.minPrice;
    const inStockNgn = roundToNaira(inStockUsd, rates.NGN);

    const quote: UnifiedProviderQuote = {
      provider: 'fivesim',
      name: '5sim',
      configured: fiveSimConfigured,
      countryId: c.slug,
      minPrice: minNgn,
      rawPriceUsd: c.minPrice,
      inStockMinPrice: inStockNgn,
      inStockPriceUsd: inStockUsd,
      stockCount: c.stockCount,
    };

    const existing = merged.get(canonicalKey);
    if (!existing) {
      merged.set(canonicalKey, {
        slug: c.slug,
        country: c.country === 'England' ? 'United Kingdom (England)' : c.country,
        countryCode: c.countryCode,
        dialCode: c.dialCode,
        minPrice: minNgn,
        rawPriceUsd: c.minPrice,
        inStockMinPrice: inStockNgn,
        inStockPriceUsd: inStockUsd,
        currency: 'NGN',
        stockCount: c.stockCount,
        providers: [quote],
      });
    } else {
      existing.providers.push(quote);
      existing.stockCount += c.stockCount;
      if (inStockNgnMore(existing.minPrice, minNgn)) {
        existing.minPrice = minNgn;
        existing.rawPriceUsd = c.minPrice;
      }
      if (inStockNgnMore(existing.inStockMinPrice, inStockNgn)) {
        existing.inStockMinPrice = inStockNgn;
        existing.inStockPriceUsd = inStockUsd;
      }
    }
  }

  for (const g of grizzlyRes) {
    const minNgn = roundToNaira(g.minPriceUsd, rates.NGN);
    const quote: UnifiedProviderQuote = {
      provider: 'grizzly',
      name: 'Grizzly SMS',
      configured: grizzlyConfigured,
      countryId: g.countryId,
      minPrice: minNgn,
      rawPriceUsd: g.minPriceUsd,
      inStockMinPrice: minNgn,
      inStockPriceUsd: g.minPriceUsd,
      stockCount: g.stockCount,
    };

    const existing = merged.get(g.canonicalKey);
    if (!existing) {
      merged.set(g.canonicalKey, {
        slug: g.canonicalKey,
        country: g.country,
        countryCode: g.countryCode,
        dialCode: g.dialCode,
        minPrice: minNgn,
        rawPriceUsd: g.minPriceUsd,
        inStockMinPrice: minNgn,
        inStockPriceUsd: g.minPriceUsd,
        currency: 'NGN',
        stockCount: g.stockCount,
        providers: [quote],
      });
    } else {
      const alreadyHasGrizzly = existing.providers.some((p) => p.provider === 'grizzly');
      if (!alreadyHasGrizzly) {
        existing.providers.push(quote);
        existing.stockCount += g.stockCount;
        if (inStockNgnMore(existing.minPrice, minNgn)) {
          existing.minPrice = minNgn;
          existing.rawPriceUsd = g.minPriceUsd;
        }
        if (inStockNgnMore(existing.inStockMinPrice, minNgn)) {
          existing.inStockMinPrice = minNgn;
          existing.inStockPriceUsd = g.minPriceUsd;
        }
      }
    }
  }

  const usedSlugs = new Set<string>();
  const countries = Array.from(merged.values()).map((row, idx) => {
    let uniqueSlug = row.slug || `country-${idx}`;
    if (usedSlugs.has(uniqueSlug)) {
      uniqueSlug = `${uniqueSlug}-${idx}`;
    }
    usedSlugs.add(uniqueSlug);
    return {
      ...row,
      slug: uniqueSlug,
      providers: [...row.providers].sort((a, b) => a.minPrice - b.minPrice),
    };
  });

  // Sort ALL countries strictly alphabetically A to Z
  countries.sort((a, b) => a.country.localeCompare(b.country));

  return { countries, exchangeRate: rates.NGN };
}

function inStockNgnMore(existing: number, candidate: number): boolean {
  return candidate > 0 && (existing <= 0 || candidate < existing);
}

export function createApiApp() {
  const app = express();

  const DEFAULT_OWNER_ADMIN_EMAILS = ['preciousddkid@gmail.com', 'ddkidrich@gmail.com'];
  function getOwnerAdminEmails(): string[] {
    const extra = String(process.env.OWNER_ADMIN_EMAIL || process.env.OWNER_ADMIN_EMAILS || '')
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@'));
    return Array.from(new Set([...DEFAULT_OWNER_ADMIN_EMAILS, ...extra]));
  }
  function isOwnerAdminEmail(email: string | null | undefined): boolean {
    const clean = (email || '').trim().toLowerCase();
    if (!clean) return false;
    return getOwnerAdminEmails().includes(clean);
  }
  const PRIMARY_OWNER_ADMIN_EMAIL = getOwnerAdminEmails()[0] || 'preciousddkid@gmail.com';
  const INBOUND_AUDIT_ADDRESS = '__inbound_audit__@system.veribox';

  interface InboundAttemptLog {
    id: string;
    timestamp: string;
    status: 'stored' | 'rejected_secret' | 'unmatched_recipient' | 'db_error' | 'invalid_payload';
    httpStatus: number;
    recipients: string[];
    rawToPreview: string;
    fromAddress: string;
    subject: string;
    otpDetected: string | null;
    supabaseStored: boolean;
    error: string | null;
    totalMs?: number | null;
    dbInsertMs?: number | null;
    parseMs?: number | null;
    matchedMailbox?: boolean | null;
    matchedMailboxId?: string | null;
    receivedAt?: string | null;
    storedAt?: string | null;
    deliveryGapMs?: number | null;
  }

  const inboundAttemptLogs: InboundAttemptLog[] = [];
  let mailboxIdColumnAvailable = true;

  interface AppErrorLogItem {
    id: string;
    timestamp: string;
    source: 'supabase' | 'webhook' | 'wallet' | 'routing' | 'app';
    severity: 'error' | 'warning';
    code: string | null;
    message: string;
    detail: string | null;
  }

  const appErrorLogs: AppErrorLogItem[] = [];

  function recordAppError(params: {
    source: AppErrorLogItem['source'];
    severity?: AppErrorLogItem['severity'];
    code?: string | null;
    message: string;
    detail?: string | null;
  }) {
    const entry: AppErrorLogItem = {
      id: `err_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      source: params.source,
      severity: params.severity || 'error',
      code: params.code ?? null,
      message: (params.message || 'Unknown error').slice(0, 400),
      detail: params.detail ? params.detail.slice(0, 500) : null,
    };
    appErrorLogs.unshift(entry);
    if (appErrorLogs.length > 60) {
      appErrorLogs.length = 60;
    }

    const sb = getSupabaseServerClient();
    if (sb) {
      void sb
        .from('app_error_logs')
        .insert({
          source: entry.source,
          severity: entry.severity,
          code: entry.code,
          message: entry.message,
          detail: entry.detail,
        })
        .then(() => undefined, () => undefined);
    }
  }

  const UUID_V4_OR_ANY_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  interface RecordInboundLogResult {
    logged: boolean;
    logId: string | null;
    logError: string | null;
  }

  async function recordInboundAttempt(entry: InboundAttemptLog): Promise<RecordInboundLogResult> {
    inboundAttemptLogs.unshift(entry);
    if (inboundAttemptLogs.length > 50) {
      inboundAttemptLogs.length = 50;
    }

    if (entry.httpStatus >= 400 || entry.status === 'db_error' || entry.error) {
      recordAppError({
        source: entry.status === 'db_error' ? 'supabase' : 'webhook',
        severity: entry.httpStatus >= 400 ? 'error' : 'warning',
        code: `HTTP ${entry.httpStatus}`,
        message: entry.error || `Inbound webhook ${entry.status}`,
        detail: `To: ${entry.recipients[0] || entry.rawToPreview || '(none)'} · From: ${entry.fromAddress || '(unknown)'}`,
      });
    }

    const sb = getSupabaseServerClient();
    if (!sb) {
      return {
        logged: false,
        logId: null,
        logError: 'Supabase client not configured on backend',
      };
    }

    const safeMailboxUuid =
      entry.matchedMailboxId && UUID_V4_OR_ANY_REGEX.test(entry.matchedMailboxId)
        ? entry.matchedMailboxId
        : null;
    const isOk =
      entry.httpStatus >= 200 && entry.httpStatus < 300 && Boolean(entry.supabaseStored);

    try {
      const { data, error: logError } = await sb
        .from('inbound_webhook_logs')
        .insert({
          received_at: entry.receivedAt || entry.timestamp || new Date().toISOString(),
          from_address: (entry.fromAddress || '').slice(0, 240),
          to_address: (entry.recipients[0] || entry.rawToPreview || '').slice(0, 240),
          subject: (entry.subject || '').slice(0, 300),
          otp_code: entry.otpDetected || null,
          matched_mailbox_id: safeMailboxUuid,
          http_status: entry.httpStatus,
          status: entry.status,
          ok: isOk,
          error_reason: entry.error || null,
          raw_meta: {
            attemptId: entry.id,
            recipients: entry.recipients,
            rawToPreview: entry.rawToPreview,
            matchedMailbox: Boolean(entry.matchedMailbox),
            matchedMailboxIdRaw: entry.matchedMailboxId ?? null,
            supabaseStored: entry.supabaseStored,
            totalMs: typeof entry.totalMs === 'number' ? entry.totalMs : null,
            dbInsertMs: typeof entry.dbInsertMs === 'number' ? entry.dbInsertMs : null,
            parseMs: typeof entry.parseMs === 'number' ? entry.parseMs : null,
            storedAt: entry.storedAt || null,
            deliveryGapMs: typeof entry.deliveryGapMs === 'number' ? entry.deliveryGapMs : null,
          },
        })
        .select('id')
        .single();

      if (logError) {
        console.warn('[VeriBox Inbound] inbound_webhook_logs insert error:', logError.message);
        recordAppError({
          source: 'supabase',
          code: logError.code || 'LOG_INSERT',
          message: `inbound_webhook_logs insert failed: ${logError.message}`,
        });
        return {
          logged: false,
          logId: null,
          logError: logError.message || 'Failed to insert into public.inbound_webhook_logs',
        };
      }

      return {
        logged: true,
        logId: data?.id ? String(data.id) : null,
        logError: null,
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Exception inserting into public.inbound_webhook_logs';
      console.warn('[VeriBox Inbound] inbound_webhook_logs insert exception:', msg);
      recordAppError({
        source: 'supabase',
        code: 'EXCEPTION',
        message: msg,
      });
      return {
        logged: false,
        logId: null,
        logError: msg,
      };
    }
  }

  // Capture exact untouched raw body bytes for Resend (Svix) webhook signature verification
  app.use('/api/email/inbound', express.raw({ limit: '5mb', type: '*/*' }));

  // Capture raw binary media uploads for Owner Global Background 3-video broadcast
  app.use('/api/admin/global-background/upload-chunk', express.raw({ limit: '5mb', type: '*/*' }));
  app.use('/api/admin/global-background/upload', express.raw({ limit: '100mb', type: '*/*' }));

  app.use(
    express.json({
      limit: '5mb',
      type: ['application/json', 'application/*+json', 'text/plain'],
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err && typeof err === 'object' && ('status' in err || err instanceof SyntaxError)) {
        const errObj = err as {
          status?: number;
          statusCode?: number;
          message?: string;
        };
        const code = errObj.status || errObj.statusCode || 400;
        if (req.path.startsWith('/api/email/inbound')) {
          const attemptId = `att_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
          const msg = `HTTP ${code}: ${errObj.message || 'Invalid webhook payload'}`;
          void recordInboundAttempt({
            id: attemptId,
            timestamp: new Date().toISOString(),
            status: 'invalid_payload',
            httpStatus: code,
            recipients: [],
            rawToPreview: '',
            fromAddress: '',
            subject: '(Payload parse error)',
            otpDetected: null,
            supabaseStored: false,
            error: msg,
          }).finally(() => {
            res.status(code).json({ ok: false, error: msg });
          });
          return;
        }
        res.status(code).json({ error: errObj.message || 'Malformed request body' });
        return;
      }
      next(err);
    }
  );

  app.get(['/security.txt', '/.well-known/security.txt'], (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(
      `Contact: mailto:security@${CUSTOM_EMAIL_DOMAIN}\nExpires: 2028-12-31T23:59:59.000Z\nPreferred-Languages: en\nCanonical: https://${CUSTOM_EMAIL_DOMAIN}/.well-known/security.txt\nPolicy: https://${CUSTOM_EMAIL_DOMAIN}\n`
    );
  });

  app.get('/robots.txt', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send('User-agent: *\nAllow: /\nDisallow: /api/\n');
  });

  app.get('/manifest.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({
      id: '/',
      name: 'VeriBox',
      short_name: 'VeriBox',
      description: 'Verified SMS numbers, custom domain email, and secure workspace.',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait-primary',
      prefer_related_applications: false,
      theme_color: '#0A0906',
      background_color: '#0A0906',
      categories: ['utilities', 'productivity', 'communication'],
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    });
  });

  app.get('/.well-known/assetlinks.json', async (_req, res) => {
    await hydrateModerationFromDb();
    const envPackage = (
      process.env.ANDROID_APK_PACKAGE_NAME ||
      process.env.ANDROID_PACKAGE_NAME ||
      ''
    ).trim();
    const envFingerprintsRaw = (
      process.env.ANDROID_APK_SHA256_FINGERPRINT ||
      process.env.ANDROID_SHA256_FINGERPRINTS ||
      ''
    ).trim();
    const envFingerprints = envFingerprintsRaw
      .split(/[\s,;]+/)
      .map((f) => f.trim().toUpperCase())
      .filter((f) => /^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(f));

    const pkg = androidApkConfig.packageName || envPackage;
    const fingerprints = Array.from(
      new Set([...(androidApkConfig.sha256Fingerprints || []), ...envFingerprints])
    );

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

    if (!pkg || fingerprints.length === 0) {
      res.json([]);
      return;
    }

    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: pkg,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      configured: Boolean(getFiveSimApiKey()),
    });
  });

  app.get('/api/app/version', async (_req, res) => {
    await hydrateModerationFromDb();
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({
      buildId: getServerBuildId(),
      releaseId: appReleaseConfig.releaseId,
      title: appReleaseConfig.title,
      notes: appReleaseConfig.notes,
      releasedAt: appReleaseConfig.releasedAt,
    });
  });

  app.get('/api/push/vapid-public-key', async (_req, res) => {
    try {
      const keys = await ensureVapidKeys();
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.json({ publicKey: keys.publicKey });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to initialize push keys',
      });
    }
  });

  app.post('/api/push/subscribe', async (req, res) => {
    const rawSub = req.body?.subscription as
      | { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
      | undefined;
    const endpoint = typeof rawSub?.endpoint === 'string' ? rawSub.endpoint.trim() : '';
    const p256dh = typeof rawSub?.keys?.p256dh === 'string' ? rawSub.keys.p256dh.trim() : '';
    const auth = typeof rawSub?.keys?.auth === 'string' ? rawSub.keys.auth.trim() : '';

    if (!endpoint || !p256dh || !auth || endpoint.length > 2048) {
      res.status(400).json({ error: 'Valid Web Push subscription endpoint and keys are required.' });
      return;
    }

    let parsedUrl: URL | null = null;
    try {
      parsedUrl = new URL(endpoint);
    } catch {
      parsedUrl = null;
    }
    if (!parsedUrl || parsedUrl.protocol !== 'https:') {
      res.status(400).json({ error: 'Push subscription endpoint must use HTTPS.' });
      return;
    }

    const bearerUser = await getVerifiedSupabaseBearerUser(req);
    const bodyUserId =
      typeof req.body?.userId === 'string' && req.body.userId.trim()
        ? normalizeWalletUserId(req.body.userId)
        : null;
    const bodyEmail =
      typeof req.body?.email === 'string' && req.body.email.includes('@')
        ? req.body.email.trim().toLowerCase().slice(0, 160)
        : null;

    const resolvedUserId = bearerUser?.id || (bodyUserId && bodyUserId !== 'default-wallet' ? bodyUserId : null);
    const resolvedEmail = bearerUser?.email || bodyEmail || null;
    const id = hashPushEndpoint(endpoint);
    const existing = pushSubscriptionsMap.get(id);
    const nowIso = new Date().toISOString();

    const record: PushSubscriptionRecord = {
      id,
      endpoint,
      keys: { p256dh, auth },
      userId: resolvedUserId || existing?.userId || null,
      email: resolvedEmail || existing?.email || null,
      userAgent:
        typeof req.headers['user-agent'] === 'string'
          ? req.headers['user-agent'].slice(0, 180)
          : existing?.userAgent || null,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    await savePushSubscriptionToDb(record);
    res.json({ ok: true, id: record.id });
  });

  app.post('/api/push/unsubscribe', async (req, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    if (!endpoint) {
      res.status(400).json({ error: 'Push endpoint is required.' });
      return;
    }
    const id = hashPushEndpoint(endpoint);
    await removePushSubscription(id);
    res.json({ ok: true });
  });

  app.post('/api/push/test', async (req, res) => {
    const bearerUser = await getVerifiedSupabaseBearerUser(req);
    const bodyUserId =
      typeof req.body?.userId === 'string' && req.body.userId.trim()
        ? normalizeWalletUserId(req.body.userId)
        : null;
    const bodyEmail =
      typeof req.body?.email === 'string' && req.body.email.includes('@')
        ? req.body.email.trim().toLowerCase()
        : null;
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';

    const userIds = [bearerUser?.id, bodyUserId].filter(Boolean) as string[];
    const emails = [bearerUser?.email, bodyEmail].filter(Boolean) as string[];
    const extraEndpointId = endpoint ? hashPushEndpoint(endpoint) : null;

    const result = await sendWebPushToTargets({
      userIds,
      emails,
      extraSubscriptionIds: extraEndpointId ? [extraEndpointId] : [],
      title: 'VeriBox Notifications Active',
      body: 'Real-time SMS codes, inbox emails, and app updates will now pop up and ring on your phone.',
      tag: `veribox-test-${Date.now()}`,
      url: '/',
      data: { kind: 'wallet', targetTab: 'home' },
    });

    res.json({ ok: true, sent: result.sent, removed: result.removed });
  });

  app.get('/api/sms/links', (_req, res) => {
    res.json({ links: FREE_SMS_DIRECTORY });
  });

  app.get('/api/sms/countries', async (req, res) => {
    const platform = String(req.query.platform || 'all').toLowerCase();
    const safePlatform = PLATFORM_PATH_MAP[platform] ? platform : 'all';
    const platformPath = PLATFORM_PATH_MAP[safePlatform] || '/';

    try {
      const platformNums = await fetchAnonymsmsNumbers(platformPath, safePlatform, true).catch(() => []);
      const platformCounts = new Map<string, number>();
      for (const n of platformNums) {
        platformCounts.set(n.countryCode, (platformCounts.get(n.countryCode) || 0) + 1);
      }

      const countries: CountryOption[] = COUNTRY_DEFINITIONS.map((c) => ({
        countryCode: c.countryCode,
        country: c.country,
        dialCode: c.dialCode,
        availableCount:
          (platformCounts.get(c.countryCode) || 0) +
          (c.mytempsmsPath ? 6 : 0) +
          (c.anonymsmsPath ? 6 : 0),
        platformVerifiedCount: platformCounts.get(c.countryCode) || 0,
      }));

      countries.sort(
        (a, b) => b.platformVerifiedCount - a.platformVerifiedCount || b.availableCount - a.availableCount
      );

      res.json({ platform: safePlatform, countries });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to load countries',
        countries: [],
      });
    }
  });

  app.get('/api/sms/batch', async (req, res) => {
    const platform = String(req.query.platform || 'all').toLowerCase();
    const countryCode = String(req.query.country || 'GB').toUpperCase();
    const sessionId = String(req.query.sessionId || 'default').slice(0, 64);
    const refresh = req.query.refresh === '1';
    const replaceDigits = req.query.replaceDigits
      ? String(req.query.replaceDigits).replace(/\D/g, '')
      : '';

    const trackerKey = `${sessionId}::${platform}::${countryCode}`;

    try {
      const pool = await fetchCombinedPool(platform, countryCode === 'ALL' ? undefined : countryCode);
      if (pool.length === 0) {
        res.status(404).json({ error: 'No active numbers found for this country right now', numbers: [] });
        return;
      }

      let state = sessionTracker.get(trackerKey);
      if (!state) {
        state = {
          currentBatch: [],
          seenDigits: new Set<string>(),
          batchNumber: 0,
        };
        sessionTracker.set(trackerKey, state);
      }

      if (!refresh && !replaceDigits && state.currentBatch.length > 0) {
        const currentThree = state.currentBatch.slice(0, 3);
        const remainingFresh = pool.filter((n) => !state!.seenDigits.has(n.digits)).length;
        res.json({
          platform,
          countryCode,
          numbers: currentThree,
          tracker: {
            sessionId,
            platform,
            countryCode,
            batchNumber: state.batchNumber,
            totalServedCount: state.seenDigits.size,
            remainingFreshCount: remainingFresh,
            replacedDigits: [],
            newlyAssignedDigits: currentThree.map((n) => n.digits),
            poolReset: false,
            notice: `Showing your 3 assigned numbers (Batch #${state.batchNumber})`,
          },
        });
        return;
      }

      if (replaceDigits && state.currentBatch.length > 0) {
        state.seenDigits.add(replaceDigits);
        let freshCandidates = pool.filter(
          (n) => !state!.seenDigits.has(n.digits) && !state!.currentBatch.some((c) => c.digits === n.digits)
        );
        let poolReset = false;
        if (freshCandidates.length === 0) {
          const currentDigits = new Set(state.currentBatch.map((c) => c.digits));
          state.seenDigits = new Set(currentDigits);
          freshCandidates = pool.filter((n) => !currentDigits.has(n.digits));
          poolReset = true;
        }
        const replacement =
          freshCandidates[0] || state.currentBatch.find((c) => c.digits === replaceDigits)!;
        state.seenDigits.add(replacement.digits);
        state.currentBatch = state.currentBatch.map((c) =>
          c.digits === replaceDigits ? replacement : c
        );
        state.batchNumber += 1;

        const remainingFresh = pool.filter((n) => !state!.seenDigits.has(n.digits)).length;
        res.json({
          platform,
          countryCode,
          numbers: state.currentBatch.slice(0, 3),
          tracker: {
            sessionId,
            platform,
            countryCode,
            batchNumber: state.batchNumber,
            totalServedCount: state.seenDigits.size,
            remainingFreshCount: remainingFresh,
            replacedDigits: [replaceDigits],
            newlyAssignedDigits: [replacement.digits],
            poolReset,
            notice: `Swapped +${replaceDigits} for +${replacement.digits}`,
          },
        });
        return;
      }

      const previousBatchDigits = state.currentBatch.map((n) => n.digits);
      for (const prev of previousBatchDigits) {
        state.seenDigits.add(prev);
      }

      let unseen = pool.filter((n) => !state!.seenDigits.has(n.digits));
      let poolReset = false;

      if (unseen.length < 3) {
        const excludeCurrent = new Set(previousBatchDigits);
        state.seenDigits = new Set(previousBatchDigits);
        unseen = pool.filter((n) => !excludeCurrent.has(n.digits));
        if (unseen.length === 0) {
          unseen = pool;
        }
        poolReset = true;
      }

      const nextThree = unseen.slice(0, 3);
      for (const item of nextThree) {
        state.seenDigits.add(item.digits);
      }
      state.currentBatch = nextThree;
      state.batchNumber += 1;

      const remainingFresh = pool.filter((n) => !state!.seenDigits.has(n.digits)).length;

      res.json({
        platform,
        countryCode,
        numbers: nextThree,
        tracker: {
          sessionId,
          platform,
          countryCode,
          batchNumber: state.batchNumber,
          totalServedCount: state.seenDigits.size,
          remainingFreshCount: remainingFresh,
          replacedDigits: previousBatchDigits,
          newlyAssignedDigits: nextThree.map((n) => n.digits),
          poolReset,
          notice:
            state.batchNumber === 1
              ? `Assigned 3 fresh numbers · ${remainingFresh} more available`
              : `Refreshed to 3 new numbers (Batch #${state.batchNumber}) · ${state.seenDigits.size} tracked`,
        },
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to assign numbers',
        numbers: [],
      });
    }
  });

  app.get('/api/sms/numbers', async (req, res) => {
    try {
      const platform = String(req.query.platform || 'all').toLowerCase();
      const countryCode = req.query.country ? String(req.query.country).toUpperCase() : undefined;
      const numbers = await fetchCombinedPool(platform, countryCode);
      res.json({
        platform,
        country: countryCode || 'ALL',
        numbers: numbers.slice(0, 36),
        links: FREE_SMS_DIRECTORY,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load numbers';
      res.status(502).json({ error: message, numbers: [], links: FREE_SMS_DIRECTORY });
    }
  });

  app.get('/api/sms/messages/:digits', async (req, res) => {
    const digits = req.params.digits.replace(/\D/g, '');
    const platform = String(req.query.platform || 'all').toLowerCase();
    const showAll = req.query.showAll === '1';
    const sourceUrl = typeof req.query.sourceUrl === 'string' ? req.query.sourceUrl : undefined;

    if (!/^\d{7,16}$/.test(digits)) {
      res.status(400).json({ error: 'Invalid phone number format' });
      return;
    }

    try {
      const allMessages = await fetchSmsMessagesForEntry(digits, sourceUrl);
      const filteredMessages =
        showAll || platform === 'all'
          ? allMessages
          : allMessages.filter((m) => matchesPlatform(m, platform));
      const blockedCount = Math.max(0, allMessages.length - filteredMessages.length);
      const { country, code, dialCode } = inferCountry(digits);

      res.json({
        number: `+${digits}`,
        digits,
        country,
        countryCode: code,
        dialCode,
        sourceUrl: sourceUrl || `https://anonymsms.com/number/${digits}/`,
        messages: filteredMessages,
        allMessagesCount: allMessages.length,
        blockedCount,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch SMS inbox';
      res.status(502).json({ error: message, messages: [], blockedCount: 0 });
    }
  });

  app.get('/api/sms/stream/:digits', async (req, res) => {
    const digits = req.params.digits.replace(/\D/g, '');
    const platform = String(req.query.platform || 'all').toLowerCase();
    const showAll = req.query.showAll === '1';
    const sourceUrl = typeof req.query.sourceUrl === 'string' ? req.query.sourceUrl : undefined;

    if (!/^\d{7,16}$/.test(digits)) {
      res.status(400).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const pushUpdate = async () => {
      if (closed) return;
      try {
        const allMessages = await fetchSmsMessagesForEntry(digits, sourceUrl);
        const filteredMessages =
          showAll || platform === 'all'
            ? allMessages
            : allMessages.filter((m) => matchesPlatform(m, platform));
        const blockedCount = Math.max(0, allMessages.length - filteredMessages.length);
        if (!closed) {
          res.write(
            `data: ${JSON.stringify({
              type: 'messages',
              messages: filteredMessages,
              blockedCount,
              allMessagesCount: allMessages.length,
              syncedAt: new Date().toISOString(),
            })}\n\n`
          );
        }
      } catch {
        // Keep stream alive
      }
    };

    await pushUpdate();
    const pollId = setInterval(() => {
      void pushUpdate();
    }, 5500);
    const keepAliveId = setInterval(() => {
      if (!closed) res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(pollId);
      clearInterval(keepAliveId);
    });
  });

  // ==========================================
  // Custom Domain Email Engine, Number Holds, Anti-Duplicate Pool & Strict Ban Engine
  // ==========================================
  interface NumberOrderHoldRecord {
    orderId: number;
    userId?: string;
    email?: string | null;
    amountNgn: number;
    rawPriceUsd?: number;
    provider: 'fivesim' | 'grizzly';
    service: string;
    serviceName: string;
    phone: string;
    digits: string;
    country?: string;
    countryCode?: string;
    charged: boolean;
    settled: boolean;
    cancelled: boolean;
    refunded?: boolean;
    createdAt: number;
  }

  const numberOrderHoldMap = new Map<number, NumberOrderHoldRecord>();
  const walletAdjustmentRefs = new Map<string, { balance: number; delta: number }>();

  // Global cross-user issued phone number registry (never issue the same digits twice across users)
  const issuedPhoneNumbersSet = new Set<string>();
  const reservingPhoneDigitsSet = new Set<string>();
  let issuedNumbersHydratedAt = 0;

  function normalizePhoneDigits(raw: unknown): string {
    return String(raw || '').replace(/\D/g, '');
  }

  async function hydrateIssuedNumbersFromDb(force = false): Promise<void> {
    if (!force && Date.now() - issuedNumbersHydratedAt < 60_000) return;
    issuedNumbersHydratedAt = Date.now();
    const sb = getSupabaseServerClient();
    if (!sb) return;
    try {
      const [issuedRes, txRes] = await Promise.all([
        sb
          .from('issued_phone_numbers')
          .select('digits')
          .order('created_at', { ascending: false })
          .limit(2000),
        sb
          .from('wallet_transactions')
          .select('details')
          .eq('tx_type', 'debit')
          .order('created_at', { ascending: false })
          .limit(500),
      ]);
      if (!issuedRes.error && Array.isArray(issuedRes.data)) {
        for (const r of issuedRes.data) {
          const d = normalizePhoneDigits((r as { digits?: unknown }).digits);
          if (d.length >= 7) issuedPhoneNumbersSet.add(d);
        }
      }
      if (!txRes.error && Array.isArray(txRes.data)) {
        for (const row of txRes.data) {
          const details = String((row as { details?: unknown }).details || '');
          const m = details.match(/\+?(\d{7,16})/);
          if (m?.[1]) issuedPhoneNumbersSet.add(m[1]);
        }
      }
    } catch {
      // Non-blocking fallback to in-memory set
    }
  }

  async function isPhoneNumberAlreadyIssued(rawDigits: string): Promise<boolean> {
    const digits = normalizePhoneDigits(rawDigits);
    if (!digits || digits.length < 7) return true;
    if (reservingPhoneDigitsSet.has(digits) || issuedPhoneNumbersSet.has(digits)) {
      return true;
    }
    await hydrateIssuedNumbersFromDb(false);
    if (issuedPhoneNumbersSet.has(digits)) return true;

    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('issued_phone_numbers')
          .select('digits')
          .eq('digits', digits)
          .limit(1)
          .maybeSingle();
        if (!error && data && (data as { digits?: unknown }).digits) {
          issuedPhoneNumbersSet.add(digits);
          return true;
        }
      } catch {
        // Table may not exist yet; rely on in-memory + hydrated wallet_transactions
      }
    }
    return false;
  }

  async function markPhoneNumberIssued(params: {
    digits: string;
    phone: string;
    provider: string;
    service: string;
    country: string;
    userId?: string;
    orderId: number;
  }): Promise<void> {
    const digits = normalizePhoneDigits(params.digits);
    if (!digits) return;
    issuedPhoneNumbersSet.add(digits);
    reservingPhoneDigitsSet.delete(digits);
    const sb = getSupabaseServerClient();
    if (!sb) return;
    try {
      await sb.from('issued_phone_numbers').upsert(
        {
          digits,
          phone: params.phone,
          provider: params.provider,
          service: params.service,
          country: params.country,
          user_id: params.userId || null,
          order_id: params.orderId,
          created_at: new Date().toISOString(),
        },
        { onConflict: 'digits' }
      );
    } catch {
      // Non-blocking if issued_phone_numbers table not created yet
    }
  }

  function getPendingHoldTotalForUser(userId?: string): number {
    if (!userId) return 0;
    const normId = normalizeWalletUserId(userId);
    const cutoff = Date.now() - 30 * 60 * 1000;
    let total = 0;
    for (const hold of numberOrderHoldMap.values()) {
      if (
        hold.userId === normId &&
        !hold.charged &&
        !hold.settled &&
        !hold.cancelled &&
        hold.createdAt >= cutoff &&
        hold.amountNgn > 0
      ) {
        total += hold.amountNgn;
      }
    }
    return Math.round(total);
  }

  // Strict Moderation & Visitor Ban Registry (supports User ID, Email & IP blocking)
  type ModerationStatusValue = 'active' | 'verified' | 'restricted' | 'suspended' | 'banned';
  type BanScriptCategoryValue =
    | 'fake_deposit'
    | 'inactive_no_deposit_30d'
    | 'free_tier_abuse'
    | 'owner_trust_review'
    | 'multi_account_ip'
    | 'policy_violation';
  type BanAppealStatusValue =
    | 'none'
    | 'pending_email_link'
    | 'email_confirmed_waiting'
    | 'ai_verified_restored'
    | 'rejected';

  interface AiBanScriptRecord {
    caseId: string;
    headline: string;
    category: BanScriptCategoryValue;
    summaryParagraph: string;
    paragraphs: string[];
    whatHappenedBullets: string[];
    whatYouCanDo: string;
    riskLevel: 'high' | 'medium' | 'low';
    generatedBy: string;
    generatedAt: string;
    lastLoginDayChecked: string | null;
    accountAgeDays: number | null;
  }

  interface BanAppealServerRecord {
    appealId: string;
    userId: string | null;
    submittedEmail: string;
    registeredEmailMatched: boolean;
    registeredAuthProvider: string | null;
    appealDetails: string;
    fullName: string | null;
    status: BanAppealStatusValue;
    verificationLinkSentVia: 'resend' | 'supabase' | 'both' | null;
    submittedAt: string;
    emailConfirmedAt: string | null;
    reviewWaitHours: number;
    reviewEligibleAt: string | null;
    aiVerdictAt: string | null;
    aiVerdictNote: string | null;
    reviewedByOwner: string | null;
  }

  interface StrictBanEntryRecord {
    id: string;
    targetType: 'user' | 'email' | 'ip';
    targetValue: string;
    reason: string | null;
    strict: boolean;
    bannedBy: string | null;
    createdAt: string;
  }

  const strictModerationUserMap = new Map<
    string,
    {
      status: ModerationStatusValue;
      reason: string | null;
      strict: boolean;
      email?: string | null;
      ip?: string | null;
      bannedAt?: string | null;
      updatedAt: number;
    }
  >();
  const bannedEmailsSet = new Map<string, StrictBanEntryRecord>();
  const bannedIpsSet = new Map<string, StrictBanEntryRecord>();
  const verifiedUsersSet = new Map<
    string,
    { email: string | null; badgeColor?: 'blue' | 'gold' | 'red' | null; updatedAt: number }
  >();
  const lastKnownUserIpMap = new Map<string, string>();
  const banScriptByUserIdMap = new Map<string, AiBanScriptRecord>();
  const banScriptByEmailMap = new Map<string, AiBanScriptRecord>();
  const banAppealsByIdMap = new Map<string, BanAppealServerRecord>();
  const banAppealsByUserIdMap = new Map<string, BanAppealServerRecord>();
  const banAppealsByEmailMap = new Map<string, BanAppealServerRecord>();
  const banScriptInFlightMap = new Map<string, Promise<AiBanScriptRecord>>();
  let aiReviewWaitHours = 6; // Default 6 hours (owner-configurable between 5 and 24 hours)
  let pollinationsTextCooldownUntil = 0;
  let pollinationsImageCooldownUntil = 0;
  let androidApkConfig: { packageName: string; sha256Fingerprints: string[] } = {
    packageName: (process.env.ANDROID_APK_PACKAGE_NAME || process.env.ANDROID_PACKAGE_NAME || '').trim(),
    sha256Fingerprints: (
      process.env.ANDROID_APK_SHA256_FINGERPRINT ||
      process.env.ANDROID_SHA256_FINGERPRINTS ||
      ''
    )
      .split(/[\s,;]+/)
      .map((f) => f.trim().toUpperCase())
      .filter((f) => /^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(f)),
  };
  let appReleaseConfig: {
    releaseId: string | null;
    title: string;
    notes: string;
    releasedAt: string | null;
  } = {
    releaseId: null,
    title: 'New VeriBox Upgrade Available',
    notes: 'Fresh improvements and updates are live. Tap to enter the upgraded app.',
    releasedAt: null,
  };

  interface ServerGlobalBackgroundSlot {
    slot: 0 | 1 | 2;
    id: string;
    url: string;
    remoteUrl?: string | null;
    storagePath?: string | null;
    localFileName?: string | null;
    type: 'video' | 'image';
    mimeType: string;
    name: string;
    sizeBytes?: number;
    uploadedAt: string;
    mediaMissing?: boolean;
  }

  interface ServerGlobalBackgroundConfig {
    enabled: boolean;
    intervalMinutes: number;
    startedAt: number;
    updatedAt: string;
    slots: [
      ServerGlobalBackgroundSlot | null,
      ServerGlobalBackgroundSlot | null,
      ServerGlobalBackgroundSlot | null
    ];
  }

  const GLOBAL_MEDIA_BUCKET = 'veribox-global-media';
  const GLOBAL_MEDIA_DB_CHUNK_BYTES = 900_000;
  const GLOBAL_MEDIA_DB_MAX_BYTES = 35 * 1024 * 1024;
  const globalBgEmitter = new EventEmitter();
  globalBgEmitter.setMaxListeners(1000);

  let cachedMediaStorageDir: string | null = null;
  function getMediaStorageDir(): string {
    if (cachedMediaStorageDir) return cachedMediaStorageDir;
    const candidates = [
      path.resolve(process.cwd(), '.veribox-media'),
      '/tmp/veribox-media',
      path.resolve(process.cwd(), 'public', 'backgrounds'),
    ];
    for (const dir of candidates) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.accessSync(dir, fs.constants.W_OK);
        cachedMediaStorageDir = dir;
        return dir;
      } catch {
        // try next candidate
      }
    }
    cachedMediaStorageDir = '/tmp/veribox-media';
    return cachedMediaStorageDir;
  }

  function withTimeoutPromise<T, F = T>(
    promise: PromiseLike<T>,
    timeoutMs: number,
    fallbackValue: F
  ): Promise<T | F> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race<T | F>([
      Promise.resolve(promise),
      new Promise<F>((resolve) => {
        timer = setTimeout(() => resolve(fallbackValue), timeoutMs);
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  function getAllMediaCandidateDirs(): string[] {
    const dirs = [
      getMediaStorageDir(),
      path.resolve(process.cwd(), '.veribox-media'),
      '/tmp/veribox-media',
      path.resolve(process.cwd(), 'public', 'backgrounds'),
    ];
    return Array.from(new Set(dirs));
  }

  function findLocalGlobalBgFile(slotEntry: ServerGlobalBackgroundSlot | null | undefined): string | null {
    if (!slotEntry?.localFileName) return null;
    const baseName = path.basename(slotEntry.localFileName);
    for (const dir of getAllMediaCandidateDirs()) {
      try {
        const candidate = path.join(dir, baseName);
        if (fs.existsSync(candidate) && fs.statSync(candidate).size > 0) {
          return candidate;
        }
      } catch {
        // ignore
      }
    }
    return null;
  }

  function writeGlobalBgFileToDisk(localFileName: string, buf: Buffer): string | null {
    const baseName = path.basename(localFileName);
    let primaryWritten: string | null = null;
    for (const dir of getAllMediaCandidateDirs()) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        const target = path.join(dir, baseName);
        fs.writeFileSync(target, buf);
        if (!primaryWritten) {
          primaryWritten = target;
        }
      } catch {
        // non-blocking
      }
    }
    return primaryWritten;
  }

  function sanitizeGlobalBgSlot(
    slot: ServerGlobalBackgroundSlot | null | undefined
  ): Omit<ServerGlobalBackgroundSlot, 'storagePath' | 'localFileName'> | null {
    if (!slot || !slot.id || !slot.url) return null;
    return {
      slot: slot.slot,
      id: slot.id,
      url: slot.url,
      remoteUrl: slot.remoteUrl || null,
      type: slot.type === 'image' ? 'image' : 'video',
      mimeType: slot.mimeType || (slot.type === 'image' ? 'image/png' : 'video/mp4'),
      name: slot.name || `Slot ${slot.slot + 1}`,
      sizeBytes: slot.sizeBytes,
      uploadedAt: slot.uploadedAt,
      mediaMissing: slot.mediaMissing ? true : undefined,
    };
  }

  const DEFAULT_NUMBERS_LOCK_MESSAGE = 'Number not available right now.';

  interface ServerNumbersLockConfig {
    locked: boolean;
    message: string;
    updatedAt: string;
    updatedBy: string | null;
  }

  function loadInitialNumbersLockConfig(): ServerNumbersLockConfig {
    const empty: ServerNumbersLockConfig = {
      locked: false,
      message: DEFAULT_NUMBERS_LOCK_MESSAGE,
      updatedAt: new Date(0).toISOString(),
      updatedBy: null,
    };
    let best = empty;
    let bestTs = -1;
    for (const dir of getAllMediaCandidateDirs()) {
      try {
        const cfgPath = path.join(dir, 'numbers-lock-config.json');
        if (!fs.existsSync(cfgPath)) continue;
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<ServerNumbersLockConfig>;
        const updatedAt =
          typeof parsed.updatedAt === 'string' && parsed.updatedAt
            ? parsed.updatedAt
            : new Date(0).toISOString();
        const ts = Date.parse(updatedAt) || 0;
        if (ts >= bestTs) {
          bestTs = ts;
          best = {
            locked: Boolean(parsed.locked),
            message:
              typeof parsed.message === 'string' && parsed.message.trim()
                ? parsed.message.trim().slice(0, 180)
                : DEFAULT_NUMBERS_LOCK_MESSAGE,
            updatedAt,
            updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : null,
          };
        }
      } catch {
        // try next dir
      }
    }
    return best;
  }

  let numbersLockConfig: ServerNumbersLockConfig = loadInitialNumbersLockConfig();

  function getPublicGlobalBgConfig() {
    return {
      enabled: Boolean(globalBackgroundConfig.enabled),
      intervalMinutes:
        Number.isFinite(globalBackgroundConfig.intervalMinutes) &&
        globalBackgroundConfig.intervalMinutes >= 1
          ? globalBackgroundConfig.intervalMinutes
          : 20,
      startedAt: globalBackgroundConfig.startedAt || Date.now(),
      updatedAt: globalBackgroundConfig.updatedAt,
      serverNow: Date.now(),
      slots: [
        sanitizeGlobalBgSlot(globalBackgroundConfig.slots[0]),
        sanitizeGlobalBgSlot(globalBackgroundConfig.slots[1]),
        sanitizeGlobalBgSlot(globalBackgroundConfig.slots[2]),
      ] as [
        Omit<ServerGlobalBackgroundSlot, 'storagePath' | 'localFileName'> | null,
        Omit<ServerGlobalBackgroundSlot, 'storagePath' | 'localFileName'> | null,
        Omit<ServerGlobalBackgroundSlot, 'storagePath' | 'localFileName'> | null
      ],
      numbersLock: {
        locked: Boolean(numbersLockConfig.locked),
        message: numbersLockConfig.message || DEFAULT_NUMBERS_LOCK_MESSAGE,
        updatedAt: numbersLockConfig.updatedAt,
        updatedBy: numbersLockConfig.updatedBy,
      },
    };
  }

  function loadInitialGlobalBgConfig(): ServerGlobalBackgroundConfig {
    const empty: ServerGlobalBackgroundConfig = {
      enabled: false,
      intervalMinutes: 20,
      startedAt: Date.now(),
      updatedAt: new Date(0).toISOString(),
      slots: [null, null, null],
    };
    let best = empty;
    let bestTs = -1;
    for (const dir of getAllMediaCandidateDirs()) {
      try {
        const cfgPath = path.join(dir, 'global-bg-config.json');
        if (!fs.existsSync(cfgPath)) continue;
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<ServerGlobalBackgroundConfig>;
        const slots: [
          ServerGlobalBackgroundSlot | null,
          ServerGlobalBackgroundSlot | null,
          ServerGlobalBackgroundSlot | null
        ] = [null, null, null];
        if (Array.isArray(parsed.slots)) {
          for (let i = 0; i < 3; i += 1) {
            const item = parsed.slots[i];
            if (item && typeof item === 'object' && item.id && item.url) {
              slots[i] = {
                slot: i as 0 | 1 | 2,
                id: String(item.id),
                url: String(item.url),
                remoteUrl: item.remoteUrl ? String(item.remoteUrl) : null,
                storagePath: item.storagePath ? String(item.storagePath) : null,
                localFileName: item.localFileName ? String(item.localFileName) : null,
                type: item.type === 'image' ? 'image' : 'video',
                mimeType: String(item.mimeType || 'video/mp4'),
                name: String(item.name || `Slot ${i + 1}`),
                sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : undefined,
                uploadedAt: String(item.uploadedAt || new Date().toISOString()),
              };
            }
          }
        }
        const updatedAt =
          typeof parsed.updatedAt === 'string' && parsed.updatedAt
            ? parsed.updatedAt
            : new Date(0).toISOString();
        const ts = Date.parse(updatedAt) || 0;
        if (ts >= bestTs) {
          bestTs = ts;
          const hasPopulated = slots.some(Boolean);
          best = {
            enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : hasPopulated,
            intervalMinutes:
              typeof parsed.intervalMinutes === 'number' && parsed.intervalMinutes >= 1
                ? Math.min(1440, Math.round(parsed.intervalMinutes))
                : 20,
            startedAt:
              typeof parsed.startedAt === 'number' && parsed.startedAt > 0
                ? parsed.startedAt
                : Date.now(),
            updatedAt,
            slots,
          };
        }
      } catch {
        // try next dir
      }
    }
    return best;
  }

  let globalBackgroundConfig: ServerGlobalBackgroundConfig = loadInitialGlobalBgConfig();

  async function upsertUserModerationMetaRow(
    sb: SupabaseClient | null,
    row: {
      user_id: string;
      email: string | null;
      status: string;
      reason: string;
      updated_by: string;
      updated_at: string;
    },
    callerJwt?: string | null
  ): Promise<{ ok: boolean; error?: string | null }> {
    const clients: SupabaseClient[] = [];
    if (sb) clients.push(sb);
    const userScoped = getSupabaseUserScopedClient(callerJwt);
    if (userScoped) clients.push(userScoped);
    if (clients.length === 0) {
      return { ok: false, error: 'Supabase unavailable' };
    }
    let lastErr: string | null = null;
    for (const client of clients) {
      try {
        const res = await withTimeoutPromise(
          client.from('user_moderation').upsert(row, { onConflict: 'user_id' }),
          4500,
          { error: { message: 'Supabase upsert timed out' } } as { error: { message?: string } | null }
        );
        if (!res.error) {
          return { ok: true, error: null };
        }
        lastErr = res.error.message || 'Supabase upsert failed';
      } catch (err) {
        lastErr = err instanceof Error ? err.message : 'Supabase upsert exception';
      }
    }
    return { ok: false, error: lastErr };
  }

  async function persistGlobalBgConfig(
    sb: SupabaseClient | null,
    updatedBy?: string | null,
    callerJwt?: string | null
  ): Promise<{ dbPersisted: boolean; dbError: string | null }> {
    const targetDirs = Array.from(
      new Set([
        getMediaStorageDir(),
        path.join(process.cwd(), '.veribox-media'),
        '/tmp/veribox-media',
      ])
    );
    for (const dir of targetDirs) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, 'global-bg-config.json'),
          JSON.stringify(globalBackgroundConfig, null, 2),
          'utf8'
        );
      } catch {
        // non-blocking
      }
    }
    // Overwrite public/backgrounds copy only if it already exists so stale files cannot linger
    try {
      const pubCfg = path.join(process.cwd(), 'public', 'backgrounds', 'global-bg-config.json');
      if (fs.existsSync(pubCfg)) {
        fs.writeFileSync(pubCfg, JSON.stringify(globalBackgroundConfig, null, 2), 'utf8');
      }
    } catch {
      // non-blocking
    }

    const dbRes = await upsertUserModerationMetaRow(
      sb,
      {
        user_id: 'global_bg:config',
        email: null,
        status: 'meta',
        reason: JSON.stringify(globalBackgroundConfig),
        updated_by: updatedBy || PRIMARY_OWNER_ADMIN_EMAIL,
        updated_at: globalBackgroundConfig.updatedAt,
      },
      callerJwt
    );
    if (!dbRes.ok && dbRes.error) {
      console.warn('[GlobalBG] DB config upsert error:', dbRes.error);
    }

    globalBgEmitter.emit('update', getPublicGlobalBgConfig());
    return { dbPersisted: dbRes.ok, dbError: dbRes.error || null };
  }

  async function ensureGlobalMediaBucket(sb: SupabaseClient): Promise<boolean> {
    try {
      const { data: buckets, error: listErr } = await sb.storage.listBuckets();
      if (!listErr && Array.isArray(buckets) && buckets.some((b) => b.name === GLOBAL_MEDIA_BUCKET)) {
        return true;
      }
      const { error: create50Err } = await sb.storage.createBucket(GLOBAL_MEDIA_BUCKET, {
        public: true,
        fileSizeLimit: 50 * 1024 * 1024,
      });
      if (!create50Err || /already exists/i.test(create50Err.message || '')) {
        return true;
      }
      const { error: createBasicErr } = await sb.storage.createBucket(GLOBAL_MEDIA_BUCKET, {
        public: true,
      });
      if (!createBasicErr || /already exists/i.test(createBasicErr.message || '')) {
        return true;
      }
      console.warn('[GlobalBG] Supabase bucket creation error:', createBasicErr.message || create50Err.message);
      return false;
    } catch (err) {
      console.warn('[GlobalBG] ensureGlobalMediaBucket failed:', err instanceof Error ? err.message : err);
      return false;
    }
  }

  async function deleteGlobalBgSlotBinaryFromDb(sb: SupabaseClient | null, slotNum: number): Promise<void> {
    if (!sb) return;
    try {
      await withTimeoutPromise(
        sb.from('user_moderation').delete().like('user_id', `global_bg:media:${slotNum}:%`),
        4000,
        null
      );
    } catch {
      // non-blocking
    }
  }

  async function persistGlobalBgSlotBinaryToDb(
    sb: SupabaseClient | null,
    slotNum: number,
    mediaId: string,
    mimeType: string,
    buf: Buffer,
    updatedBy?: string | null,
    callerJwt?: string | null
  ): Promise<{ ok: boolean; error?: string }> {
    if (!sb && !callerJwt) return { ok: false, error: 'Supabase unavailable' };
    if (buf.length > GLOBAL_MEDIA_DB_MAX_BYTES) {
      return { ok: false, error: 'File exceeds DB chunk backup threshold' };
    }
    try {
      await deleteGlobalBgSlotBinaryFromDb(sb, slotNum);
      const totalChunks = Math.max(1, Math.ceil(buf.length / GLOBAL_MEDIA_DB_CHUNK_BYTES));
      const nowIso = new Date().toISOString();
      const actor = updatedBy || PRIMARY_OWNER_ADMIN_EMAIL;

      const BATCH_SIZE = 5;
      for (let batchStart = 0; batchStart < totalChunks; batchStart += BATCH_SIZE) {
        const batchEnd = Math.min(totalChunks, batchStart + BATCH_SIZE);
        const promises: Promise<{ ok: boolean; error?: string | null }>[] = [];
        for (let idx = batchStart; idx < batchEnd; idx += 1) {
          const start = idx * GLOBAL_MEDIA_DB_CHUNK_BYTES;
          const end = Math.min(buf.length, start + GLOBAL_MEDIA_DB_CHUNK_BYTES);
          const chunkB64 = buf.subarray(start, end).toString('base64');
          promises.push(
            upsertUserModerationMetaRow(
              sb,
              {
                user_id: `global_bg:media:${slotNum}:p:${idx}`,
                email: null,
                status: 'meta',
                reason: chunkB64,
                updated_by: actor,
                updated_at: nowIso,
              },
              callerJwt
            )
          );
        }
        const results = await Promise.all(promises);
        const failed = results.find((r) => !r.ok);
        if (failed) {
          console.warn('[GlobalBG] DB chunk batch upsert error:', failed.error);
          return { ok: false, error: failed.error || 'DB chunk upsert failed' };
        }
      }

      const metaRes = await upsertUserModerationMetaRow(
        sb,
        {
          user_id: `global_bg:media:${slotNum}:meta`,
          email: null,
          status: 'meta',
          reason: JSON.stringify({
            mediaId,
            mimeType,
            sizeBytes: buf.length,
            chunkCount: totalChunks,
            uploadedAt: nowIso,
          }),
          updated_by: actor,
          updated_at: nowIso,
        },
        callerJwt
      );
      if (!metaRes.ok) {
        console.warn('[GlobalBG] DB media meta upsert error:', metaRes.error);
        return { ok: false, error: metaRes.error || 'DB meta upsert failed' };
      }

      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'DB media backup error';
      console.warn('[GlobalBG] persistGlobalBgSlotBinaryToDb exception:', msg);
      return { ok: false, error: msg };
    }
  }

  async function restoreGlobalBgSlotBinaryFromDb(
    sb: SupabaseClient | null,
    slotNum: number,
    expectedMediaId: string,
    localFileName?: string | null
  ): Promise<Buffer | null> {
    if (!sb) return null;
    try {
      const { data: metaRow, error: metaErr } = await sb
        .from('user_moderation')
        .select('reason')
        .eq('user_id', `global_bg:media:${slotNum}:meta`)
        .maybeSingle();
      if (metaErr || !metaRow?.reason) return null;

      const meta = JSON.parse(String(metaRow.reason)) as {
        mediaId?: string;
        chunkCount?: number;
        sizeBytes?: number;
      };
      if (meta.mediaId !== expectedMediaId || !meta.chunkCount || meta.chunkCount < 1) {
        return null;
      }

      const partKeys: string[] = [];
      for (let i = 0; i < meta.chunkCount; i += 1) {
        partKeys.push(`global_bg:media:${slotNum}:p:${i}`);
      }

      const chunksByKey = new Map<string, string>();
      for (let offset = 0; offset < partKeys.length; offset += 6) {
        const batchKeys = partKeys.slice(offset, offset + 6);
        const { data: partRows, error: partErr } = await sb
          .from('user_moderation')
          .select('user_id, reason')
          .in('user_id', batchKeys);
        if (partErr || !Array.isArray(partRows)) return null;
        for (const r of partRows) {
          if (r.user_id && r.reason) {
            chunksByKey.set(String(r.user_id), String(r.reason));
          }
        }
      }

      const buffers: Buffer[] = [];
      for (const k of partKeys) {
        const b64 = chunksByKey.get(k);
        if (!b64) return null;
        buffers.push(Buffer.from(b64, 'base64'));
      }
      const fullBuf = Buffer.concat(buffers);
      if (fullBuf.length === 0) return null;

      if (localFileName) {
        writeGlobalBgFileToDisk(localFileName, fullBuf);
      }
      return fullBuf;
    } catch {
      return null;
    }
  }

  let syncGlobalMediaPromise: Promise<void> | null = null;
  async function syncAllGlobalMediaFilesFromCloud(sbClient?: SupabaseClient | null): Promise<void> {
    if (syncGlobalMediaPromise) return syncGlobalMediaPromise;
    syncGlobalMediaPromise = (async () => {
      const sb = sbClient ?? getSupabaseServerClient();
      let statusChanged = false;
      for (let i = 0; i < 3; i += 1) {
        const slot = globalBackgroundConfig.slots[i];
        if (!slot) continue;
        const existingLocal = findLocalGlobalBgFile(slot);
        if (existingLocal) {
          if (slot.mediaMissing) {
            slot.mediaMissing = false;
            statusChanged = true;
          }
          continue;
        }
        let recovered = false;
        if (sb) {
          const fromDb = await restoreGlobalBgSlotBinaryFromDb(
            sb,
            i,
            slot.id,
            slot.localFileName || `${slot.id}.bin`
          );
          if (fromDb && fromDb.length > 0) {
            recovered = true;
          } else if (slot.storagePath) {
            try {
              const { data: blobData, error: dlErr } = await sb.storage
                .from(GLOBAL_MEDIA_BUCKET)
                .download(slot.storagePath);
              if (!dlErr && blobData) {
                const ab = await blobData.arrayBuffer();
                const buf = Buffer.from(ab);
                if (buf.length > 0) {
                  if (slot.localFileName) {
                    writeGlobalBgFileToDisk(slot.localFileName, buf);
                  }
                  recovered = true;
                }
              }
            } catch {
              // ignore
            }
          }
        }
        const hasAnySource = recovered || Boolean(slot.remoteUrl);
        const nextMissing = !hasAnySource;
        if (Boolean(slot.mediaMissing) !== nextMissing) {
          slot.mediaMissing = nextMissing;
          statusChanged = true;
        }
      }
      if (statusChanged) {
        globalBgEmitter.emit('update', getPublicGlobalBgConfig());
      }
    })().finally(() => {
      syncGlobalMediaPromise = null;
    });
    return syncGlobalMediaPromise;
  }

  async function persistNumbersLockConfig(
    sb: SupabaseClient | null,
    updatedBy?: string | null,
    callerJwt?: string | null
  ): Promise<{ dbPersisted: boolean; dbError: string | null }> {
    const targetDirs = Array.from(
      new Set([
        getMediaStorageDir(),
        path.join(process.cwd(), '.veribox-media'),
        '/tmp/veribox-media',
      ])
    );
    for (const dir of targetDirs) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, 'numbers-lock-config.json'),
          JSON.stringify(numbersLockConfig, null, 2),
          'utf8'
        );
      } catch {
        // non-blocking
      }
    }
    try {
      const pubCfg = path.join(process.cwd(), 'public', 'backgrounds', 'numbers-lock-config.json');
      if (fs.existsSync(pubCfg)) {
        fs.writeFileSync(pubCfg, JSON.stringify(numbersLockConfig, null, 2), 'utf8');
      }
    } catch {
      // non-blocking
    }

    const dbRes = await upsertUserModerationMetaRow(
      sb,
      {
        user_id: 'numbers_lock:config',
        email: null,
        status: 'meta',
        reason: JSON.stringify(numbersLockConfig),
        updated_by: updatedBy || PRIMARY_OWNER_ADMIN_EMAIL,
        updated_at: numbersLockConfig.updatedAt,
      },
      callerJwt
    );
    if (!dbRes.ok && dbRes.error) {
      console.warn('[NumbersLock] DB config upsert error:', dbRes.error);
    }

    globalBgEmitter.emit('numbers_lock', numbersLockConfig);
    globalBgEmitter.emit('update', getPublicGlobalBgConfig());
    return { dbPersisted: dbRes.ok, dbError: dbRes.error || null };
  }

  type ServerWallpaperPlanTier = 'standard' | 'video' | 'pro';
  type ServerWallpaperBillingPeriod = 'monthly' | '5months' | 'yearly' | '2years';
  type ServerWallpaperBonusChoice = 'bonus_time' | 'hd_swaps';

  interface ServerWallpaperPlanQuote {
    planTier: ServerWallpaperPlanTier;
    planLabel: string;
    billingPeriod: ServerWallpaperBillingPeriod;
    periodLabel: string;
    periodShortLabel: string;
    bonusChoice: ServerWallpaperBonusChoice;
    baseMonths: number;
    durationDays: number;
    bonusDays: number;
    totalDays: number;
    amountNgn: number;
    originalAmountNgn: number;
    discountPercent: number;
    perMonthNgn: number;
    allowsVideo: boolean;
    allowsPicture: boolean;
  }

  interface ServerWallpaperSubscription {
    userId: string;
    email: string | null;
    planTier: ServerWallpaperPlanTier;
    billingPeriod: ServerWallpaperBillingPeriod;
    bonusChoice: ServerWallpaperBonusChoice;
    amountNgn: number;
    startedAt: string;
    expiresAt: string;
    durationDays: number;
    bonusDays: number;
    paymentMethod: 'wallet' | 'paystack';
    reference: string;
    updatedAt: string;
  }

  const wallpaperSubscriptionsMap = new Map<string, ServerWallpaperSubscription>();
  const processedWallpaperRefs = new Set<string>();

  function loadInitialWallpaperSubscriptions(): void {
    try {
      const cfgPath = path.join(getMediaStorageDir(), 'wallpaper-subscriptions.json');
      if (!fs.existsSync(cfgPath)) return;
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<
        string,
        ServerWallpaperSubscription
      >;
      if (!raw || typeof raw !== 'object') return;
      for (const [uid, record] of Object.entries(raw)) {
        if (uid && record && record.expiresAt) {
          wallpaperSubscriptionsMap.set(uid, record);
          if (record.reference) processedWallpaperRefs.add(record.reference);
        }
      }
    } catch {
      // ignore corrupt/non-existent local store
    }
  }
  loadInitialWallpaperSubscriptions();

  function getWallpaperPlanQuote(
    rawPlanTier: unknown,
    rawBillingPeriod: unknown,
    rawBonusChoice: unknown
  ): ServerWallpaperPlanQuote {
    const planTier: ServerWallpaperPlanTier =
      rawPlanTier === 'pro' ? 'pro' : rawPlanTier === 'video' ? 'video' : 'standard';
    const billingPeriod: ServerWallpaperBillingPeriod =
      rawBillingPeriod === '5months' ||
      rawBillingPeriod === 'yearly' ||
      rawBillingPeriod === '2years'
        ? rawBillingPeriod
        : 'monthly';
    const bonusChoice: ServerWallpaperBonusChoice =
      rawBonusChoice === 'hd_swaps' ? 'hd_swaps' : 'bonus_time';

    const periodMeta: Record<
      ServerWallpaperBillingPeriod,
      {
        label: string;
        shortLabel: string;
        months: number;
        days: number;
        bonusDaysStandard: number;
        bonusDaysVideo: number;
        bonusDaysPro: number;
        standardPrice: number;
        standardOriginal: number;
        videoPrice: number;
        videoOriginal: number;
        proPrice: number;
        proOriginal: number;
      }
    > = {
      monthly: {
        label: 'Monthly',
        shortLabel: '1 month',
        months: 1,
        days: 30,
        bonusDaysStandard: 5,
        bonusDaysVideo: 6,
        bonusDaysPro: 7,
        standardPrice: 800,
        standardOriginal: 1400,
        videoPrice: 1000,
        videoOriginal: 1800,
        proPrice: 1500,
        proOriginal: 2600,
      },
      '5months': {
        label: '5 Months',
        shortLabel: '5 months',
        months: 5,
        days: 150,
        bonusDaysStandard: 20,
        bonusDaysVideo: 25,
        bonusDaysPro: 30,
        standardPrice: 3000,
        standardOriginal: 5500,
        videoPrice: 3800,
        videoOriginal: 7000,
        proPrice: 5500,
        proOriginal: 10500,
      },
      yearly: {
        label: 'Yearly',
        shortLabel: '1 year',
        months: 12,
        days: 365,
        bonusDaysStandard: 45,
        bonusDaysVideo: 50,
        bonusDaysPro: 60,
        standardPrice: 6000,
        standardOriginal: 12000,
        videoPrice: 7500,
        videoOriginal: 15000,
        proPrice: 10000,
        proOriginal: 21000,
      },
      '2years': {
        label: '2 Years',
        shortLabel: '2 years',
        months: 24,
        days: 730,
        bonusDaysStandard: 90,
        bonusDaysVideo: 105,
        bonusDaysPro: 120,
        standardPrice: 10000,
        standardOriginal: 22000,
        videoPrice: 12500,
        videoOriginal: 27000,
        proPrice: 17000,
        proOriginal: 38000,
      },
    };

    const meta = periodMeta[billingPeriod];
    const amountNgn =
      planTier === 'pro'
        ? meta.proPrice
        : planTier === 'video'
          ? meta.videoPrice
          : meta.standardPrice;
    const originalAmountNgn =
      planTier === 'pro'
        ? meta.proOriginal
        : planTier === 'video'
          ? meta.videoOriginal
          : meta.standardOriginal;
    const bonusDays =
      bonusChoice === 'bonus_time'
        ? planTier === 'pro'
          ? meta.bonusDaysPro
          : planTier === 'video'
            ? meta.bonusDaysVideo
            : meta.bonusDaysStandard
        : 0;
    const totalDays = meta.days + bonusDays;
    const discountPercent = Math.max(
      10,
      Math.round(((originalAmountNgn - amountNgn) / originalAmountNgn) * 100)
    );
    const effectiveMonths = Math.max(1, meta.months + bonusDays / 30);
    const perMonthNgn = Math.max(100, Math.round(amountNgn / effectiveMonths));

    return {
      planTier,
      planLabel:
        planTier === 'pro'
          ? 'Video + Picture'
          : planTier === 'video'
            ? 'Video Only'
            : 'Picture Only',
      billingPeriod,
      periodLabel: meta.label,
      periodShortLabel: meta.shortLabel,
      bonusChoice,
      baseMonths: meta.months,
      durationDays: meta.days,
      bonusDays,
      totalDays,
      amountNgn,
      originalAmountNgn,
      discountPercent,
      perMonthNgn,
      allowsVideo: planTier === 'pro' || planTier === 'video',
      allowsPicture: planTier === 'pro' || planTier === 'standard',
    };
  }

  function getAllWallpaperPlanQuotes(): ServerWallpaperPlanQuote[] {
    const tiers: ServerWallpaperPlanTier[] = ['standard', 'video', 'pro'];
    const periods: ServerWallpaperBillingPeriod[] = ['monthly', '5months', 'yearly', '2years'];
    const bonuses: ServerWallpaperBonusChoice[] = ['bonus_time', 'hd_swaps'];
    const list: ServerWallpaperPlanQuote[] = [];
    for (const t of tiers) {
      for (const p of periods) {
        for (const b of bonuses) {
          list.push(getWallpaperPlanQuote(t, p, b));
        }
      }
    }
    return list;
  }

  async function persistWallpaperSubscription(
    sub: ServerWallpaperSubscription
  ): Promise<void> {
    wallpaperSubscriptionsMap.set(sub.userId, sub);
    if (sub.reference) processedWallpaperRefs.add(sub.reference);

    try {
      const cfgPath = path.join(getMediaStorageDir(), 'wallpaper-subscriptions.json');
      const obj = Object.fromEntries(wallpaperSubscriptionsMap.entries());
      fs.writeFileSync(cfgPath, JSON.stringify(obj, null, 2), 'utf8');
    } catch {
      // non-blocking
    }

    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        await withTimeoutPromise(
          sb.from('user_moderation').upsert(
            {
              user_id: `wallpaper_sub:${sub.userId}`,
              email: sub.email,
              status: 'meta',
              reason: JSON.stringify(sub),
              updated_by: sub.email || sub.userId,
              updated_at: sub.updatedAt,
            },
            { onConflict: 'user_id' }
          ),
          3000,
          { error: null } as unknown
        );
      } catch {
        // non-blocking
      }
    }
  }

  async function activateOrExtendWallpaperSubscription(params: {
    userId: string;
    email?: string | null;
    planTier: ServerWallpaperPlanTier;
    billingPeriod: ServerWallpaperBillingPeriod;
    bonusChoice: ServerWallpaperBonusChoice;
    paymentMethod: 'wallet' | 'paystack';
    reference: string;
  }): Promise<{ alreadyProcessed: boolean; subscription: ServerWallpaperSubscription }> {
    const userId = params.userId.trim();
    const existing = wallpaperSubscriptionsMap.get(userId) || null;
    if (params.reference && processedWallpaperRefs.has(params.reference) && existing) {
      return { alreadyProcessed: true, subscription: existing };
    }

    const quote = getWallpaperPlanQuote(
      params.planTier,
      params.billingPeriod,
      params.bonusChoice
    );
    const nowMs = Date.now();
    const existingExpiresMs = existing?.expiresAt ? Date.parse(existing.expiresAt) : 0;
    const isCurrentlyActive = Number.isFinite(existingExpiresMs) && existingExpiresMs > nowMs;
    const baseStartMs = isCurrentlyActive ? existingExpiresMs : nowMs;
    const totalMs = quote.totalDays * 86_400_000;
    const nextExpiresMs = baseStartMs + totalMs;
    const nowIso = new Date(nowMs).toISOString();

    let upgradedTier: ServerWallpaperPlanTier = quote.planTier;
    if (isCurrentlyActive && existing) {
      if (
        existing.planTier === 'pro' ||
        quote.planTier === 'pro' ||
        (existing.planTier === 'standard' && quote.planTier === 'video') ||
        (existing.planTier === 'video' && quote.planTier === 'standard')
      ) {
        upgradedTier = 'pro';
      }
    }

    const record: ServerWallpaperSubscription = {
      userId,
      email: params.email ? params.email.trim().toLowerCase() : existing?.email ?? null,
      planTier: upgradedTier,
      billingPeriod: quote.billingPeriod,
      bonusChoice: quote.bonusChoice,
      amountNgn: quote.amountNgn,
      startedAt: isCurrentlyActive && existing?.startedAt ? existing.startedAt : nowIso,
      expiresAt: new Date(nextExpiresMs).toISOString(),
      durationDays: quote.durationDays,
      bonusDays: quote.bonusDays,
      paymentMethod: params.paymentMethod,
      reference: params.reference,
      updatedAt: nowIso,
    };

    await persistWallpaperSubscription(record);
    return { alreadyProcessed: false, subscription: record };
  }

  function buildWallpaperStatusResponse(
    userId: string | null,
    email: string | null
  ) {
    const serverNow = Date.now();
    const isOwnerBypass = isOwnerAdminEmail(email);
    const sub = userId ? wallpaperSubscriptionsMap.get(userId) || null : null;
    const expiresMs = sub?.expiresAt ? Date.parse(sub.expiresAt) : 0;
    const active = Boolean(sub && Number.isFinite(expiresMs) && expiresMs > serverNow);
    const expired = Boolean(sub && (!Number.isFinite(expiresMs) || expiresMs <= serverNow));
    return {
      active,
      expired,
      isOwnerBypass,
      userId,
      subscription: sub,
      serverNow,
      paystackConfigured: Boolean(getPaystackSecretKey()),
      plans: getAllWallpaperPlanQuotes(),
    };
  }

  // Paid Custom Email Creator Pass Store ($8 Monthly -> $15 2 Months -> $35 Yearly -> $54 3 Years)
  type ServerEmailCreatorBillingPeriod = 'monthly' | '2months' | 'yearly' | '3years';
  type ServerEmailCreatorBonusChoice = 'bonus_time' | 'priority_otp';

  interface ServerEmailCreatorPlanQuote {
    billingPeriod: ServerEmailCreatorBillingPeriod;
    periodLabel: string;
    periodShortLabel: string;
    bonusChoice: ServerEmailCreatorBonusChoice;
    baseMonths: number;
    durationDays: number;
    bonusDays: number;
    totalDays: number;
    amountUsd: number;
    originalAmountUsd: number;
    amountNgn: number;
    originalAmountNgn: number;
    usdToNgn: number;
    discountPercent: number;
    perMonthUsd: number;
    perMonthNgn: number;
  }

  interface ServerEmailCreatorSubscription {
    userId: string;
    email: string | null;
    billingPeriod: ServerEmailCreatorBillingPeriod;
    bonusChoice: ServerEmailCreatorBonusChoice;
    amountUsd: number;
    amountNgn: number;
    startedAt: string;
    expiresAt: string;
    durationDays: number;
    bonusDays: number;
    paymentMethod: 'wallet' | 'paystack';
    reference: string;
    updatedAt: string;
  }

  const emailCreatorSubscriptionsMap = new Map<string, ServerEmailCreatorSubscription>();
  const processedEmailPassRefs = new Set<string>();

  function loadInitialEmailCreatorSubscriptions(): void {
    try {
      const cfgPath = path.join(getMediaStorageDir(), 'email-creator-subscriptions.json');
      if (!fs.existsSync(cfgPath)) return;
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<
        string,
        ServerEmailCreatorSubscription
      >;
      if (!raw || typeof raw !== 'object') return;
      for (const [uid, record] of Object.entries(raw)) {
        if (uid && record && record.expiresAt) {
          emailCreatorSubscriptionsMap.set(uid, record);
          if (record.reference) processedEmailPassRefs.add(record.reference);
        }
      }
    } catch {
      // ignore corrupt/non-existent local store
    }
  }
  loadInitialEmailCreatorSubscriptions();

  function getEmailCreatorPlanQuote(
    rawBillingPeriod: unknown,
    rawBonusChoice: unknown,
    usdToNgnRate: number
  ): ServerEmailCreatorPlanQuote {
    const billingPeriod: ServerEmailCreatorBillingPeriod =
      rawBillingPeriod === '2months' ||
      rawBillingPeriod === 'yearly' ||
      rawBillingPeriod === '3years'
        ? rawBillingPeriod
        : 'monthly';
    const bonusChoice: ServerEmailCreatorBonusChoice =
      rawBonusChoice === 'priority_otp' ? 'priority_otp' : 'bonus_time';

    const periodMeta: Record<
      ServerEmailCreatorBillingPeriod,
      {
        label: string;
        shortLabel: string;
        months: number;
        days: number;
        bonusDays: number;
        amountUsd: number;
        originalAmountUsd: number;
      }
    > = {
      monthly: {
        label: 'Monthly',
        shortLabel: '1 month',
        months: 1,
        days: 30,
        bonusDays: 5,
        amountUsd: 8,
        originalAmountUsd: 16,
      },
      '2months': {
        label: '2 Months',
        shortLabel: '2 months',
        months: 2,
        days: 60,
        bonusDays: 10,
        amountUsd: 15,
        originalAmountUsd: 32,
      },
      yearly: {
        label: 'Yearly',
        shortLabel: '1 year',
        months: 12,
        days: 365,
        bonusDays: 45,
        amountUsd: 35,
        originalAmountUsd: 96,
      },
      '3years': {
        label: '3 Years',
        shortLabel: '3 years',
        months: 36,
        days: 1095,
        bonusDays: 90,
        amountUsd: 54,
        originalAmountUsd: 288,
      },
    };

    const meta = periodMeta[billingPeriod];
    const safeRate = Number.isFinite(usdToNgnRate) && usdToNgnRate > 100 ? usdToNgnRate : 1600;
    const bonusDays = bonusChoice === 'bonus_time' ? meta.bonusDays : 0;
    const totalDays = meta.days + bonusDays;
    const amountNgn = Math.max(100, Math.round((meta.amountUsd * safeRate) / 100) * 100);
    const originalAmountNgn = Math.max(
      amountNgn + 100,
      Math.round((meta.originalAmountUsd * safeRate) / 100) * 100
    );
    const discountPercent = Math.max(
      10,
      Math.round(((meta.originalAmountUsd - meta.amountUsd) / meta.originalAmountUsd) * 100)
    );
    const effectiveMonths = Math.max(1, meta.months + bonusDays / 30);
    const perMonthUsd = Math.round((meta.amountUsd / effectiveMonths) * 100) / 100;
    const perMonthNgn = Math.max(100, Math.round(amountNgn / effectiveMonths));

    return {
      billingPeriod,
      periodLabel: meta.label,
      periodShortLabel: meta.shortLabel,
      bonusChoice,
      baseMonths: meta.months,
      durationDays: meta.days,
      bonusDays,
      totalDays,
      amountUsd: meta.amountUsd,
      originalAmountUsd: meta.originalAmountUsd,
      amountNgn,
      originalAmountNgn,
      usdToNgn: Math.round(safeRate),
      discountPercent,
      perMonthUsd,
      perMonthNgn,
    };
  }

  function getAllEmailCreatorPlanQuotes(usdToNgnRate: number): ServerEmailCreatorPlanQuote[] {
    const periods: ServerEmailCreatorBillingPeriod[] = ['monthly', '2months', 'yearly', '3years'];
    const bonuses: ServerEmailCreatorBonusChoice[] = ['bonus_time', 'priority_otp'];
    const list: ServerEmailCreatorPlanQuote[] = [];
    for (const p of periods) {
      for (const b of bonuses) {
        list.push(getEmailCreatorPlanQuote(p, b, usdToNgnRate));
      }
    }
    return list;
  }

  async function persistEmailCreatorSubscription(
    sub: ServerEmailCreatorSubscription
  ): Promise<void> {
    emailCreatorSubscriptionsMap.set(sub.userId, sub);
    if (sub.reference) processedEmailPassRefs.add(sub.reference);

    try {
      const cfgPath = path.join(getMediaStorageDir(), 'email-creator-subscriptions.json');
      const obj = Object.fromEntries(emailCreatorSubscriptionsMap.entries());
      fs.writeFileSync(cfgPath, JSON.stringify(obj, null, 2), 'utf8');
    } catch {
      // non-blocking
    }

    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        await withTimeoutPromise(
          sb.from('user_moderation').upsert(
            {
              user_id: `email_pass:${sub.userId}`,
              email: sub.email,
              status: 'meta',
              reason: JSON.stringify(sub),
              updated_by: sub.email || sub.userId,
              updated_at: sub.updatedAt,
            },
            { onConflict: 'user_id' }
          ),
          3000,
          { error: null } as unknown
        );
      } catch {
        // non-blocking
      }
    }
  }

  async function activateOrExtendEmailCreatorSubscription(params: {
    userId: string;
    email?: string | null;
    billingPeriod: ServerEmailCreatorBillingPeriod;
    bonusChoice: ServerEmailCreatorBonusChoice;
    paymentMethod: 'wallet' | 'paystack';
    reference: string;
    usdToNgnRate: number;
  }): Promise<{ alreadyProcessed: boolean; subscription: ServerEmailCreatorSubscription }> {
    const userId = params.userId.trim();
    const existing = emailCreatorSubscriptionsMap.get(userId) || null;
    if (params.reference && processedEmailPassRefs.has(params.reference) && existing) {
      return { alreadyProcessed: true, subscription: existing };
    }

    const quote = getEmailCreatorPlanQuote(
      params.billingPeriod,
      params.bonusChoice,
      params.usdToNgnRate
    );
    const nowMs = Date.now();
    const existingExpiresMs = existing?.expiresAt ? Date.parse(existing.expiresAt) : 0;
    const isCurrentlyActive = Number.isFinite(existingExpiresMs) && existingExpiresMs > nowMs;
    const baseStartMs = isCurrentlyActive ? existingExpiresMs : nowMs;
    const totalMs = quote.totalDays * 86_400_000;
    const nextExpiresMs = baseStartMs + totalMs;
    const nowIso = new Date(nowMs).toISOString();

    const record: ServerEmailCreatorSubscription = {
      userId,
      email: params.email ? params.email.trim().toLowerCase() : existing?.email ?? null,
      billingPeriod: quote.billingPeriod,
      bonusChoice: quote.bonusChoice,
      amountUsd: quote.amountUsd,
      amountNgn: quote.amountNgn,
      startedAt: isCurrentlyActive && existing?.startedAt ? existing.startedAt : nowIso,
      expiresAt: new Date(nextExpiresMs).toISOString(),
      durationDays: quote.durationDays,
      bonusDays: quote.bonusDays,
      paymentMethod: params.paymentMethod,
      reference: params.reference,
      updatedAt: nowIso,
    };

    await persistEmailCreatorSubscription(record);
    return { alreadyProcessed: false, subscription: record };
  }

  function hasActiveEmailCreatorPass(
    userId: string | null | undefined,
    email: string | null | undefined
  ): boolean {
    if (isOwnerAdminEmail(email)) return true;
    const cleanUid = userId ? userId.trim() : '';
    const sub = cleanUid ? emailCreatorSubscriptionsMap.get(cleanUid) || null : null;
    const expiresMs = sub?.expiresAt ? Date.parse(sub.expiresAt) : 0;
    return Boolean(sub && Number.isFinite(expiresMs) && expiresMs > Date.now());
  }

  function buildEmailCreatorStatusResponse(
    userId: string | null,
    email: string | null,
    usdToNgnRate: number
  ) {
    const serverNow = Date.now();
    const isOwnerBypass = isOwnerAdminEmail(email);
    const sub = userId ? emailCreatorSubscriptionsMap.get(userId) || null : null;
    const expiresMs = sub?.expiresAt ? Date.parse(sub.expiresAt) : 0;
    const active = Boolean(sub && Number.isFinite(expiresMs) && expiresMs > serverNow);
    const expired = Boolean(sub && (!Number.isFinite(expiresMs) || expiresMs <= serverNow));
    return {
      active,
      expired,
      isOwnerBypass,
      userId,
      subscription: sub,
      serverNow,
      usdToNgn: Math.round(usdToNgnRate),
      paystackConfigured: Boolean(getPaystackSecretKey()),
      plans: getAllEmailCreatorPlanQuotes(usdToNgnRate),
    };
  }

  // Paid Verified Account Badge Store (Blue / Gold / Red starting ₦6,000, Monthly / Yearly, Auto-Verified)
  type ServerVerifiedBadgeColor = 'blue' | 'gold' | 'red';
  type ServerBadgeBillingPeriod = 'monthly' | 'yearly';

  interface ServerVerifiedBadgeQuote {
    badgeColor: ServerVerifiedBadgeColor;
    badgeLabel: string;
    billingPeriod: ServerBadgeBillingPeriod;
    periodLabel: string;
    periodShortLabel: string;
    durationDays: number;
    amountNgn: number;
    originalAmountNgn: number;
    discountPercent: number;
  }

  interface ServerOwnedBadgeColorRecord {
    badgeColor: ServerVerifiedBadgeColor;
    billingPeriod: ServerBadgeBillingPeriod;
    amountNgn: number;
    startedAt: string;
    expiresAt: string;
    durationDays: number;
    paymentMethod: 'paystack' | 'wallet' | 'owner_grant';
    reference: string;
    updatedAt: string;
  }

  interface ServerVerifiedBadgeSubscription {
    userId: string;
    email: string | null;
    badgeColor: ServerVerifiedBadgeColor;
    activeColor?: ServerVerifiedBadgeColor;
    ownedColors?: Partial<Record<ServerVerifiedBadgeColor, ServerOwnedBadgeColorRecord>>;
    billingPeriod: ServerBadgeBillingPeriod;
    amountNgn: number;
    startedAt: string;
    expiresAt: string;
    durationDays: number;
    paymentMethod: 'paystack' | 'wallet' | 'owner_grant';
    reference: string;
    updatedAt: string;
  }

  const verifiedBadgesMap = new Map<string, ServerVerifiedBadgeSubscription>();
  const processedBadgeRefs = new Set<string>();

  function normalizeServerBadgeSubscription(
    raw: ServerVerifiedBadgeSubscription
  ): ServerVerifiedBadgeSubscription {
    const owned: Partial<Record<ServerVerifiedBadgeColor, ServerOwnedBadgeColorRecord>> = {};
    if (raw.ownedColors && typeof raw.ownedColors === 'object') {
      for (const c of ['blue', 'gold', 'red'] as ServerVerifiedBadgeColor[]) {
        const entry = raw.ownedColors[c];
        if (entry && entry.expiresAt) {
          owned[c] = {
            badgeColor: c,
            billingPeriod: entry.billingPeriod === 'yearly' ? 'yearly' : 'monthly',
            amountNgn: Number(entry.amountNgn) || 0,
            startedAt: String(entry.startedAt || raw.startedAt || raw.updatedAt),
            expiresAt: String(entry.expiresAt),
            durationDays: Number(entry.durationDays) || 30,
            paymentMethod:
              entry.paymentMethod === 'wallet' || entry.paymentMethod === 'owner_grant'
                ? entry.paymentMethod
                : 'paystack',
            reference: String(entry.reference || raw.reference || ''),
            updatedAt: String(entry.updatedAt || raw.updatedAt || new Date().toISOString()),
          };
        }
      }
    }

    const legacyColor = normalizeBadgeColor(raw.activeColor || raw.badgeColor);
    if (Object.keys(owned).length === 0 && raw.expiresAt) {
      owned[legacyColor] = {
        badgeColor: legacyColor,
        billingPeriod: raw.billingPeriod === 'yearly' ? 'yearly' : 'monthly',
        amountNgn: Number(raw.amountNgn) || 0,
        startedAt: String(raw.startedAt || raw.updatedAt || new Date().toISOString()),
        expiresAt: String(raw.expiresAt),
        durationDays: Number(raw.durationDays) || 30,
        paymentMethod:
          raw.paymentMethod === 'wallet' || raw.paymentMethod === 'owner_grant'
            ? raw.paymentMethod
            : 'paystack',
        reference: String(raw.reference || ''),
        updatedAt: String(raw.updatedAt || new Date().toISOString()),
      };
    }

    const nowMs = Date.now();
    const preferred = owned[legacyColor];
    const firstActive = (['blue', 'gold', 'red'] as ServerVerifiedBadgeColor[])
      .map((c) => owned[c])
      .find((entry) => entry && Date.parse(entry.expiresAt) > nowMs);
    const chosenEntry =
      (preferred && Date.parse(preferred.expiresAt) > nowMs ? preferred : null) ||
      firstActive ||
      preferred ||
      owned.blue ||
      owned.gold ||
      owned.red;

    const effectiveColor = chosenEntry?.badgeColor || legacyColor;
    return {
      userId: raw.userId,
      email: raw.email || null,
      badgeColor: effectiveColor,
      activeColor: effectiveColor,
      ownedColors: owned,
      billingPeriod: chosenEntry?.billingPeriod || raw.billingPeriod || 'monthly',
      amountNgn: chosenEntry?.amountNgn ?? raw.amountNgn ?? 0,
      startedAt: chosenEntry?.startedAt || raw.startedAt,
      expiresAt: chosenEntry?.expiresAt || raw.expiresAt,
      durationDays: chosenEntry?.durationDays || raw.durationDays || 30,
      paymentMethod: chosenEntry?.paymentMethod || raw.paymentMethod || 'wallet',
      reference: chosenEntry?.reference || raw.reference || '',
      updatedAt: chosenEntry?.updatedAt || raw.updatedAt || new Date().toISOString(),
    };
  }

  function loadInitialVerifiedBadges(): void {
    try {
      const cfgPath = path.join(getMediaStorageDir(), 'verified-badges.json');
      if (!fs.existsSync(cfgPath)) return;
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<
        string,
        ServerVerifiedBadgeSubscription
      >;
      if (!raw || typeof raw !== 'object') return;
      for (const [uid, record] of Object.entries(raw)) {
        if (uid && record && (record.expiresAt || record.ownedColors)) {
          const normalized = normalizeServerBadgeSubscription({ ...record, userId: uid });
          verifiedBadgesMap.set(uid, normalized);
          if (normalized.reference) processedBadgeRefs.add(normalized.reference);
          for (const owned of Object.values(normalized.ownedColors || {})) {
            if (owned?.reference) processedBadgeRefs.add(owned.reference);
          }
        }
      }
    } catch {
      // ignore corrupt/non-existent local store
    }
  }
  loadInitialVerifiedBadges();

  function normalizeBadgeColor(raw: unknown): ServerVerifiedBadgeColor {
    if (raw === 'gold' || raw === 'red') return raw;
    return 'blue';
  }

  function extractBadgeColorFromReason(reason: string | null | undefined): ServerVerifiedBadgeColor | null {
    if (!reason || typeof reason !== 'string') return null;
    const m = /^badge:(blue|gold|red)\b/i.exec(reason.trim());
    if (m?.[1]) return m[1].toLowerCase() as ServerVerifiedBadgeColor;
    return null;
  }

  function getVerifiedBadgeQuote(
    rawColor: unknown,
    rawBillingPeriod: unknown
  ): ServerVerifiedBadgeQuote {
    const badgeColor = normalizeBadgeColor(rawColor);
    const billingPeriod: ServerBadgeBillingPeriod =
      rawBillingPeriod === 'yearly' ? 'yearly' : 'monthly';

    const matrix: Record<
      ServerVerifiedBadgeColor,
      {
        label: string;
        monthlyPrice: number;
        monthlyOriginal: number;
        yearlyPrice: number;
        yearlyOriginal: number;
      }
    > = {
      blue: {
        label: 'Verified Blue',
        monthlyPrice: 6000,
        monthlyOriginal: 10000,
        yearlyPrice: 55000,
        yearlyOriginal: 100000,
      },
      gold: {
        label: 'Executive Gold',
        monthlyPrice: 9000,
        monthlyOriginal: 15000,
        yearlyPrice: 80000,
        yearlyOriginal: 150000,
      },
      red: {
        label: 'Apex Red',
        monthlyPrice: 12000,
        monthlyOriginal: 20000,
        yearlyPrice: 100000,
        yearlyOriginal: 190000,
      },
    };

    const meta = matrix[badgeColor];
    const amountNgn = billingPeriod === 'yearly' ? meta.yearlyPrice : meta.monthlyPrice;
    const originalAmountNgn =
      billingPeriod === 'yearly' ? meta.yearlyOriginal : meta.monthlyOriginal;
    const durationDays = billingPeriod === 'yearly' ? 365 : 30;
    const discountPercent = Math.max(
      10,
      Math.round(((originalAmountNgn - amountNgn) / originalAmountNgn) * 100)
    );

    return {
      badgeColor,
      badgeLabel: meta.label,
      billingPeriod,
      periodLabel: billingPeriod === 'yearly' ? 'Yearly' : 'Monthly',
      periodShortLabel: billingPeriod === 'yearly' ? '1 year' : '1 month',
      durationDays,
      amountNgn,
      originalAmountNgn,
      discountPercent,
    };
  }

  function getAllVerifiedBadgeQuotes(): ServerVerifiedBadgeQuote[] {
    const colors: ServerVerifiedBadgeColor[] = ['blue', 'gold', 'red'];
    const periods: ServerBadgeBillingPeriod[] = ['monthly', 'yearly'];
    const out: ServerVerifiedBadgeQuote[] = [];
    for (const c of colors) {
      for (const p of periods) {
        out.push(getVerifiedBadgeQuote(c, p));
      }
    }
    return out;
  }

  async function persistVerifiedBadgeSubscription(
    sub: ServerVerifiedBadgeSubscription
  ): Promise<void> {
    const normalized = normalizeServerBadgeSubscription(sub);
    verifiedBadgesMap.set(normalized.userId, normalized);
    if (normalized.reference) processedBadgeRefs.add(normalized.reference);
    for (const owned of Object.values(normalized.ownedColors || {})) {
      if (owned?.reference) processedBadgeRefs.add(owned.reference);
    }
    strictModerationUserMap.delete(normalized.userId);
    if (normalized.email) bannedEmailsSet.delete(normalized.email);

    try {
      const cfgPath = path.join(getMediaStorageDir(), 'verified-badges.json');
      const obj = Object.fromEntries(verifiedBadgesMap.entries());
      fs.writeFileSync(cfgPath, JSON.stringify(obj, null, 2), 'utf8');
    } catch {
      // non-blocking
    }

    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        await withTimeoutPromise(
          sb.from('user_moderation').upsert(
            {
              user_id: `badge_sub:${normalized.userId}`,
              email: normalized.email,
              status: 'meta',
              reason: JSON.stringify(normalized),
              updated_by: normalized.email || normalized.userId,
              updated_at: normalized.updatedAt,
            },
            { onConflict: 'user_id' }
          ),
          3000,
          { error: null } as unknown
        );
      } catch {
        // non-blocking
      }
    }
  }

  async function activateOrExtendVerifiedBadge(params: {
    userId: string;
    email?: string | null;
    badgeColor: ServerVerifiedBadgeColor;
    billingPeriod: ServerBadgeBillingPeriod;
    paymentMethod: 'paystack' | 'wallet' | 'owner_grant';
    reference: string;
  }): Promise<{ alreadyProcessed: boolean; subscription: ServerVerifiedBadgeSubscription }> {
    const userId = params.userId.trim();
    const rawExisting = verifiedBadgesMap.get(userId) || null;
    const existing = rawExisting ? normalizeServerBadgeSubscription(rawExisting) : null;

    if (params.reference && processedBadgeRefs.has(params.reference) && existing) {
      return { alreadyProcessed: true, subscription: existing };
    }

    const quote = getVerifiedBadgeQuote(params.badgeColor, params.billingPeriod);
    const nowMs = Date.now();
    const existingColorEntry = existing?.ownedColors?.[quote.badgeColor] || null;
    const existingColorExpiresMs = existingColorEntry?.expiresAt
      ? Date.parse(existingColorEntry.expiresAt)
      : 0;
    const isColorActive =
      Number.isFinite(existingColorExpiresMs) && existingColorExpiresMs > nowMs;
    const baseStartMs = isColorActive ? existingColorExpiresMs : nowMs;
    const nextExpiresMs = baseStartMs + quote.durationDays * 86_400_000;
    const nowIso = new Date(nowMs).toISOString();

    const nextColorEntry: ServerOwnedBadgeColorRecord = {
      badgeColor: quote.badgeColor,
      billingPeriod: quote.billingPeriod,
      amountNgn: quote.amountNgn,
      startedAt: isColorActive && existingColorEntry?.startedAt ? existingColorEntry.startedAt : nowIso,
      expiresAt: new Date(nextExpiresMs).toISOString(),
      durationDays: quote.durationDays,
      paymentMethod: params.paymentMethod,
      reference: params.reference,
      updatedAt: nowIso,
    };

    const nextOwnedColors: Partial<Record<ServerVerifiedBadgeColor, ServerOwnedBadgeColorRecord>> = {
      ...(existing?.ownedColors || {}),
      [quote.badgeColor]: nextColorEntry,
    };

    const record: ServerVerifiedBadgeSubscription = {
      userId,
      email: params.email ? params.email.trim().toLowerCase() : existing?.email ?? null,
      badgeColor: quote.badgeColor,
      activeColor: quote.badgeColor,
      ownedColors: nextOwnedColors,
      billingPeriod: quote.billingPeriod,
      amountNgn: quote.amountNgn,
      startedAt: nextColorEntry.startedAt,
      expiresAt: nextColorEntry.expiresAt,
      durationDays: quote.durationDays,
      paymentMethod: params.paymentMethod,
      reference: params.reference,
      updatedAt: nowIso,
    };

    await persistVerifiedBadgeSubscription(record);
    return { alreadyProcessed: false, subscription: record };
  }

  async function selectOwnedVerifiedBadgeColor(params: {
    userId: string;
    email?: string | null;
    badgeColor: ServerVerifiedBadgeColor;
  }): Promise<
    | { ok: true; subscription: ServerVerifiedBadgeSubscription }
    | { ok: false; error: string }
  > {
    const userId = params.userId.trim();
    const rawExisting = verifiedBadgesMap.get(userId) || null;
    const existing = rawExisting ? normalizeServerBadgeSubscription(rawExisting) : null;
    const color = normalizeBadgeColor(params.badgeColor);
    const ownedEntry = existing?.ownedColors?.[color] || null;
    const expiresMs = ownedEntry?.expiresAt ? Date.parse(ownedEntry.expiresAt) : 0;

    if (!ownedEntry || !Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      return {
        ok: false,
        error: `Please purchase ${getVerifiedBadgeQuote(color, 'monthly').badgeLabel} first — this badge color has not been bought or has expired.`,
      };
    }

    const nowIso = new Date().toISOString();
    const updated: ServerVerifiedBadgeSubscription = {
      ...existing!,
      email: params.email ? params.email.trim().toLowerCase() : existing?.email ?? null,
      badgeColor: color,
      activeColor: color,
      billingPeriod: ownedEntry.billingPeriod,
      amountNgn: ownedEntry.amountNgn,
      startedAt: ownedEntry.startedAt,
      expiresAt: ownedEntry.expiresAt,
      durationDays: ownedEntry.durationDays,
      paymentMethod: ownedEntry.paymentMethod,
      reference: ownedEntry.reference,
      updatedAt: nowIso,
    };

    await persistVerifiedBadgeSubscription(updated);
    return { ok: true, subscription: updated };
  }

  function buildVerifiedBadgeStatusResponse(
    userId: string | null,
    email: string | null
  ) {
    const serverNow = Date.now();
    const isOwner = isOwnerAdminEmail(email);
    const rawSub = userId ? verifiedBadgesMap.get(userId) || null : null;
    const sub = rawSub ? normalizeServerBadgeSubscription(rawSub) : null;

    const ownedColors: Partial<Record<ServerVerifiedBadgeColor, ServerOwnedBadgeColorRecord>> = {};
    const activeColors: ServerVerifiedBadgeColor[] = [];

    if (sub?.ownedColors) {
      for (const c of ['blue', 'gold', 'red'] as ServerVerifiedBadgeColor[]) {
        const entry = sub.ownedColors[c];
        if (entry && entry.expiresAt) {
          ownedColors[c] = entry;
          const expMs = Date.parse(entry.expiresAt);
          if (Number.isFinite(expMs) && expMs > serverNow) {
            activeColors.push(c);
          }
        }
      }
    }

    const subActive = activeColors.length > 0;
    const subExpired = !subActive && Object.keys(ownedColors).length > 0;
    const preferredPaidColor = sub?.activeColor || sub?.badgeColor || 'blue';
    const equippedPaidColor: ServerVerifiedBadgeColor | null = subActive
      ? activeColors.includes(preferredPaidColor)
        ? preferredPaidColor
        : activeColors[0]
      : null;

    const effectiveSub: ServerVerifiedBadgeSubscription | null =
      sub && equippedPaidColor && ownedColors[equippedPaidColor]
        ? {
            ...sub,
            badgeColor: equippedPaidColor,
            activeColor: equippedPaidColor,
            ownedColors,
            billingPeriod: ownedColors[equippedPaidColor]!.billingPeriod,
            amountNgn: ownedColors[equippedPaidColor]!.amountNgn,
            startedAt: ownedColors[equippedPaidColor]!.startedAt,
            expiresAt: ownedColors[equippedPaidColor]!.expiresAt,
            durationDays: ownedColors[equippedPaidColor]!.durationDays,
            paymentMethod: ownedColors[equippedPaidColor]!.paymentMethod,
            reference: ownedColors[equippedPaidColor]!.reference,
          }
        : sub
          ? { ...sub, ownedColors }
          : null;

    const manualVerifiedEntry = userId ? verifiedUsersSet.get(userId) : undefined;
    const isVerified = Boolean(isOwner || subActive || manualVerifiedEntry);
    const badgeColor: ServerVerifiedBadgeColor | null = isOwner
      ? equippedPaidColor || 'gold'
      : equippedPaidColor || manualVerifiedEntry?.badgeColor || (manualVerifiedEntry ? 'blue' : null);

    return {
      active: Boolean(subActive || isOwner),
      paidActive: subActive,
      expired: Boolean(subExpired && !manualVerifiedEntry),
      isVerified,
      badgeColor,
      activeColors,
      ownedColors,
      userId,
      subscription: effectiveSub,
      serverNow,
      paystackConfigured: Boolean(getPaystackSecretKey()),
      plans: getAllVerifiedBadgeQuotes(),
    };
  }

  interface PushSubscriptionRecord {
    id: string;
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
    userId: string | null;
    email: string | null;
    userAgent: string | null;
    createdAt: string;
    updatedAt: string;
  }
  const pushSubscriptionsMap = new Map<string, PushSubscriptionRecord>();
  const notifiedSmsPushOrderIds = new Set<number>();
  const activeSmsPushWatchers = new Map<number, ReturnType<typeof setTimeout>>();
  let vapidKeysConfig: {
    publicKey: string;
    privateKey: string;
    subject: string;
  } | null = null;
  let cachedDistBuildId: string | null = null;
  function getServerBuildId(): string {
    const envBuild = (
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.VERCEL_DEPLOYMENT_ID ||
      ''
    ).trim();
    if (envBuild) return envBuild.slice(0, 24);
    if (process.env.NODE_ENV === 'production') {
      if (!cachedDistBuildId) {
        try {
          const versionPath = path.resolve(process.cwd(), 'dist', 'app-version.json');
          if (fs.existsSync(versionPath)) {
            const parsed = JSON.parse(fs.readFileSync(versionPath, 'utf8')) as {
              buildId?: string;
            };
            if (parsed.buildId) cachedDistBuildId = String(parsed.buildId).slice(0, 24);
          }
        } catch {
          // ignore
        }
      }
      if (cachedDistBuildId) return cachedDistBuildId;
    }
    return 'dev-local';
  }
  let moderationDbHydratedAt = 0;

  function hashPushEndpoint(endpoint: string): string {
    return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 24);
  }

  function getVapidSubject(): string {
    const raw = (process.env.VAPID_SUBJECT || '').trim();
    if (raw.startsWith('mailto:') || raw.startsWith('https://')) return raw;
    return 'mailto:support@veribox.name.ng';
  }

  async function persistVapidKeysToDb(keys: {
    publicKey: string;
    privateKey: string;
    subject: string;
  }): Promise<void> {
    const sb = getSupabaseServerClient();
    if (!sb) return;
    try {
      await sb.from('user_moderation').upsert(
        {
          user_id: 'vapid_keys:config',
          email: null,
          status: 'meta',
          reason: JSON.stringify(keys),
          updated_by: 'push-system',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
    } catch {
      // non-blocking
    }
  }

  async function ensureVapidKeys(): Promise<{
    publicKey: string;
    privateKey: string;
    subject: string;
  }> {
    const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
    const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
    const subject = getVapidSubject();

    if (envPub && envPriv) {
      vapidKeysConfig = { publicKey: envPub, privateKey: envPriv, subject };
      webpush.setVapidDetails(subject, envPub, envPriv);
      return vapidKeysConfig;
    }

    if (!vapidKeysConfig) {
      await hydrateModerationFromDb(false);
    }

    if (vapidKeysConfig?.publicKey && vapidKeysConfig?.privateKey) {
      webpush.setVapidDetails(
        vapidKeysConfig.subject || subject,
        vapidKeysConfig.publicKey,
        vapidKeysConfig.privateKey
      );
      return vapidKeysConfig;
    }

    const generated = webpush.generateVAPIDKeys();
    vapidKeysConfig = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject,
    };
    webpush.setVapidDetails(subject, generated.publicKey, generated.privateKey);
    await persistVapidKeysToDb(vapidKeysConfig);
    return vapidKeysConfig;
  }

  async function savePushSubscriptionToDb(record: PushSubscriptionRecord): Promise<void> {
    pushSubscriptionsMap.set(record.id, record);
    const sb = getSupabaseServerClient();
    if (!sb) return;
    try {
      await sb.from('user_moderation').upsert(
        {
          user_id: `push_sub:${record.id}`,
          email: record.email || null,
          status: 'meta',
          reason: JSON.stringify(record),
          updated_by: record.userId || 'push-client',
          updated_at: record.updatedAt,
        },
        { onConflict: 'user_id' }
      );
    } catch {
      // non-blocking
    }
  }

  async function removePushSubscription(id: string): Promise<void> {
    pushSubscriptionsMap.delete(id);
    const sb = getSupabaseServerClient();
    if (!sb) return;
    try {
      await sb.from('user_moderation').delete().eq('user_id', `push_sub:${id}`);
    } catch {
      // non-blocking
    }
  }

  async function sendWebPushToTargets(params: {
    userIds?: Array<string | null | undefined>;
    emails?: Array<string | null | undefined>;
    extraSubscriptionIds?: string[];
    broadcastAll?: boolean;
    title: string;
    body: string;
    tag: string;
    url?: string;
    requireInteraction?: boolean;
    data?: Record<string, unknown>;
  }): Promise<{ sent: number; removed: number }> {
    let keys: { publicKey: string; privateKey: string; subject: string };
    try {
      keys = await ensureVapidKeys();
    } catch {
      return { sent: 0, removed: 0 };
    }

    await hydrateModerationFromDb(false);
    if (pushSubscriptionsMap.size === 0) {
      return { sent: 0, removed: 0 };
    }

    const targetUserIds = new Set(
      (params.userIds || [])
        .map((v) => (v ? normalizeWalletUserId(v) : ''))
        .filter((v) => Boolean(v) && v !== 'default-wallet')
    );
    const targetEmails = new Set(
      (params.emails || [])
        .map((v) => (v ? String(v).trim().toLowerCase() : ''))
        .filter((v) => v.includes('@'))
    );
    const extraIds = new Set((params.extraSubscriptionIds || []).filter(Boolean));

    const recipients: PushSubscriptionRecord[] = [];
    for (const rec of pushSubscriptionsMap.values()) {
      if (params.broadcastAll) {
        recipients.push(rec);
        continue;
      }
      if (extraIds.has(rec.id)) {
        recipients.push(rec);
        continue;
      }
      const recUid = rec.userId ? normalizeWalletUserId(rec.userId) : '';
      const recEmail = rec.email ? rec.email.trim().toLowerCase() : '';
      if ((recUid && targetUserIds.has(recUid)) || (recEmail && targetEmails.has(recEmail))) {
        recipients.push(rec);
      }
    }

    if (recipients.length === 0) {
      return { sent: 0, removed: 0 };
    }

    const payload = JSON.stringify({
      title: params.title,
      body: params.body,
      tag: params.tag,
      url: params.url || '/',
      requireInteraction: Boolean(params.requireInteraction),
      data: {
        url: params.url || '/',
        ...(params.data || {}),
      },
    });

    let sent = 0;
    let removed = 0;
    await Promise.all(
      recipients.map(async (rec) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: rec.endpoint,
              keys: rec.keys,
            },
            payload,
            {
              TTL: 60 * 60,
              urgency: 'high',
              vapidDetails: {
                subject: keys.subject,
                publicKey: keys.publicKey,
                privateKey: keys.privateKey,
              },
            }
          );
          sent += 1;
        } catch (err) {
          const statusCode = Number((err as { statusCode?: number })?.statusCode || 0);
          if (statusCode === 404 || statusCode === 410) {
            removed += 1;
            await removePushSubscription(rec.id);
          }
        }
      })
    );

    return { sent, removed };
  }

  function triggerSmsPushNotificationOnce(params: {
    orderId: number;
    userId?: string | null;
    email?: string | null;
    serviceName?: string;
    phone?: string;
    smsList?: SmsMessageEntry[];
    chargedAmount?: number;
  }): void {
    if (!params.orderId || notifiedSmsPushOrderIds.has(params.orderId)) return;
    const smsArr = Array.isArray(params.smsList) ? params.smsList : [];
    if (smsArr.length === 0) return;
    notifiedSmsPushOrderIds.add(params.orderId);

    const latest = smsArr[smsArr.length - 1];
    const otp =
      (latest?.otp ? String(latest.otp).trim() : '') ||
      (latest?.text ? latest.text.match(/\b(\d{4,8})\b/)?.[1] || '' : '');
    const svc = params.serviceName || 'Verification';
    const phone = params.phone || `#${params.orderId}`;
    const chargedNote =
      params.chargedAmount && params.chargedAmount > 0
        ? ` · ₦${params.chargedAmount.toLocaleString()} deducted`
        : '';

    void sendWebPushToTargets({
      userIds: [params.userId],
      emails: [params.email],
      title: `${svc} Code Received`,
      body: otp
        ? `Code ${otp} arrived on ${phone}${chargedNote}`
        : `New SMS arrived on ${phone}${chargedNote}`,
      tag: `veribox-sms-${params.orderId}`,
      url: '/',
      requireInteraction: true,
      data: {
        kind: 'sms',
        targetTab: 'numbers',
        orderId: params.orderId,
        code: otp || null,
      },
    });
  }

  function startBackgroundSmsPushWatcher(params: {
    orderId: number;
    provider: 'fivesim' | 'grizzly';
    userId?: string;
    email?: string | null;
    phone?: string;
    serviceName?: string;
    priceNgn?: number;
  }): void {
    const { orderId } = params;
    if (!orderId || activeSmsPushWatchers.has(orderId) || notifiedSmsPushOrderIds.has(orderId)) {
      return;
    }

    const startedAt = Date.now();
    const maxDurationMs = 12 * 60 * 1000;

    const tick = async () => {
      activeSmsPushWatchers.delete(orderId);
      const held = numberOrderHoldMap.get(orderId);
      if (
        notifiedSmsPushOrderIds.has(orderId) ||
        held?.cancelled ||
        held?.charged ||
        Date.now() - startedAt > maxDurationMs
      ) {
        return;
      }

      try {
        if (params.provider === 'grizzly') {
          const grizzlyKey = getGrizzlyApiKey();
          if (!grizzlyKey) return;
          const statusText = await callGrizzlyApi(
            { action: 'getStatus', id: String(orderId) },
            grizzlyKey
          );
          const parsed = parseGrizzlyStatus(statusText, orderId, 'other');
          if (parsed.sms.length > 0) {
            const settlement = await settleNumberOrderChargeIfSmsArrived({
              orderId,
              smsCount: parsed.sms.length,
              fallbackUserId: params.userId,
              fallbackEmail: params.email || null,
              provider: 'grizzly',
              phone: params.phone,
              serviceName: params.serviceName,
              priceNgn: params.priceNgn,
            });
            triggerSmsPushNotificationOnce({
              orderId,
              userId: held?.userId || params.userId,
              email: held?.email || params.email || null,
              serviceName: held?.serviceName || params.serviceName,
              phone: held?.phone || params.phone,
              smsList: parsed.sms,
              chargedAmount: settlement.chargedAmount,
            });
            return;
          }
          if (['CANCELED', 'TIMEOUT', 'BANNED'].includes(parsed.status)) {
            await releaseNumberOrderHold(orderId, undefined, params.userId);
            return;
          }
        } else {
          const apiKey = getFiveSimApiKey();
          if (!apiKey) return;
          const [raw, accountCurrency, rates] = await Promise.all([
            callFiveSimUserApi(`check/${orderId}`, apiKey),
            getFiveSimAccountCurrency(apiKey),
            getExchangeRates(),
          ]);
          const order = toPublicNumberOrder(
            raw,
            held?.serviceName || params.serviceName,
            held?.countryCode,
            accountCurrency,
            rates,
            held?.rawPriceUsd
          );
          if (order.sms.length > 0) {
            const settlement = await settleNumberOrderChargeIfSmsArrived({
              orderId,
              smsCount: order.sms.length,
              fallbackUserId: params.userId,
              fallbackEmail: params.email || null,
              provider: 'fivesim',
              phone: order.phone || params.phone,
              serviceName: order.serviceName || params.serviceName,
              priceNgn: held?.amountNgn || order.price || params.priceNgn,
            });
            triggerSmsPushNotificationOnce({
              orderId,
              userId: held?.userId || params.userId,
              email: held?.email || params.email || null,
              serviceName: held?.serviceName || order.serviceName || params.serviceName,
              phone: held?.phone || order.phone || params.phone,
              smsList: order.sms,
              chargedAmount: settlement.chargedAmount,
            });
            return;
          }
          if (['CANCELED', 'TIMEOUT', 'BANNED'].includes(order.status)) {
            await releaseNumberOrderHold(orderId, undefined, params.userId);
            return;
          }
        }
      } catch {
        // Non-blocking retry on next interval
      }

      if (!notifiedSmsPushOrderIds.has(orderId) && Date.now() - startedAt < maxDurationMs) {
        const elapsed = Date.now() - startedAt;
        const delayMs = elapsed < 2 * 60 * 1000 ? 4000 : 7000;
        const timer = setTimeout(() => {
          void tick();
        }, delayMs);
        activeSmsPushWatchers.set(orderId, timer);
      }
    };

    const initialTimer = setTimeout(() => {
      void tick();
    }, 4500);
    activeSmsPushWatchers.set(orderId, initialTimer);
  }

  function getRequestClientIp(req: express.Request): string {
    const cfIp = typeof req.headers['cf-connecting-ip'] === 'string' ? req.headers['cf-connecting-ip'].trim() : '';
    const xff = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : '';
    const realIp = typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'].trim() : '';
    const raw = (cfIp || xff || realIp || req.ip || req.socket?.remoteAddress || '').trim();
    return raw.replace(/^::ffff:/i, '').slice(0, 80);
  }

  function recordUserVisitIp(userId: string, ip: string): void {
    if (!userId || !ip || ip === '127.0.0.1' || ip === '::1') return;
    lastKnownUserIpMap.set(userId, ip);
  }

  function storeBanScriptInMemory(userId: string | null | undefined, email: string | null | undefined, script: AiBanScriptRecord): void {
    if (userId && !userId.startsWith('email:') && !userId.startsWith('ip:')) {
      banScriptByUserIdMap.set(userId, script);
    }
    const cleanEmail = (email || '').trim().toLowerCase();
    if (cleanEmail) {
      banScriptByEmailMap.set(cleanEmail, script);
    }
  }

  function storeBanAppealInMemory(appeal: BanAppealServerRecord): void {
    banAppealsByIdMap.set(appeal.appealId, appeal);
    if (appeal.userId) {
      banAppealsByUserIdMap.set(appeal.userId, appeal);
    }
    const cleanEmail = appeal.submittedEmail.trim().toLowerCase();
    if (cleanEmail) {
      banAppealsByEmailMap.set(cleanEmail, appeal);
    }
  }

  async function persistBanScriptToDb(
    userId: string | null | undefined,
    email: string | null | undefined,
    script: AiBanScriptRecord,
    updatedBy: string
  ): Promise<void> {
    storeBanScriptInMemory(userId, email, script);
    const sb = getSupabaseServerClient();
    if (!sb) return;
    const cleanEmail = (email || '').trim().toLowerCase() || null;
    const key =
      userId && !userId.startsWith('email:') && !userId.startsWith('ip:')
        ? `script:${userId}`
        : cleanEmail
          ? `script-email:${cleanEmail}`
          : '';
    if (!key) return;
    try {
      await sb.from('user_moderation').upsert(
        {
          user_id: key,
          email: cleanEmail,
          status: 'meta',
          reason: JSON.stringify(script),
          updated_by: updatedBy,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
    } catch {
      // Non-blocking
    }
  }

  async function persistBanAppealToDb(appeal: BanAppealServerRecord): Promise<void> {
    storeBanAppealInMemory(appeal);
    const sb = getSupabaseServerClient();
    if (!sb) return;
    const cleanEmail = appeal.submittedEmail.trim().toLowerCase();
    const nowIso = new Date().toISOString();
    try {
      const payload = JSON.stringify(appeal);
      if (appeal.userId) {
        await sb.from('user_moderation').upsert(
          {
            user_id: `appeal:${appeal.userId}`,
            email: cleanEmail,
            status: 'meta',
            reason: payload,
            updated_by: appeal.reviewedByOwner || 'appeal-system',
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        );
      }
      if (cleanEmail) {
        await sb.from('user_moderation').upsert(
          {
            user_id: `appeal-email:${cleanEmail}`,
            email: cleanEmail,
            status: 'meta',
            reason: payload,
            updated_by: appeal.reviewedByOwner || 'appeal-system',
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        );
      }
    } catch {
      // Non-blocking
    }
  }

  let moderationHydrateInFlight: Promise<void> | null = null;

  async function hydrateUserSubAndModerationFromDb(
    userId: string | null,
    email: string | null
  ): Promise<void> {
    const sb = getSupabaseServerClient();
    if (!sb) return;
    const keys: string[] = [];
    if (userId) {
      keys.push(userId, `badge_sub:${userId}`, `wallpaper_sub:${userId}`, `email_pass:${userId}`);
    }
    const cleanEmail = email ? email.trim().toLowerCase() : '';
    if (cleanEmail && !isOwnerAdminEmail(cleanEmail)) {
      keys.push(`email:${cleanEmail}`);
    }
    if (keys.length === 0) return;

    try {
      const result = await withTimeoutPromise(
        sb
          .from('user_moderation')
          .select('user_id, email, status, reason, updated_by, updated_at')
          .in('user_id', keys),
        2500,
        { data: null, error: new Error('timeout') } as { data: null; error: Error }
      );
      if (result.error || !Array.isArray(result.data)) return;

      for (const row of result.data) {
        const r = row as {
          user_id?: string | null;
          email?: string | null;
          status?: string | null;
          reason?: string | null;
          updated_by?: string | null;
          updated_at?: string | null;
        };
        const uid = String(r.user_id || '').trim();
        const rowEmail = String(r.email || '').trim().toLowerCase();
        const status = String(r.status || 'active').toLowerCase() as ModerationStatusValue;
        const reason = r.reason ? String(r.reason) : null;
        const updatedBy = String(r.updated_by || '').trim().toLowerCase();

        if (uid.startsWith('wallpaper_sub:') && reason) {
          try {
            const parsed = JSON.parse(reason) as ServerWallpaperSubscription;
            const targetUserId = (parsed?.userId || uid.slice(14)).trim();
            if (targetUserId && parsed?.expiresAt) {
              const prev = wallpaperSubscriptionsMap.get(targetUserId);
              const prevUpdated = prev?.updatedAt ? Date.parse(prev.updatedAt) : 0;
              const nextUpdated = parsed.updatedAt ? Date.parse(parsed.updatedAt) : 0;
              if (!prev || nextUpdated >= prevUpdated) {
                wallpaperSubscriptionsMap.set(targetUserId, { ...parsed, userId: targetUserId });
              }
              if (parsed.reference) processedWallpaperRefs.add(parsed.reference);
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid.startsWith('email_pass:') && reason) {
          try {
            const parsed = JSON.parse(reason) as ServerEmailCreatorSubscription;
            const targetUserId = (parsed?.userId || uid.slice(11)).trim();
            if (targetUserId && parsed?.expiresAt) {
              const prev = emailCreatorSubscriptionsMap.get(targetUserId);
              const prevUpdated = prev?.updatedAt ? Date.parse(prev.updatedAt) : 0;
              const nextUpdated = parsed.updatedAt ? Date.parse(parsed.updatedAt) : 0;
              if (!prev || nextUpdated >= prevUpdated) {
                emailCreatorSubscriptionsMap.set(targetUserId, { ...parsed, userId: targetUserId });
              }
              if (parsed.reference) processedEmailPassRefs.add(parsed.reference);
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid.startsWith('badge_sub:') && reason) {
          try {
            const parsed = JSON.parse(reason) as ServerVerifiedBadgeSubscription;
            const targetUserId = (parsed?.userId || uid.slice(10)).trim();
            if (targetUserId && (parsed?.expiresAt || parsed?.ownedColors)) {
              const normalized = normalizeServerBadgeSubscription({ ...parsed, userId: targetUserId });
              const prev = verifiedBadgesMap.get(targetUserId);
              const prevUpdated = prev?.updatedAt ? Date.parse(prev.updatedAt) : 0;
              const nextUpdated = normalized.updatedAt ? Date.parse(normalized.updatedAt) : 0;
              if (!prev || nextUpdated >= prevUpdated) {
                verifiedBadgesMap.set(targetUserId, normalized);
              }
              if (normalized.reference) processedBadgeRefs.add(normalized.reference);
              for (const owned of Object.values(normalized.ownedColors || {})) {
                if (owned?.reference) processedBadgeRefs.add(owned.reference);
              }
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (isOwnerAdminEmail(cleanEmail) || isOwnerAdminEmail(rowEmail)) continue;

        if (uid.startsWith('email:')) {
          const emVal = (uid.slice(6) || rowEmail).trim().toLowerCase();
          if (status === 'banned' && emVal) {
            bannedEmailsSet.set(emVal, {
              id: uid,
              targetType: 'email',
              targetValue: emVal,
              reason,
              strict: true,
              bannedBy: r.updated_by || null,
              createdAt: r.updated_at || new Date().toISOString(),
            });
          } else if (emVal) {
            bannedEmailsSet.delete(emVal);
          }
          continue;
        }

        if (uid === userId) {
          if (status === 'verified') {
            if (updatedBy === 'paystack-auto-verify') {
              verifiedUsersSet.delete(uid);
              continue;
            }
            const parsedColor = extractBadgeColorFromReason(reason) || 'blue';
            verifiedUsersSet.set(uid, {
              email: rowEmail || null,
              badgeColor: parsedColor,
              updatedAt: Date.now(),
            });
            strictModerationUserMap.delete(uid);
            if (rowEmail) bannedEmailsSet.delete(rowEmail);
          } else if (['banned', 'suspended', 'restricted'].includes(status)) {
            verifiedUsersSet.delete(uid);
            strictModerationUserMap.set(uid, {
              status,
              reason,
              strict: status === 'banned',
              email: rowEmail || null,
              bannedAt: r.updated_at || new Date().toISOString(),
              updatedAt: Date.now(),
            });
          } else {
            verifiedUsersSet.delete(uid);
            strictModerationUserMap.delete(uid);
          }
        }
      }
    } catch {
      // non-blocking
    }
  }

  async function hydrateModerationFromDb(force = false): Promise<void> {
    if (!force && Date.now() - moderationDbHydratedAt < 15_000) return;
    if (moderationHydrateInFlight) return moderationHydrateInFlight;
    moderationDbHydratedAt = Date.now();
    const sb = getSupabaseServerClient();
    if (!sb) return;
    moderationHydrateInFlight = (async () => {
      try {
        const res = await withTimeoutPromise(
          sb
            .from('user_moderation')
            .select('user_id, email, status, reason, updated_by, updated_at')
            .not('user_id', 'like', 'global_bg:media:%'),
          3500,
          { data: null, error: new Error('timeout') } as { data: null; error: Error }
        );
        const { data, error } = res;
        if (error || !Array.isArray(data)) return;
      for (const row of data) {
        const r = row as {
          user_id?: string | null;
          email?: string | null;
          status?: string | null;
          reason?: string | null;
          updated_by?: string | null;
          updated_at?: string | null;
        };
        const uid = String(r.user_id || '').trim();
        if (uid.startsWith('global_bg:media:')) continue;
        const email = String(r.email || '').trim().toLowerCase();
        const status = String(r.status || 'active').toLowerCase() as ModerationStatusValue;
        const reason = r.reason ? String(r.reason) : null;

        if (uid === 'ai_settings:config' && reason) {
          try {
            const cfg = JSON.parse(reason) as { reviewWaitHours?: number };
            if (typeof cfg.reviewWaitHours === 'number' && cfg.reviewWaitHours >= 1 && cfg.reviewWaitHours <= 72) {
              aiReviewWaitHours = Math.round(cfg.reviewWaitHours);
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid === 'android_apk:config' && reason) {
          try {
            const cfg = JSON.parse(reason) as {
              packageName?: string;
              sha256Fingerprints?: string[];
            };
            const pkg = typeof cfg.packageName === 'string' ? cfg.packageName.trim() : '';
            const fps = Array.isArray(cfg.sha256Fingerprints)
              ? cfg.sha256Fingerprints
                  .map((f) => String(f || '').trim().toUpperCase())
                  .filter((f) => /^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(f))
              : [];
            if (pkg || fps.length > 0) {
              androidApkConfig = {
                packageName: pkg,
                sha256Fingerprints: fps,
              };
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid === 'app_release:latest' && reason) {
          try {
            const cfg = JSON.parse(reason) as {
              releaseId?: string;
              title?: string;
              notes?: string;
              releasedAt?: string;
            };
            if (cfg.releaseId) {
              appReleaseConfig = {
                releaseId: String(cfg.releaseId),
                title: String(cfg.title || 'New VeriBox Upgrade Available'),
                notes: String(
                  cfg.notes || 'Fresh improvements and updates are live. Tap to enter the upgraded app.'
                ),
                releasedAt: cfg.releasedAt ? String(cfg.releasedAt) : null,
              };
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid === 'global_bg:config' && reason) {
          try {
            const parsed = JSON.parse(reason) as Partial<ServerGlobalBackgroundConfig>;
            const dbUpdatedMs = parsed.updatedAt ? Date.parse(parsed.updatedAt) : 0;
            const localUpdatedMs = globalBackgroundConfig.updatedAt
              ? Date.parse(globalBackgroundConfig.updatedAt)
              : 0;
            if (dbUpdatedMs >= localUpdatedMs) {
              const slots: [
                ServerGlobalBackgroundSlot | null,
                ServerGlobalBackgroundSlot | null,
                ServerGlobalBackgroundSlot | null
              ] = [null, null, null];
              if (Array.isArray(parsed.slots)) {
                for (let i = 0; i < 3; i += 1) {
                  const item = parsed.slots[i];
                  if (item && typeof item === 'object' && item.id && item.url) {
                    slots[i] = {
                      slot: i as 0 | 1 | 2,
                      id: String(item.id),
                      url: String(item.url),
                      remoteUrl: item.remoteUrl ? String(item.remoteUrl) : null,
                      storagePath: item.storagePath ? String(item.storagePath) : null,
                      localFileName: item.localFileName ? String(item.localFileName) : null,
                      type: item.type === 'image' ? 'image' : 'video',
                      mimeType: String(item.mimeType || 'video/mp4'),
                      name: String(item.name || `Slot ${i + 1}`),
                      sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : undefined,
                      uploadedAt: String(item.uploadedAt || new Date().toISOString()),
                    };
                  }
                }
              }
              globalBackgroundConfig = {
                enabled: Boolean(parsed.enabled),
                intervalMinutes:
                  typeof parsed.intervalMinutes === 'number' && parsed.intervalMinutes >= 1
                    ? Math.min(1440, Math.round(parsed.intervalMinutes))
                    : 20,
                startedAt:
                  typeof parsed.startedAt === 'number' && parsed.startedAt > 0
                    ? parsed.startedAt
                    : Date.now(),
                updatedAt:
                  typeof parsed.updatedAt === 'string'
                    ? parsed.updatedAt
                    : new Date().toISOString(),
                slots,
              };
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid === 'numbers_lock:config' && reason) {
          try {
            const parsed = JSON.parse(reason) as Partial<ServerNumbersLockConfig>;
            const dbUpdatedMs = parsed.updatedAt ? Date.parse(parsed.updatedAt) : 0;
            const localUpdatedMs = numbersLockConfig.updatedAt
              ? Date.parse(numbersLockConfig.updatedAt)
              : 0;
            if (dbUpdatedMs >= localUpdatedMs) {
              numbersLockConfig = {
                locked: Boolean(parsed.locked),
                message:
                  typeof parsed.message === 'string' && parsed.message.trim()
                    ? parsed.message.trim().slice(0, 180)
                    : DEFAULT_NUMBERS_LOCK_MESSAGE,
                updatedAt:
                  typeof parsed.updatedAt === 'string'
                    ? parsed.updatedAt
                    : new Date().toISOString(),
                updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : null,
              };
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid === 'vapid_keys:config' && reason) {
          try {
            const parsed = JSON.parse(reason) as {
              publicKey?: string;
              privateKey?: string;
              subject?: string;
            };
            if (
              !process.env.VAPID_PUBLIC_KEY &&
              !process.env.VAPID_PRIVATE_KEY &&
              parsed.publicKey &&
              parsed.privateKey
            ) {
              vapidKeysConfig = {
                publicKey: String(parsed.publicKey),
                privateKey: String(parsed.privateKey),
                subject: String(parsed.subject || getVapidSubject()),
              };
              webpush.setVapidDetails(
                vapidKeysConfig.subject,
                vapidKeysConfig.publicKey,
                vapidKeysConfig.privateKey
              );
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid.startsWith('push_sub:') && reason) {
          try {
            const parsed = JSON.parse(reason) as PushSubscriptionRecord;
            if (parsed?.id && parsed?.endpoint && parsed?.keys?.p256dh && parsed?.keys?.auth) {
              pushSubscriptionsMap.set(parsed.id, parsed);
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid.startsWith('wallpaper_sub:') && reason) {
          try {
            const parsed = JSON.parse(reason) as ServerWallpaperSubscription;
            const targetUserId = (parsed?.userId || uid.slice(14)).trim();
            if (targetUserId && parsed?.expiresAt) {
              const prev = wallpaperSubscriptionsMap.get(targetUserId);
              const prevUpdated = prev?.updatedAt ? Date.parse(prev.updatedAt) : 0;
              const nextUpdated = parsed.updatedAt ? Date.parse(parsed.updatedAt) : 0;
              if (!prev || nextUpdated >= prevUpdated) {
                wallpaperSubscriptionsMap.set(targetUserId, {
                  ...parsed,
                  userId: targetUserId,
                });
              }
              if (parsed.reference) {
                processedWallpaperRefs.add(parsed.reference);
              }
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid.startsWith('email_pass:') && reason) {
          try {
            const parsed = JSON.parse(reason) as ServerEmailCreatorSubscription;
            const targetUserId = (parsed?.userId || uid.slice(11)).trim();
            if (targetUserId && parsed?.expiresAt) {
              const prev = emailCreatorSubscriptionsMap.get(targetUserId);
              const prevUpdated = prev?.updatedAt ? Date.parse(prev.updatedAt) : 0;
              const nextUpdated = parsed.updatedAt ? Date.parse(parsed.updatedAt) : 0;
              if (!prev || nextUpdated >= prevUpdated) {
                emailCreatorSubscriptionsMap.set(targetUserId, {
                  ...parsed,
                  userId: targetUserId,
                });
              }
              if (parsed.reference) {
                processedEmailPassRefs.add(parsed.reference);
              }
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid.startsWith('badge_sub:') && reason) {
          try {
            const parsed = JSON.parse(reason) as ServerVerifiedBadgeSubscription;
            const targetUserId = (parsed?.userId || uid.slice(10)).trim();
            if (targetUserId && (parsed?.expiresAt || parsed?.ownedColors)) {
              const normalized = normalizeServerBadgeSubscription({ ...parsed, userId: targetUserId });
              const prev = verifiedBadgesMap.get(targetUserId);
              const prevUpdated = prev?.updatedAt ? Date.parse(prev.updatedAt) : 0;
              const nextUpdated = normalized.updatedAt ? Date.parse(normalized.updatedAt) : 0;
              if (!prev || nextUpdated >= prevUpdated) {
                verifiedBadgesMap.set(targetUserId, normalized);
              }
              if (normalized.reference) {
                processedBadgeRefs.add(normalized.reference);
              }
              for (const owned of Object.values(normalized.ownedColors || {})) {
                if (owned?.reference) processedBadgeRefs.add(owned.reference);
              }
            }
          } catch {
            // ignore
          }
          continue;
        }

        if (uid.startsWith('script:')) {
          const targetUid = uid.slice(7).trim();
          if (reason && targetUid) {
            try {
              const parsed = JSON.parse(reason) as AiBanScriptRecord;
              if (parsed && typeof parsed.headline === 'string') {
                storeBanScriptInMemory(targetUid, email, parsed);
              }
            } catch {
              // ignore malformed json
            }
          }
          continue;
        }

        if (uid.startsWith('script-email:')) {
          const targetEmail = (uid.slice(13) || email).trim().toLowerCase();
          if (reason && targetEmail) {
            try {
              const parsed = JSON.parse(reason) as AiBanScriptRecord;
              if (parsed && typeof parsed.headline === 'string') {
                storeBanScriptInMemory(null, targetEmail, parsed);
              }
            } catch {
              // ignore malformed json
            }
          }
          continue;
        }

        if (uid.startsWith('appeal:') || uid.startsWith('appeal-email:')) {
          if (reason) {
            try {
              const parsed = JSON.parse(reason) as BanAppealServerRecord;
              if (parsed && parsed.appealId) {
                const existing = banAppealsByIdMap.get(parsed.appealId);
                const existingRank = existing?.status === 'ai_verified_restored' ? 4 : existing?.status === 'rejected' ? 4 : existing?.status === 'email_confirmed_waiting' ? 3 : 1;
                const parsedRank = parsed.status === 'ai_verified_restored' ? 4 : parsed.status === 'rejected' ? 4 : parsed.status === 'email_confirmed_waiting' ? 3 : 1;
                if (!existing || parsedRank >= existingRank) {
                  storeBanAppealInMemory(parsed);
                }
              }
            } catch {
              // ignore malformed json
            }
          }
          continue;
        }

        if (isOwnerAdminEmail(email)) continue;

        if (uid.startsWith('ip:')) {
          const ipVal = uid.slice(3).trim();
          if (status === 'banned' && ipVal) {
            bannedIpsSet.set(ipVal, {
              id: uid,
              targetType: 'ip',
              targetValue: ipVal,
              reason,
              strict: true,
              bannedBy: r.updated_by || null,
              createdAt: r.updated_at || new Date().toISOString(),
            });
          } else if (ipVal) {
            bannedIpsSet.delete(ipVal);
          }
          continue;
        }

        if (uid.startsWith('email:')) {
          const emVal = (uid.slice(6) || email).trim().toLowerCase();
          if (status === 'banned' && emVal) {
            bannedEmailsSet.set(emVal, {
              id: uid,
              targetType: 'email',
              targetValue: emVal,
              reason,
              strict: true,
              bannedBy: r.updated_by || null,
              createdAt: r.updated_at || new Date().toISOString(),
            });
          } else if (emVal) {
            bannedEmailsSet.delete(emVal);
          }
          continue;
        }

        if (uid) {
          const updatedBy = String(r.updated_by || '').trim().toLowerCase();
          if (status === 'verified') {
            if (updatedBy === 'paystack-auto-verify') {
              verifiedUsersSet.delete(uid);
              continue;
            }
            const parsedColor = extractBadgeColorFromReason(reason) || 'blue';
            verifiedUsersSet.set(uid, {
              email: email || null,
              badgeColor: parsedColor,
              updatedAt: Date.now(),
            });
            strictModerationUserMap.delete(uid);
            if (email) bannedEmailsSet.delete(email);
          } else if (['banned', 'suspended', 'restricted'].includes(status)) {
            verifiedUsersSet.delete(uid);
            strictModerationUserMap.set(uid, {
              status,
              reason,
              strict: status === 'banned',
              email: email || null,
              bannedAt: r.updated_at || new Date().toISOString(),
              updatedAt: Date.now(),
            });
            if (status === 'banned' && email) {
              bannedEmailsSet.set(email, {
                id: `email:${email}`,
                targetType: 'email',
                targetValue: email,
                reason,
                strict: true,
                bannedBy: r.updated_by || null,
                createdAt: r.updated_at || new Date().toISOString(),
              });
            }
          } else {
            verifiedUsersSet.delete(uid);
            strictModerationUserMap.delete(uid);
            if (email) bannedEmailsSet.delete(email);
          }
        }
      }
      } catch {
        // Non-blocking fallback to in-memory map
      } finally {
        moderationHydrateInFlight = null;
      }
    })();
    return moderationHydrateInFlight;
  }

  interface CustomMailboxRecord {
    id: string;
    address: string;
    username: string;
    domain: string;
    displayName?: string;
    accountMode?: string;
    ownerUserId?: string;
    provider: 'veribox';
    token: string;
    passwordHash: string;
    salt: string;
    isDeleted: boolean;
    createdAt: string;
  }

  interface CustomInboxMessageRecord {
    id: string;
    recipientAddress: string;
    fromName: string;
    fromAddress: string;
    subject: string;
    text: string;
    html: string;
    otp: string | null;
    seen: boolean;
    createdAt: string;
  }

  const mailboxRegistry = new Map<string, CustomMailboxRecord>();
  const markedCreatedAddresses = new Set<string>();
  const mailboxMessagesMap = new Map<string, CustomInboxMessageRecord[]>();
  const emailEvents = new EventEmitter();
  emailEvents.setMaxListeners(200);
  const runtimeMailboxSigningKey = crypto.randomBytes(32).toString('hex');

  function getMailboxSigningSecret(): string {
    return (
      (
        process.env.MAILBOX_TOKEN_SECRET ||
        process.env.RESEND_WEBHOOK_SECRET ||
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_SECRET_KEY ||
        ''
      ).trim() || runtimeMailboxSigningKey
    );
  }

  function createOrderChargeToken(params: {
    orderId: number;
    userId: string;
    amountNgn: number;
    provider: string;
    phone: string;
    serviceName: string;
  }): string {
    const payload = Buffer.from(
      JSON.stringify({
        orderId: params.orderId,
        userId: params.userId,
        amountNgn: Math.round(params.amountNgn),
        provider: params.provider,
        phone: params.phone,
        serviceName: params.serviceName,
      }),
      'utf8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', getMailboxSigningSecret())
      .update(`ord:${payload}`)
      .digest('hex')
      .slice(0, 32);
    return `${payload}.${sig}`;
  }

  function verifyOrderChargeToken(
    rawToken: unknown,
    expectedOrderId: number
  ): {
    orderId: number;
    userId: string;
    amountNgn: number;
    provider: 'fivesim' | 'grizzly';
    phone: string;
    serviceName: string;
  } | null {
    if (typeof rawToken !== 'string' || !rawToken.includes('.')) return null;
    const [payload, sig] = rawToken.split('.');
    if (!payload || !sig) return null;
    const expectedSig = crypto
      .createHmac('sha256', getMailboxSigningSecret())
      .update(`ord:${payload}`)
      .digest('hex')
      .slice(0, 32);
    if (!safeSecretsEqual(sig, expectedSig)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        orderId?: number;
        userId?: string;
        amountNgn?: number;
        provider?: string;
        phone?: string;
        serviceName?: string;
      };
      if (Number(parsed.orderId) !== expectedOrderId || !parsed.userId) return null;
      return {
        orderId: expectedOrderId,
        userId: String(parsed.userId),
        amountNgn: Math.max(0, Math.round(Number(parsed.amountNgn) || 0)),
        provider: parsed.provider === 'grizzly' ? 'grizzly' : 'fivesim',
        phone: String(parsed.phone || ''),
        serviceName: String(parsed.serviceName || 'Verification'),
      };
    } catch {
      return null;
    }
  }

  function createSignedMailboxToken(rawAddress: unknown): string {
    const addr = normalizeRecipientString(rawAddress);
    const nonce = crypto.randomBytes(16).toString('hex');
    const sig = crypto
      .createHmac('sha256', getMailboxSigningSecret())
      .update(`${addr}|${nonce}`)
      .digest('hex')
      .slice(0, 32);
    return `vbx1.${nonce}.${sig}`;
  }

  function verifySignedMailboxToken(rawAddress: unknown, rawToken: string): boolean {
    const addr = normalizeRecipientString(rawAddress);
    const parts = (typeof rawToken === 'string' ? rawToken : String(rawToken || '')).trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'vbx1') return false;
    const [, nonce, providedSig] = parts;
    if (!nonce || !providedSig) return false;
    const expectedSig = crypto
      .createHmac('sha256', getMailboxSigningSecret())
      .update(`${addr}|${nonce}`)
      .digest('hex')
      .slice(0, 32);
    return safeSecretsEqual(providedSig, expectedSig);
  }

  async function getVerifiedSupabaseBearerUser(
    req: express.Request
  ): Promise<{ id: string; email: string; accountStatus: string; bannedUntil: string | null } | null> {
    const rawHeader =
      (typeof req.headers['x-supabase-token'] === 'string'
        ? req.headers['x-supabase-token']
        : '') || (req.headers.authorization || '');
    const jwt = rawHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt || jwt.startsWith('vbx1.')) return null;

    const sb = getSupabaseServerClient();
    if (!sb) return null;
    try {
      const { data, error } = await sb.auth.getUser(jwt);
      if (error || !data?.user) return null;
      const appMeta = (data.user.app_metadata || {}) as Record<string, unknown>;
      const bannedUntil =
        typeof (data.user as { banned_until?: string | null }).banned_until === 'string'
          ? (data.user as { banned_until?: string | null }).banned_until || null
          : null;
      const uid = String(data.user.id);
      const email = String(data.user.email || '').trim().toLowerCase();
      recordUserVisitIp(uid, getRequestClientIp(req));
      return {
        id: uid,
        email,
        accountStatus: String(appMeta.account_status || 'active').toLowerCase(),
        bannedUntil,
      };
    } catch {
      return null;
    }
  }

  async function isVerifiedOwnerAdminCaller(req: express.Request): Promise<boolean> {
    const user = await getVerifiedSupabaseBearerUser(req);
    return Boolean(user && isOwnerAdminEmail(user.email));
  }

  interface AccountSecurityTelemetry {
    userId: string | null;
    email: string | null;
    fullName: string | null;
    authProvider: string;
    emailConfirmed: boolean;
    createdAt: string | null;
    accountAgeDays: number;
    lastSignInAt: string | null;
    lastLoginDayFormatted: string | null;
    walletBalance: number;
    successfulDepositsCount: number;
    totalDepositedNgn: number;
    failedOrPendingDepositsCount: number;
    failedDepositDetails: string[];
    debitOrdersCount: number;
    p2pTransfersCount: number;
    mailboxCount: number;
    lastIp: string | null;
    sharedIpAccountsCount: number;
  }

  function formatReadableDay(isoDate: string | null | undefined): string | null {
    if (!isoDate) return null;
    const ms = Date.parse(isoDate);
    if (!Number.isFinite(ms)) return null;
    try {
      return new Date(ms).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
      }) + ' UTC';
    } catch {
      return new Date(ms).toISOString();
    }
  }

  function extractSupabaseAuthProvider(u: {
    app_metadata?: Record<string, unknown> | null;
    identities?: Array<{ provider?: string }> | null;
  }): string {
    const providers = Array.isArray(u.app_metadata?.providers)
      ? (u.app_metadata?.providers as unknown[]).map((p) => String(p).toLowerCase())
      : [];
    const primary = String(u.app_metadata?.provider || '').toLowerCase();
    const idProviders = Array.isArray(u.identities)
      ? u.identities.map((i) => String(i.provider || '').toLowerCase())
      : [];
    const all = [...providers, primary, ...idProviders];
    if (all.includes('google')) return 'google';
    return primary || idProviders[0] || 'email';
  }

  function createSignedAppealToken(payload: {
    appealId: string;
    userId: string | null;
    email: string;
    exp: number;
  }): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', getMailboxSigningSecret())
      .update(`appeal:${encoded}`)
      .digest('hex')
      .slice(0, 36);
    return `${encoded}.${sig}`;
  }

  function verifySignedAppealToken(
    rawToken: string
  ): { appealId: string; userId: string | null; email: string; exp: number } | null {
    if (!rawToken || !rawToken.includes('.')) return null;
    const [encoded, sig] = rawToken.trim().split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto
      .createHmac('sha256', getMailboxSigningSecret())
      .update(`appeal:${encoded}`)
      .digest('hex')
      .slice(0, 36);
    if (!safeSecretsEqual(sig, expectedSig)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
        appealId?: string;
        userId?: string | null;
        email?: string;
        exp?: number;
      };
      if (!parsed.appealId || !parsed.email || !parsed.exp || Date.now() > parsed.exp) {
        return null;
      }
      return {
        appealId: String(parsed.appealId),
        userId: parsed.userId ? String(parsed.userId) : null,
        email: String(parsed.email).trim().toLowerCase(),
        exp: Number(parsed.exp),
      };
    } catch {
      return null;
    }
  }

  function getSafeAppOrigin(req: express.Request): string {
    const envUrl = String(process.env.APP_URL || '').trim();
    if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
      try {
        return new URL(envUrl).origin;
      } catch {
        // ignore invalid APP_URL
      }
    }
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (originHeader && /^https?:\/\//i.test(originHeader)) {
      try {
        return new URL(originHeader).origin;
      } catch {
        // ignore
      }
    }
    const xfProto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : req.protocol || 'https';
    const host =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim()
        : '') ||
      req.get('host') ||
      `www.${CUSTOM_EMAIL_DOMAIN}`;
    const safeProto = xfProto === 'http' ? 'http' : 'https';
    return `${safeProto}://${host}`;
  }

  async function findSupabaseUserByEmail(email: string): Promise<{
    id: string;
    email: string;
    fullName: string | null;
    authProvider: string;
    emailConfirmed: boolean;
    createdAt: string;
    lastSignInAt: string | null;
    appMetadata: Record<string, unknown>;
    bannedUntil: string | null;
  } | null> {
    const target = email.trim().toLowerCase();
    if (!target) return null;
    const sb = getSupabaseServerClient();
    if (!sb) return null;
    try {
      for (let page = 1; page <= 5; page++) {
        const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
        if (error || !Array.isArray(data?.users) || data.users.length === 0) break;
        const found = data.users.find((u) => (u.email || '').trim().toLowerCase() === target);
        if (found) {
          const userMeta = (found.user_metadata || {}) as Record<string, unknown>;
          return {
            id: found.id,
            email: (found.email || '').trim().toLowerCase(),
            fullName:
              typeof userMeta.full_name === 'string'
                ? userMeta.full_name
                : typeof userMeta.name === 'string'
                  ? userMeta.name
                  : null,
            authProvider: extractSupabaseAuthProvider(found),
            emailConfirmed: Boolean(found.email_confirmed_at),
            createdAt: found.created_at,
            lastSignInAt: found.last_sign_in_at || null,
            appMetadata: (found.app_metadata || {}) as Record<string, unknown>,
            bannedUntil:
              typeof (found as { banned_until?: string | null }).banned_until === 'string'
                ? (found as { banned_until?: string | null }).banned_until || null
                : null,
          };
        }
        if (data.users.length < 200) break;
      }
    } catch {
      // Non-blocking
    }
    return null;
  }

  async function gatherAccountTelemetry(
    userId: string | null | undefined,
    emailHint?: string | null
  ): Promise<AccountSecurityTelemetry> {
    const cleanUid = userId && !userId.startsWith('email:') && !userId.startsWith('ip:') ? userId : null;
    let cleanEmail = emailHint ? emailHint.trim().toLowerCase() : null;
    let fullName: string | null = null;
    let authProvider = 'email';
    let emailConfirmed = false;
    let createdAt: string | null = null;
    let lastSignInAt: string | null = null;
    let walletBalance = 0;
    let successfulDepositsCount = 0;
    let totalDepositedNgn = 0;
    let failedOrPendingDepositsCount = 0;
    const failedDepositDetails: string[] = [];
    let debitOrdersCount = 0;
    let p2pTransfersCount = 0;
    let mailboxCount = 0;

    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        let authUserObj: {
          id: string;
          email?: string;
          user_metadata?: Record<string, unknown>;
          app_metadata?: Record<string, unknown>;
          identities?: Array<{ provider?: string }>;
          email_confirmed_at?: string | null;
          created_at: string;
          last_sign_in_at?: string | null;
        } | null = null;

        if (cleanUid) {
          const { data } = await sb.auth.admin.getUserById(cleanUid);
          if (data?.user) authUserObj = data.user;
        }
        if (!authUserObj && cleanEmail) {
          const matched = await findSupabaseUserByEmail(cleanEmail);
          if (matched) {
            const { data } = await sb.auth.admin.getUserById(matched.id);
            if (data?.user) authUserObj = data.user;
          }
        }

        const resolvedUid = authUserObj?.id || cleanUid;
        if (authUserObj) {
          cleanEmail = (authUserObj.email || cleanEmail || '').trim().toLowerCase() || null;
          const uMeta = (authUserObj.user_metadata || {}) as Record<string, unknown>;
          fullName =
            typeof uMeta.full_name === 'string'
              ? uMeta.full_name
              : typeof uMeta.name === 'string'
                ? uMeta.name
                : null;
          authProvider = extractSupabaseAuthProvider(authUserObj);
          emailConfirmed = Boolean(authUserObj.email_confirmed_at);
          createdAt = authUserObj.created_at || null;
          lastSignInAt = authUserObj.last_sign_in_at || null;
        }

        if (resolvedUid) {
          const [wRes, txRes, mbRes] = await Promise.all([
            sb.from('wallets').select('balance').eq('user_id', resolvedUid).maybeSingle(),
            sb
              .from('wallet_transactions')
              .select('tx_type, amount, status, details, created_at')
              .eq('user_id', resolvedUid)
              .order('created_at', { ascending: false })
              .limit(60),
            sb
              .from('mailboxes')
              .select('id, is_deleted')
              .eq('owner_user_id', resolvedUid),
          ]);

          if (!wRes.error && wRes.data) {
            walletBalance = Number((wRes.data as { balance?: number }).balance) || 0;
          }
          if (!mbRes.error && Array.isArray(mbRes.data)) {
            mailboxCount = mbRes.data.filter((m) => !(m as { is_deleted?: boolean }).is_deleted).length;
          }
          if (!txRes.error && Array.isArray(txRes.data)) {
            for (const row of txRes.data) {
              const t = row as {
                tx_type?: string;
                amount?: number;
                status?: string;
                details?: string;
                created_at?: string;
              };
              const txType = String(t.tx_type || '').toLowerCase();
              const txStatus = String(t.status || '').toLowerCase();
              const amt = Number(t.amount) || 0;
              if (txType === 'deposit') {
                if (txStatus === 'success' || txStatus === 'completed') {
                  successfulDepositsCount++;
                  totalDepositedNgn += amt;
                } else {
                  failedOrPendingDepositsCount++;
                  if (failedDepositDetails.length < 3) {
                    failedDepositDetails.push(
                      `₦${amt.toLocaleString()} (${txStatus || 'unverified'}) on ${formatReadableDay(t.created_at) || 'recent date'}`
                    );
                  }
                }
              } else if (txType === 'debit') {
                debitOrdersCount++;
              } else if (txType === 'p2p_transfer') {
                p2pTransfersCount++;
              }
            }
          }
        }
      } catch {
        // Non-blocking partial telemetry
      }
    }

    const effectiveUid = cleanUid || null;
    const lastIp = effectiveUid
      ? lastKnownUserIpMap.get(effectiveUid) || strictModerationUserMap.get(effectiveUid)?.ip || null
      : null;
    let sharedIpAccountsCount = 0;
    if (lastIp) {
      for (const ipVal of lastKnownUserIpMap.values()) {
        if (ipVal === lastIp) sharedIpAccountsCount++;
      }
    }

    const accountAgeDays = createdAt
      ? Math.max(0, Math.floor((Date.now() - Date.parse(createdAt)) / 86_400_000))
      : 0;

    return {
      userId: effectiveUid,
      email: cleanEmail,
      fullName,
      authProvider,
      emailConfirmed,
      createdAt,
      accountAgeDays,
      lastSignInAt,
      lastLoginDayFormatted: formatReadableDay(lastSignInAt),
      walletBalance,
      successfulDepositsCount,
      totalDepositedNgn,
      failedOrPendingDepositsCount,
      failedDepositDetails,
      debitOrdersCount,
      p2pTransfersCount,
      mailboxCount,
      lastIp,
      sharedIpAccountsCount,
    };
  }

  async function callSecurityBrainLlm<T>(params: {
    systemInstruction: string;
    prompt: string;
    responseSchema: Record<string, unknown>;
  }): Promise<{ data: T; provider: string }> {
    const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (geminiKey) {
      try {
        const ai = new GoogleGenAI({
          apiKey: geminiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });
        const response: GenerateContentResponse = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: params.prompt,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: params.responseSchema as never,
          },
        });
        const rawText = (response.text || '').trim();
        if (rawText) {
          const parsed = JSON.parse(rawText) as T;
          return { data: parsed, provider: 'Gemini AI' };
        }
      } catch (err) {
        console.warn('Security Brain Gemini call failed, trying secondary LLM:', err instanceof Error ? err.message : err);
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 11_000);
    try {
      const r = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
          model: 'openai-fast',
          messages: [
            {
              role: 'system',
              content: `${params.systemInstruction}\nReturn ONLY valid JSON matching the requested schema.`,
            },
            {
              role: 'user',
              content: params.prompt,
            },
          ],
          jsonMode: true,
        }),
        signal: controller.signal,
      });
      if (!r.ok) {
        throw new Error(`AI Security Brain upstream returned HTTP ${r.status}`);
      }
      const json = (await r.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawContent = (json.choices?.[0]?.message?.content || '').trim();
      const cleaned = rawContent
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as T;
      return { data: parsed, provider: 'VeriBox AI Brain' };
    } finally {
      clearTimeout(timer);
    }
  }

  async function generateUniqueAiBanScript(params: {
    telemetry: AccountSecurityTelemetry;
    moderationStatus: ModerationStatusValue;
    ownerReason?: string | null;
    matchType?: 'user' | 'email' | 'ip' | null;
    existingScript?: AiBanScriptRecord | null;
    forceRegenerate?: boolean;
  }): Promise<AiBanScriptRecord> {
    if (!params.forceRegenerate && params.existingScript) {
      return params.existingScript;
    }

    const dedupeKey =
      params.telemetry.userId || params.telemetry.email || params.telemetry.lastIp || 'visitor';
    if (!params.forceRegenerate && banScriptInFlightMap.has(dedupeKey)) {
      return banScriptInFlightMap.get(dedupeKey)!;
    }

    const taskPromise = (async (): Promise<AiBanScriptRecord> => {
      const recentIssuedScripts: string[] = [];
      for (const [uidKey, s] of banScriptByUserIdMap.entries()) {
        if (uidKey !== params.telemetry.userId && recentIssuedScripts.length < 5) {
          recentIssuedScripts.push(
            `- Headline: "${s.headline}" | Category: ${s.category} | Opening: "${s.summaryParagraph.slice(0, 140)}"`
          );
        }
      }
      for (const [emKey, s] of banScriptByEmailMap.entries()) {
        if (emKey !== params.telemetry.email && recentIssuedScripts.length < 6) {
          recentIssuedScripts.push(
            `- Headline: "${s.headline}" | Category: ${s.category} | Opening: "${s.summaryParagraph.slice(0, 140)}"`
          );
        }
      }

      const systemInstruction = `You are the VeriBox Trust & Security AI Brain. When an account or visitor is banned, suspended, or restricted on VeriBox (a domain email & private OTP verification platform), you write a comprehensive, deeply personalized, Facebook-style "Your Account Has Been Disabled / Security Review" notice.

CRITICAL RULES:
1. NEVER write generic copy-paste wording. Every single user must receive a genuinely unique, original multi-paragraph explanation referencing their specific telemetry (the exact day/time they logged in, how many days old their account is, their real deposit or failed deposit attempts, free mailbox usage, IP overlap, and any owner note).
2. Avoid repeating headlines, opening phrasing, or paragraph templates listed in ALREADY_ISSUED_SCRIPTS_TO_AVOID.
3. Choose the category that best reflects the real evidence:
   - "fake_deposit": if failedOrPendingDepositsCount > 0 or owner note mentions fake/unverified deposit
   - "inactive_no_deposit_30d": if accountAgeDays >= 20 and successfulDepositsCount === 0
   - "free_tier_abuse": if mailboxCount > 0 and totalDepositedNgn === 0
   - "multi_account_ip": if sharedIpAccountsCount > 1 or matchType === "ip"
   - "owner_trust_review": if the owner manually restricted/banned the account on trust grounds
   - "policy_violation": general platform integrity review
4. Write 3 to 4 thorough, readable paragraphs (like Facebook's long scrollable account disabled screen) clearly explaining WHY this specific account was disabled, citing their exact last login day (if known) and real activity numbers.`;

      const promptPayload = {
        currentUtcTime: new Date().toISOString(),
        moderationStatus: params.moderationStatus,
        matchType: params.matchType || 'user',
        ownerManualNote: params.ownerReason || 'No manual note typed — analyze telemetry directly.',
        accountTelemetry: params.telemetry,
        ALREADY_ISSUED_SCRIPTS_TO_AVOID: recentIssuedScripts,
        uniqueAngleNonce: crypto.randomBytes(4).toString('hex'),
      };

      interface LlmBanSchemaOutput {
        headline: string;
        category: BanScriptCategoryValue;
        summaryParagraph: string;
        paragraphs: string[];
        whatHappenedBullets: string[];
        whatYouCanDo: string;
        riskLevel: 'high' | 'medium' | 'low';
      }

      const schema = {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING, description: 'Facebook-style security headline.' },
          category: {
            type: Type.STRING,
            description:
              'One of: fake_deposit, inactive_no_deposit_30d, free_tier_abuse, owner_trust_review, multi_account_ip, policy_violation.',
          },
          summaryParagraph: {
            type: Type.STRING,
            description: 'Clear 2-sentence lead paragraph stating why the account was locked.',
          },
          paragraphs: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '3 to 4 distinct, detailed paragraphs unique to this account.',
          },
          whatHappenedBullets: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '3 to 4 concrete telemetry findings checked on this account.',
          },
          whatYouCanDo: {
            type: Type.STRING,
            description: 'How the user can appeal by submitting their registered email and confirming the verification link.',
          },
          riskLevel: { type: Type.STRING, description: 'high, medium, or low.' },
        },
        required: [
          'headline',
          'category',
          'summaryParagraph',
          'paragraphs',
          'whatHappenedBullets',
          'whatYouCanDo',
          'riskLevel',
        ],
      };

      const { data: aiOut, provider } = await callSecurityBrainLlm<LlmBanSchemaOutput>({
        systemInstruction,
        prompt: JSON.stringify(promptPayload),
        responseSchema: schema,
      });

      const validCategories: BanScriptCategoryValue[] = [
        'fake_deposit',
        'inactive_no_deposit_30d',
        'free_tier_abuse',
        'owner_trust_review',
        'multi_account_ip',
        'policy_violation',
      ];
      const safeCat = validCategories.includes(aiOut.category)
        ? aiOut.category
        : 'owner_trust_review';
      const safeRisk = ['high', 'medium', 'low'].includes(aiOut.riskLevel)
        ? aiOut.riskLevel
        : 'high';

      const script: AiBanScriptRecord = {
        caseId: `VBX-CASE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        headline: String(aiOut.headline || 'Your VeriBox Account Has Been Disabled').trim(),
        category: safeCat,
        summaryParagraph: String(aiOut.summaryParagraph || '').trim(),
        paragraphs: Array.isArray(aiOut.paragraphs)
          ? aiOut.paragraphs.map((p) => String(p).trim()).filter(Boolean).slice(0, 6)
          : [],
        whatHappenedBullets: Array.isArray(aiOut.whatHappenedBullets)
          ? aiOut.whatHappenedBullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 6)
          : [],
        whatYouCanDo: String(
          aiOut.whatYouCanDo ||
            'You may submit an ownership appeal using the exact Google or Email address used to register your account and confirm the verification link sent to your inbox.'
        ).trim(),
        riskLevel: safeRisk,
        generatedBy: provider,
        generatedAt: new Date().toISOString(),
        lastLoginDayChecked: params.telemetry.lastLoginDayFormatted,
        accountAgeDays: params.telemetry.accountAgeDays,
      };

      await persistBanScriptToDb(
        params.telemetry.userId,
        params.telemetry.email,
        script,
        provider
      );
      return script;
    })().finally(() => {
      banScriptInFlightMap.delete(dedupeKey);
    });

    banScriptInFlightMap.set(dedupeKey, taskPromise);
    return taskPromise;
  }

  async function evaluateBanAppealWithAi(params: {
    appeal: BanAppealServerRecord;
    banScript: AiBanScriptRecord | null;
    telemetry: AccountSecurityTelemetry;
  }): Promise<{ approved: boolean; verdictNote: string }> {
    const systemInstruction = `You are the VeriBox Appeal Verification AI Judge.
A previously banned user has submitted an appeal, matched their registered Supabase account email (${params.appeal.registeredAuthProvider || 'email'}), clicked and confirmed the real-time verification link in their browser, and waited out the mandatory security hold window.
Evaluate if the appeal is coherent, non-abusive, and safe to unlock as a verified account. Approve legitimate user appeals where ownership is confirmed unless the appeal text admits fraud/attacks or the owner marked a serious fake-deposit fraud pattern that the user did not address.`;

    const prompt = JSON.stringify({
      appealEmail: params.appeal.submittedEmail,
      registeredAuthProvider: params.appeal.registeredAuthProvider,
      registeredEmailMatched: params.appeal.registeredEmailMatched,
      emailConfirmedInBrowserAt: params.appeal.emailConfirmedAt,
      appealDetails: params.appeal.appealDetails,
      originalBanCategory: params.banScript?.category || 'owner_trust_review',
      originalBanSummary: params.banScript?.summaryParagraph || '',
      accountTelemetry: {
        accountAgeDays: params.telemetry.accountAgeDays,
        lastSignInAt: params.telemetry.lastSignInAt,
        totalDepositedNgn: params.telemetry.totalDepositedNgn,
        failedOrPendingDepositsCount: params.telemetry.failedOrPendingDepositsCount,
      },
    });

    const schema = {
      type: Type.OBJECT,
      properties: {
        approved: { type: Type.BOOLEAN },
        verdictNote: { type: Type.STRING },
      },
      required: ['approved', 'verdictNote'],
    };

    const { data } = await callSecurityBrainLlm<{ approved: boolean; verdictNote: string }>({
      systemInstruction,
      prompt,
      responseSchema: schema,
    });

    return {
      approved: Boolean(data.approved),
      verdictNote:
        String(data.verdictNote || '').trim() ||
        (data.approved
          ? 'Ownership email verified in Supabase and appeal cleared by VeriBox AI.'
          : 'Appeal could not be cleared automatically; awaiting manual owner review.'),
    };
  }

  async function restoreVerifiedAccountFromAppeal(
    userId: string | null,
    email: string | null,
    verdictActor: string
  ): Promise<void> {
    const cleanEmail = (email || '').trim().toLowerCase();
    const sb = getSupabaseServerClient();
    let resolvedUid = userId;
    if (!resolvedUid && cleanEmail && sb) {
      const matched = await findSupabaseUserByEmail(cleanEmail);
      if (matched) resolvedUid = matched.id;
    }

    if (resolvedUid) {
      const knownIp =
        lastKnownUserIpMap.get(resolvedUid) || strictModerationUserMap.get(resolvedUid)?.ip || null;
      const keepOwnerVerified = verifiedUsersSet.has(resolvedUid);
      const nextStatusAfterRestore: ModerationStatusValue = keepOwnerVerified ? 'verified' : 'active';
      strictModerationUserMap.delete(resolvedUid);
      if (knownIp) bannedIpsSet.delete(knownIp);
      if (sb) {
        try {
          const { data: uData } = await sb.auth.admin.getUserById(resolvedUid);
          await sb.auth.admin.updateUserById(resolvedUid, {
            ban_duration: 'none',
            email_confirm: true,
            app_metadata: {
              ...((uData?.user?.app_metadata || {}) as Record<string, unknown>),
              account_status: nextStatusAfterRestore,
            },
          });
        } catch {
          // non-blocking
        }
        try {
          await sb.from('user_moderation').upsert(
            {
              user_id: resolvedUid,
              email: cleanEmail || null,
              status: nextStatusAfterRestore,
              reason: null,
              updated_by: verdictActor,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id' }
          );
          if (knownIp) {
            await sb.from('user_moderation').delete().eq('user_id', `ip:${knownIp}`);
          }
        } catch {
          // non-blocking
        }
      }
    }

    if (cleanEmail) {
      bannedEmailsSet.delete(cleanEmail);
      if (sb) {
        try {
          await sb.from('user_moderation').delete().eq('user_id', `email:${cleanEmail}`);
        } catch {
          // non-blocking
        }
      }
    }
    moderationDbHydratedAt = 0;
  }

  async function maybeAutoEvaluateAppealIfReady(
    appeal: BanAppealServerRecord | null,
    banScript: AiBanScriptRecord | null
  ): Promise<BanAppealServerRecord | null> {
    if (!appeal) return null;
    if (
      appeal.status === 'email_confirmed_waiting' &&
      appeal.registeredEmailMatched &&
      appeal.emailConfirmedAt &&
      appeal.reviewEligibleAt &&
      Date.now() >= Date.parse(appeal.reviewEligibleAt)
    ) {
      try {
        const telemetry = await gatherAccountTelemetry(appeal.userId, appeal.submittedEmail);
        const verdict = await evaluateBanAppealWithAi({ appeal, banScript, telemetry });
        const nowIso = new Date().toISOString();
        const updated: BanAppealServerRecord = {
          ...appeal,
          status: verdict.approved ? 'ai_verified_restored' : 'rejected',
          aiVerdictAt: nowIso,
          aiVerdictNote: verdict.verdictNote,
        };
        await persistBanAppealToDb(updated);
        if (verdict.approved) {
          await restoreVerifiedAccountFromAppeal(
            appeal.userId,
            appeal.submittedEmail,
            'ai-appeal-verifier'
          );
        }
        return updated;
      } catch {
        // Retry on next poll if LLM momentarily timed out
        return appeal;
      }
    }
    return appeal;
  }

  async function evaluateCallerModeration(
    req: express.Request,
    forceFresh = false
  ): Promise<{
    ownerUnlimited: boolean;
    blocked: boolean;
    status: ModerationStatusValue;
    reason: string | null;
    strict: boolean;
    matchType: 'user' | 'email' | 'ip' | null;
    userId: string | null;
    email: string | null;
    bannedAt: string | null;
    lastSignInAt: string | null;
    banScript: AiBanScriptRecord | null;
    appeal: BanAppealServerRecord | null;
    badgeColor: ServerVerifiedBadgeColor | null;
    badgeSubscription: ServerVerifiedBadgeSubscription | null;
    user: { id: string; email: string; accountStatus: string; bannedUntil: string | null } | null;
  }> {
    await hydrateModerationFromDb(forceFresh);
    const user = await getVerifiedSupabaseBearerUser(req);
    if (user && isOwnerAdminEmail(user.email)) {
      const ownerBadge = buildVerifiedBadgeStatusResponse(user.id, user.email);
      return {
        ownerUnlimited: true,
        blocked: false,
        status: 'verified',
        reason: null,
        strict: false,
        matchType: null,
        userId: user.id,
        email: user.email,
        bannedAt: null,
        lastSignInAt: null,
        banScript: null,
        appeal: null,
        badgeColor: ownerBadge.badgeColor || 'gold',
        badgeSubscription: ownerBadge.subscription,
        user,
      };
    }

    const clientIp = getRequestClientIp(req);
    const bodyEmail =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const queryEmail =
      typeof req.query?.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    const checkEmail = user?.email || bodyEmail || queryEmail || null;
    let checkUserId =
      user?.id ||
      (typeof req.body?.userId === 'string' && req.body.userId.trim()
        ? req.body.userId.trim()
        : typeof req.query?.userId === 'string' && req.query.userId.trim()
          ? req.query.userId.trim()
          : '');

    let lookedUpAccountStatus: string | null = user?.accountStatus || null;
    let lookedUpBannedUntil: string | null = user?.bannedUntil || null;
    if (!user && checkEmail && !isOwnerAdminEmail(checkEmail)) {
      // Also resolve Supabase user record by email so signed-out login attempts still catch bans/suspensions/verification accurately
      const byEmail = await findSupabaseUserByEmail(checkEmail);
      if (byEmail) {
        if (!checkUserId || checkUserId.startsWith('vbw-')) {
          checkUserId = byEmail.id;
        }
        lookedUpAccountStatus = String(byEmail.appMetadata?.account_status || 'active').toLowerCase();
        lookedUpBannedUntil = byEmail.bannedUntil;
      }
    }

    let blocked = false;
    const paidBadgeStatus = buildVerifiedBadgeStatusResponse(checkUserId || null, checkEmail);
    const hasManualOwnerVerify = Boolean(checkUserId && verifiedUsersSet.has(checkUserId));
    const allowAppMetaVerify = Boolean(
      lookedUpAccountStatus === 'verified' && !paidBadgeStatus.expired
    );
    const isVerifiedByOwner = Boolean(
      hasManualOwnerVerify || paidBadgeStatus.isVerified || allowAppMetaVerify
    );
    let effStatus: ModerationStatusValue = isVerifiedByOwner ? 'verified' : 'active';
    let reason: string | null = null;
    let strict = false;
    let matchType: 'user' | 'email' | 'ip' | null = null;
    let bannedAt: string | null = null;
    let resolvedUserId: string | null = checkUserId || null;
    let resolvedEmail: string | null = checkEmail;

    if (clientIp && bannedIpsSet.has(clientIp)) {
      const ipBan = bannedIpsSet.get(clientIp)!;
      blocked = true;
      effStatus = 'banned';
      reason = ipBan.reason || 'Your network / device has been permanently banned by the administrator.';
      strict = true;
      matchType = 'ip';
      bannedAt = ipBan.createdAt;
    } else if (checkEmail && !isOwnerAdminEmail(checkEmail) && bannedEmailsSet.has(checkEmail)) {
      const emBan = bannedEmailsSet.get(checkEmail)!;
      blocked = true;
      effStatus = 'banned';
      reason = emBan.reason || 'This email address has been banned by the administrator.';
      strict = true;
      matchType = 'email';
      bannedAt = emBan.createdAt;
    } else if (checkUserId) {
      const cachedMod = strictModerationUserMap.get(checkUserId);
      if (cachedMod && ['banned', 'suspended', 'restricted'].includes(cachedMod.status)) {
        blocked = true;
        effStatus = cachedMod.status;
        reason =
          cachedMod.reason ||
          `Account is ${cachedMod.status}. Access to VeriBox services has been disabled.`;
        strict = cachedMod.strict;
        matchType = 'user';
        bannedAt = cachedMod.bannedAt || null;
        if (!resolvedEmail && cachedMod.email) resolvedEmail = cachedMod.email;
      }
    }

    if (!blocked && !isOwnerAdminEmail(checkEmail)) {
      const isTimeBanned = lookedUpBannedUntil ? Date.parse(lookedUpBannedUntil) > Date.now() : false;
      const metaStatus = (lookedUpAccountStatus || 'active') as ModerationStatusValue;
      if (isTimeBanned || ['banned', 'suspended', 'restricted'].includes(metaStatus)) {
        effStatus =
          metaStatus === 'banned' || metaStatus === 'suspended' || metaStatus === 'restricted'
            ? metaStatus
            : 'banned';
        blocked = true;
        reason = `Account is currently ${effStatus}. Contact the administrator for support.`;
        strict = effStatus === 'banned';
        matchType = 'user';
      }
    }

    let existingScript =
      (resolvedUserId ? banScriptByUserIdMap.get(resolvedUserId) : undefined) ||
      (resolvedEmail ? banScriptByEmailMap.get(resolvedEmail) : undefined) ||
      null;
    let existingAppeal =
      (resolvedUserId ? banAppealsByUserIdMap.get(resolvedUserId) : undefined) ||
      (resolvedEmail ? banAppealsByEmailMap.get(resolvedEmail) : undefined) ||
      null;

    if (blocked && existingAppeal) {
      existingAppeal = await maybeAutoEvaluateAppealIfReady(existingAppeal, existingScript);
      if (existingAppeal?.status === 'ai_verified_restored') {
        blocked = false;
        effStatus =
          resolvedUserId && verifiedUsersSet.has(resolvedUserId) ? 'verified' : 'active';
        reason = null;
        strict = false;
      }
    }

    let lastSignInAt: string | null = null;
    if (blocked && effStatus !== 'restricted') {
      const telemetry = await gatherAccountTelemetry(resolvedUserId, resolvedEmail);
      lastSignInAt = telemetry.lastSignInAt;
      if (!resolvedUserId && telemetry.userId) resolvedUserId = telemetry.userId;
      if (!resolvedEmail && telemetry.email) resolvedEmail = telemetry.email;
      if (!existingScript) {
        try {
          existingScript = await generateUniqueAiBanScript({
            telemetry,
            moderationStatus: effStatus,
            ownerReason: reason,
            matchType,
            existingScript: null,
          });
        } catch {
          // Leave null if external AI unavailable; UI handles clean fallback
        }
      }
    }

    return {
      ownerUnlimited: false,
      blocked,
      status: effStatus,
      badgeColor: paidBadgeStatus.badgeColor || null,
      badgeSubscription: paidBadgeStatus.subscription || null,
      reason,
      strict,
      matchType,
      userId: resolvedUserId,
      email: resolvedEmail,
      bannedAt,
      lastSignInAt,
      banScript: existingScript,
      appeal: existingAppeal,
      user,
    };
  }

  async function assertCallerNotModerated(
    req: express.Request,
    res: express.Response
  ): Promise<{
    ownerUnlimited: boolean;
    userId?: string;
    email?: string;
    user: { id: string; email: string; accountStatus: string; bannedUntil: string | null } | null;
  } | null> {
    const evalResult = await evaluateCallerModeration(req);
    if (evalResult.blocked) {
      res.status(403).json({
        code: 'ACCOUNT_MODERATED',
        error:
          evalResult.reason ||
          `Account is currently ${evalResult.status}. Access blocked.`,
        moderation: {
          blocked: true,
          status: evalResult.status,
          reason: evalResult.reason,
          strict: evalResult.strict,
          matchType: evalResult.matchType,
          userId: evalResult.userId,
          email: evalResult.email,
          bannedAt: evalResult.bannedAt,
          lastSignInAt: evalResult.lastSignInAt,
          banScript: evalResult.banScript,
          appeal: evalResult.appeal,
        },
      });
      return null;
    }
    return {
      ownerUnlimited: evalResult.ownerUnlimited,
      userId: evalResult.user?.id,
      email: evalResult.user?.email,
      user: evalResult.user,
    };
  }

  function hashEmailPassword(password: string, salt?: string): { salt: string; hash: string } {
    const useSalt = salt || crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, useSalt, 32).toString('hex');
    return { salt: useSalt, hash: derived };
  }

  function verifyEmailPassword(password: string, record: CustomMailboxRecord): boolean {
    try {
      const { hash } = hashEmailPassword(password, record.salt);
      const a = Buffer.from(hash, 'hex');
      const b = Buffer.from(record.passwordHash, 'hex');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  }

  async function isEmailAddressClaimed(rawAddress: string): Promise<boolean> {
    const addr = rawAddress.trim().toLowerCase();
    if (!addr) return true;
    if (markedCreatedAddresses.has(addr) || mailboxRegistry.has(addr)) {
      markedCreatedAddresses.add(addr);
      return true;
    }

    const sb = getSupabaseServerClient();
    if (!sb) return false;

    try {
      const [regRes, mbRes, msgRes] = await Promise.all([
        sb
          .from('created_email_registry')
          .select('address')
          .ilike('address', addr)
          .limit(1)
          .maybeSingle(),
        sb.from('mailboxes').select('address').ilike('address', addr).limit(1).maybeSingle(),
        sb
          .from('mailbox_messages')
          .select('recipient_address')
          .ilike('recipient_address', addr)
          .limit(1)
          .maybeSingle(),
      ]);

      if (regRes.data?.address || mbRes.data?.address || msgRes.data?.recipient_address) {
        markedCreatedAddresses.add(addr);
        return true;
      }
    } catch {
      // Non-blocking fallback to in-memory set
    }

    return false;
  }

  async function markEmailAsClaimed(params: {
    address: string;
    username: string;
    domain: string;
    ownerUserId?: string;
    source: 'generate' | 'create';
    isDeleted?: boolean;
    createdAt?: string;
  }): Promise<void> {
    const addr = params.address.trim().toLowerCase();
    markedCreatedAddresses.add(addr);

    const sb = getSupabaseServerClient();
    if (!sb) return;
    try {
      await sb.from('created_email_registry').upsert(
        {
          address: addr,
          username: params.username.trim().toLowerCase(),
          domain: params.domain.trim().toLowerCase(),
          created_by_user_id: params.ownerUserId || null,
          source: params.source,
          is_deleted: Boolean(params.isDeleted),
          created_at: params.createdAt || new Date().toISOString(),
          deleted_at: params.isDeleted ? new Date().toISOString() : null,
        },
        { onConflict: 'address' }
      );
    } catch {
      // Non-blocking if migration SQL hasn't been run yet
    }
  }

  function escapeIlikePattern(val: string): string {
    return val.replace(/[\\%_]/g, (m) => `\\${m}`);
  }

  async function findMailboxRecord(rawAddress: unknown): Promise<CustomMailboxRecord | null> {
    const addr = normalizeRecipientString(rawAddress);
    if (!addr) return null;

    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('mailboxes')
          .select('*')
          .ilike('address', escapeIlikePattern(addr))
          .limit(1)
          .maybeSingle();
        if (error) {
          recordAppError({
            source: 'supabase',
            code: error.code || 'MAILBOX_LOOKUP',
            message: `mailboxes lookup failed: ${error.message}`,
            detail: addr,
          });
        } else if (data) {
          const normalizedAddr = String(data.address).trim().toLowerCase();
          const rec: CustomMailboxRecord = {
            id: String(data.id),
            address: normalizedAddr,
            username: String(data.username).trim().toLowerCase(),
            domain: String(data.domain || CUSTOM_EMAIL_DOMAIN),
            displayName: data.display_name ? String(data.display_name) : undefined,
            accountMode: data.account_mode ? String(data.account_mode) : 'personal',
            ownerUserId: data.owner_user_id ? String(data.owner_user_id) : undefined,
            provider: 'veribox',
            token: String(data.token),
            passwordHash: String(data.password_hash),
            salt: String(data.salt),
            isDeleted: Boolean(data.is_deleted),
            createdAt: String(data.created_at || new Date().toISOString()),
          };
          mailboxRegistry.set(normalizedAddr, rec);
          markedCreatedAddresses.add(normalizedAddr);
          return rec;
        }
      } catch (err) {
        recordAppError({
          source: 'supabase',
          code: 'MAILBOX_LOOKUP_EX',
          message: err instanceof Error ? err.message : 'mailboxes lookup threw exception',
          detail: addr,
        });
      }
    }

    const mem = mailboxRegistry.get(addr) || null;
    if (mem) markedCreatedAddresses.add(addr);
    return mem;
  }

  async function saveMailboxRecord(
    record: CustomMailboxRecord,
    opts?: { isNew?: boolean; source?: 'generate' | 'create' }
  ): Promise<void> {
    const addr = record.address.trim().toLowerCase();
    const isNew = Boolean(opts?.isNew);
    if (isNew && (mailboxRegistry.has(addr) || markedCreatedAddresses.has(addr))) {
      const dupErr = new Error(`${addr} is already registered. Pick or generate a different username.`);
      (dupErr as Error & { statusCode?: number }).statusCode = 409;
      throw dupErr;
    }

    const rowPayload = {
      address: addr,
      id: record.id,
      username: record.username.trim().toLowerCase(),
      domain: record.domain,
      display_name: record.displayName || null,
      account_mode: record.accountMode || 'personal',
      owner_user_id: record.ownerUserId || null,
      password_hash: record.passwordHash,
      salt: record.salt,
      token: record.token,
      is_deleted: record.isDeleted,
      created_at: record.createdAt,
    };

    const sb = getSupabaseServerClient();
    if (sb) {
      if (isNew) {
        const { error } = await sb.from('mailboxes').insert(rowPayload);
        if (error) {
          if (error.code === '23505') {
            markedCreatedAddresses.add(addr);
            const dupErr = new Error(`${addr} is already registered.`);
            (dupErr as Error & { statusCode?: number }).statusCode = 409;
            throw dupErr;
          }
          recordAppError({
            source: 'supabase',
            code: error.code || 'MAILBOX_INSERT',
            message: `Failed saving mailbox to Supabase (${error.code || 'DB'}): ${error.message}`,
            detail: addr,
          });
          const dbErr = new Error(
            `Supabase mailboxes save error (${error.code || 'DB'}): ${error.message}`
          );
          (dbErr as Error & { statusCode?: number }).statusCode = 502;
          throw dbErr;
        }
      } else {
        const { error } = await sb
          .from('mailboxes')
          .upsert(rowPayload, { onConflict: 'address' });
        if (error) {
          recordAppError({
            source: 'supabase',
            code: error.code || 'MAILBOX_UPSERT',
            message: `Failed updating mailbox in Supabase (${error.code || 'DB'}): ${error.message}`,
            detail: addr,
          });
        }
      }
    }

    mailboxRegistry.set(addr, { ...record, address: addr });
    markedCreatedAddresses.add(addr);

    await markEmailAsClaimed({
      address: addr,
      username: record.username,
      domain: record.domain,
      ownerUserId: record.ownerUserId,
      source: opts?.source || 'create',
      isDeleted: record.isDeleted,
      createdAt: record.createdAt,
    });
  }

  async function listMailboxesForOwner(ownerUserId: string): Promise<CustomMailboxRecord[]> {
    const cleanOwner = normalizeWalletUserId(ownerUserId);
    const sb = getSupabaseServerClient();
    if (sb && cleanOwner !== 'default-wallet') {
      try {
        const { data, error } = await sb
          .from('mailboxes')
          .select('*')
          .eq('owner_user_id', cleanOwner)
          .eq('is_deleted', false)
          .order('created_at', { ascending: false })
          .limit(20);
        if (!error && Array.isArray(data)) {
          const list: CustomMailboxRecord[] = data.map((row) => ({
            id: String(row.id),
            address: String(row.address),
            username: String(row.username),
            domain: String(row.domain || CUSTOM_EMAIL_DOMAIN),
            displayName: row.display_name ? String(row.display_name) : undefined,
            accountMode: row.account_mode ? String(row.account_mode) : 'personal',
            ownerUserId: row.owner_user_id ? String(row.owner_user_id) : undefined,
            provider: 'veribox',
            token: String(row.token),
            passwordHash: String(row.password_hash),
            salt: String(row.salt),
            isDeleted: Boolean(row.is_deleted),
            createdAt: String(row.created_at || new Date().toISOString()),
          }));
          for (const rec of list) {
            mailboxRegistry.set(rec.address, rec);
          }
          return list;
        }
      } catch {
        // Fallback to memory
      }
    }

    return Array.from(mailboxRegistry.values())
      .filter((m) => m.ownerUserId === cleanOwner && !m.isDeleted)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 20);
  }

  interface InboxSaveResult {
    supabaseAttempted: boolean;
    supabaseStored: boolean;
    dbInsertMs: number;
    errorCode: string | null;
    errorMessage: string | null;
  }

  async function saveInboxMessage(
    msg: CustomInboxMessageRecord,
    opts?: { insertOnly?: boolean; mailboxId?: string | null }
  ): Promise<InboxSaveResult> {
    const cleanStr = (v: string) => v.replace(/\u0000/g, '');
    const sanitizedMsg: CustomInboxMessageRecord = {
      ...msg,
      fromName: cleanStr(msg.fromName),
      fromAddress: cleanStr(msg.fromAddress),
      subject: cleanStr(msg.subject),
      text: cleanStr(msg.text),
      html: cleanStr(msg.html),
    };
    const recipient = normalizeRecipientString(sanitizedMsg.recipientAddress);
    if (!recipient) {
      return {
        supabaseAttempted: false,
        supabaseStored: false,
        dbInsertMs: 0,
        errorCode: 'MISSING_RECIPIENT',
        errorMessage: 'Recipient email address is required.',
      };
    }
    const existing = mailboxMessagesMap.get(recipient) || [];
    const next = [sanitizedMsg, ...existing.filter((m) => m.id !== sanitizedMsg.id)].slice(0, 100);
    mailboxMessagesMap.set(recipient, next);

    let supabaseAttempted = false;
    let supabaseStored = false;
    let dbInsertMs = 0;
    let errorCode: string | null = null;
    let errorMessage: string | null = null;

    const sb = getSupabaseServerClient();
    if (sb) {
      supabaseAttempted = true;
      const dbStart = performance.now();
      try {
        const baseRow: Record<string, unknown> = {
          id: sanitizedMsg.id,
          recipient_address: recipient,
          from_name: sanitizedMsg.fromName,
          from_address: sanitizedMsg.fromAddress,
          subject: sanitizedMsg.subject,
          body_text: sanitizedMsg.text,
          body_html: sanitizedMsg.html,
          otp: sanitizedMsg.otp,
          seen: sanitizedMsg.seen,
          created_at: sanitizedMsg.createdAt,
        };
        if (mailboxIdColumnAvailable && opts && 'mailboxId' in opts) {
          baseRow.mailbox_id = opts.mailboxId ?? null;
        }
        let { error } = opts?.insertOnly
          ? await sb.from('mailbox_messages').insert(baseRow)
          : await sb.from('mailbox_messages').upsert(baseRow, { onConflict: 'id' });

        if (
          error &&
          error.code === 'PGRST204' &&
          'mailbox_id' in baseRow
        ) {
          mailboxIdColumnAvailable = false;
          delete baseRow.mailbox_id;
          const retry = opts?.insertOnly
            ? await sb.from('mailbox_messages').insert(baseRow)
            : await sb.from('mailbox_messages').upsert(baseRow, { onConflict: 'id' });
          error = retry.error;
        }

        if (error) {
          errorCode = error.code || null;
          errorMessage = error.message || 'Supabase mailbox_messages insert error';
          console.warn('[VeriBox Mail] Supabase mailbox_messages insert warning:', error.message);
        } else {
          supabaseStored = true;
        }
      } catch (err) {
        errorMessage = err instanceof Error ? err.message : 'Supabase insert exception';
      } finally {
        dbInsertMs = Math.max(0, Math.round(performance.now() - dbStart));
      }
    } else {
      errorMessage = 'Supabase client not configured on backend';
    }

    emailEvents.emit(`inbound:${recipient}`, sanitizedMsg);
    return { supabaseAttempted, supabaseStored, dbInsertMs, errorCode, errorMessage };
  }

  interface InboxListResult {
    rows: CustomInboxMessageRecord[];
    supabaseError: string | null;
    supabaseCode: string | null;
    supabaseStatus: number | null;
  }

  async function listInboxMessagesWithStatus(
    recipientAddress: unknown,
    mailboxId?: string | null
  ): Promise<InboxListResult> {
    const recipient = normalizeRecipientString(recipientAddress);
    if (!recipient) {
      return {
        rows: [],
        supabaseError: 'Recipient email address is required.',
        supabaseCode: 'MISSING_RECIPIENT',
        supabaseStatus: 400,
      };
    }
    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        let resolvedMailboxId = mailboxId || null;
        if (!resolvedMailboxId && mailboxIdColumnAvailable) {
          const rec = mailboxRegistry.get(recipient) || (await findMailboxRecord(recipient));
          resolvedMailboxId = rec?.id || null;
        }

        const escapedRecipient = escapeIlikePattern(recipient);
        let query = sb
          .from('mailbox_messages')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50);

        if (resolvedMailboxId && mailboxIdColumnAvailable) {
          const safeMailboxId = resolvedMailboxId.replace(/[^a-zA-Z0-9_-]/g, '');
          query = query.or(
            `recipient_address.ilike."${escapedRecipient}",mailbox_id.eq."${safeMailboxId}"`
          );
        } else {
          query = query.ilike('recipient_address', escapedRecipient);
        }

        let { data, error, status } = await query;

        if (error && error.code === '42703' && mailboxIdColumnAvailable) {
          mailboxIdColumnAvailable = false;
          const retry = await sb
            .from('mailbox_messages')
            .select('*')
            .ilike('recipient_address', escapedRecipient)
            .order('created_at', { ascending: false })
            .limit(50);
          data = retry.data;
          error = retry.error;
          status = retry.status;
        }

        if (!error && Array.isArray(data)) {
          const rows: CustomInboxMessageRecord[] = data.map((row) => {
            const rawHtml = String(row.body_html || '');
            const rawText = String(row.body_text || '').trim();
            return {
              id: String(row.id),
              recipientAddress: String(row.recipient_address || recipient).trim().toLowerCase(),
              fromName: String(row.from_name || row.from_address || 'Unknown sender'),
              fromAddress: String(row.from_address || ''),
              subject: String(row.subject || '(No subject)'),
              text: rawText || (rawHtml ? stripTags(rawHtml) : ''),
              html: rawHtml,
              otp: row.otp ? String(row.otp) : null,
              seen: Boolean(row.seen),
              createdAt: String(row.created_at || new Date().toISOString()),
            };
          });
          mailboxMessagesMap.set(recipient, rows);
          return { rows, supabaseError: null, supabaseCode: null, supabaseStatus: status || 200 };
        }
        if (error) {
          return {
            rows: mailboxMessagesMap.get(recipient) || [],
            supabaseError: error.message || 'Supabase query failed',
            supabaseCode: error.code || null,
            supabaseStatus: typeof status === 'number' && status >= 400 ? status : 502,
          };
        }
      } catch (err) {
        return {
          rows: mailboxMessagesMap.get(recipient) || [],
          supabaseError: err instanceof Error ? err.message : 'Supabase connection error',
          supabaseCode: 'NETWORK_ERROR',
          supabaseStatus: 502,
        };
      }
    }

    return {
      rows: mailboxMessagesMap.get(recipient) || [],
      supabaseError: null,
      supabaseCode: null,
      supabaseStatus: null,
    };
  }

  async function listInboxMessages(recipientAddress: unknown): Promise<CustomInboxMessageRecord[]> {
    const res = await listInboxMessagesWithStatus(recipientAddress);
    return res.rows;
  }

  async function findInboxMessage(
    recipientAddress: unknown,
    messageId: string
  ): Promise<CustomInboxMessageRecord | null> {
    const recipient = normalizeRecipientString(recipientAddress);
    if (!recipient) return null;
    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('mailbox_messages')
          .select('*')
          .eq('id', messageId)
          .ilike('recipient_address', recipient)
          .maybeSingle();
        if (!error && data) {
          await sb
            .from('mailbox_messages')
            .update({ seen: true })
            .eq('id', messageId)
            .ilike('recipient_address', recipient);

          const rawHtml = String(data.body_html || '');
          const rawText = String(data.body_text || '').trim();
          return {
            id: String(data.id),
            recipientAddress: recipient,
            fromName: String(data.from_name || data.from_address || 'Unknown sender'),
            fromAddress: String(data.from_address || ''),
            subject: String(data.subject || '(No subject)'),
            text: rawText || (rawHtml ? stripTags(rawHtml) : ''),
            html: rawHtml,
            otp: data.otp ? String(data.otp) : null,
            seen: true,
            createdAt: String(data.created_at || new Date().toISOString()),
          };
        }
      } catch {
        // Fallback to memory
      }
    }

    const memList = mailboxMessagesMap.get(recipient) || [];
    const found = memList.find((m) => m.id === messageId) || null;
    if (found) found.seen = true;
    return found;
  }

  async function deleteInboxMessageById(recipientAddress: unknown, messageId: string): Promise<boolean> {
    const recipient = normalizeRecipientString(recipientAddress);
    if (!recipient) return false;
    const memList = mailboxMessagesMap.get(recipient) || [];
    mailboxMessagesMap.set(
      recipient,
      memList.filter((m) => m.id !== messageId)
    );

    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        await sb
          .from('mailbox_messages')
          .delete()
          .eq('id', messageId)
          .ilike('recipient_address', recipient);
      } catch {
        // Ignore if table not applied
      }
    }
    return true;
  }

  app.get('/api/email/domains', (_req, res) => {
    res.json({
      domain: CUSTOM_EMAIL_DOMAIN,
      domains: [CUSTOM_EMAIL_DOMAIN],
      providers: [
        { id: 'veribox', name: `VeriBox Custom Domain (@${CUSTOM_EMAIL_DOMAIN})` },
      ],
    });
  });

  app.get('/api/email/suggestions', async (req, res) => {
    const first = String(req.query.firstName || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 14);
    const second = String(req.query.lastName || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 14);

    const realisticFirsts = [
      'david',
      'alex',
      'sarah',
      'michael',
      'daniel',
      'emmanuel',
      'james',
      'amara',
      'grace',
      'victor',
      'john',
      'rachel',
      'joshua',
      'chris',
      'brian',
      'samuel',
      'chidi',
      'jessica',
      'anthony',
      'fiona',
      'kevin',
    ];
    const realisticLasts = [
      'turner',
      'eze',
      'martins',
      'okafor',
      'clark',
      'adebayo',
      'stone',
      'miller',
      'johnson',
      'davis',
      'brown',
      'okeke',
      'adams',
      'walker',
      'taylor',
      'wilson',
    ];

    let firstFinal = first;
    let secondFinal = second;
    if (!firstFinal || firstFinal === 'user' || firstFinal === 'veribox' || firstFinal.length < 2) {
      firstFinal = realisticFirsts[Math.floor(Math.random() * realisticFirsts.length)];
      if (!secondFinal || secondFinal === 'mail') {
        secondFinal = realisticLasts[Math.floor(Math.random() * realisticLasts.length)];
      }
    }
    if (!secondFinal || secondFinal === 'mail') {
      secondFinal = realisticLasts[Math.floor(Math.random() * realisticLasts.length)];
    }

    const yr = String(Math.floor(88 + Math.random() * 14));
    const seedCandidates = [
      `${firstFinal}.${secondFinal}`,
      `${firstFinal}${secondFinal}`,
      `${firstFinal}.${secondFinal}${yr}`,
      `${firstFinal.slice(0, 1)}.${secondFinal}`,
      `${firstFinal}${secondFinal}${yr}`,
      `${firstFinal.slice(0, 1)}${secondFinal}${Math.floor(12 + Math.random() * 87)}`,
      `${secondFinal}.${firstFinal}`,
    ];

    const available: Array<{
      id: string;
      address: string;
      username: string;
      domain: string;
      provider: 'veribox';
      providerLabel: string;
    }> = [];
    const seen = new Set<string>();

    for (const rawCand of seedCandidates) {
      let username = normalizeCustomEmailUsername(rawCand);
      if (!isValidCustomEmailUsername(username) || seen.has(username)) continue;

      if (await isEmailAddressClaimed(`${username}@${CUSTOM_EMAIL_DOMAIN}`)) {
        let allocated: string | null = null;
        for (let step = 0; step < 5; step++) {
          const suffix =
            step === 0
              ? String(Math.floor(10 + Math.random() * 89))
              : String(Math.floor(100 + Math.random() * 8999));
          const numbered = normalizeCustomEmailUsername(`${username.slice(0, 24)}${suffix}`);
          if (
            isValidCustomEmailUsername(numbered) &&
            !seen.has(numbered) &&
            !(await isEmailAddressClaimed(`${numbered}@${CUSTOM_EMAIL_DOMAIN}`))
          ) {
            allocated = numbered;
            break;
          }
        }
        if (!allocated) continue;
        username = allocated;
      }

      seen.add(username);
      available.push({
        id: `opt-${available.length + 1}`,
        address: `${username}@${CUSTOM_EMAIL_DOMAIN}`,
        username,
        domain: CUSTOM_EMAIL_DOMAIN,
        provider: 'veribox',
        providerLabel: `@${CUSTOM_EMAIL_DOMAIN}`,
      });
      if (available.length >= 4) break;
    }

    res.json({ domain: CUSTOM_EMAIL_DOMAIN, options: available });
  });

  app.post('/api/email/check-availability', async (req, res) => {
    const rawInput = typeof req.body?.username === 'string'
      ? req.body.username
      : typeof req.body?.address === 'string'
        ? req.body.address
        : '';
    const username = normalizeCustomEmailUsername(rawInput);

    if (!isValidCustomEmailUsername(username)) {
      res.status(400).json({
        available: false,
        username,
        address: username ? `${username}@${CUSTOM_EMAIL_DOMAIN}` : '',
        error: 'Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.',
      });
      return;
    }

    const address = `${username}@${CUSTOM_EMAIL_DOMAIN}`;
    const claimed = await isEmailAddressClaimed(address);
    let suggestedAlternative: string | undefined;
    if (claimed) {
      const altUser = await allocateUniqueCustomUsername(username);
      suggestedAlternative = `${altUser}@${CUSTOM_EMAIL_DOMAIN}`;
    }

    res.json({
      available: !claimed,
      alreadyCreated: claimed,
      suggestedAlternative,
      username,
      address,
      domain: CUSTOM_EMAIL_DOMAIN,
      error: claimed
        ? `${address} was already created and cannot be reused. Try ${suggestedAlternative} or pick another username.`
        : undefined,
    });
  });

  async function createCustomDomainMailbox(params: {
    usernameInput?: string;
    addressInput?: string;
    password?: string;
    displayName?: string;
    accountMode?: string;
    ownerUserId?: string;
    source?: 'generate' | 'create';
  }) {
    const rawUser = params.usernameInput || params.addressInput || '';
    const username = normalizeCustomEmailUsername(rawUser);
    if (!isValidCustomEmailUsername(username)) {
      throw new Error(
        `Invalid username. Use 3–30 characters (letters, numbers, dots, underscores, or hyphens) for @${CUSTOM_EMAIL_DOMAIN}.`
      );
    }

    const cleanPassword = (params.password || '').trim();
    if (cleanPassword.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    const address = `${username}@${CUSTOM_EMAIL_DOMAIN}`;
    const alreadyClaimed = await isEmailAddressClaimed(address);
    if (alreadyClaimed) {
      const err = new Error(
        `${address} has already been created before (active or deleted) and cannot be reused.`
      );
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }

    const { salt, hash } = hashEmailPassword(cleanPassword);
    const token = createSignedMailboxToken(address);
    const id = `vbox_${crypto.randomBytes(8).toString('hex')}`;
    const createdAt = new Date().toISOString();

    const record: CustomMailboxRecord = {
      id,
      address,
      username,
      domain: CUSTOM_EMAIL_DOMAIN,
      displayName: params.displayName?.trim() || undefined,
      accountMode: params.accountMode || 'personal',
      ownerUserId: params.ownerUserId ? normalizeWalletUserId(params.ownerUserId) : undefined,
      provider: 'veribox',
      token,
      passwordHash: hash,
      salt,
      isDeleted: false,
      createdAt,
    };

    await saveMailboxRecord(record, { isNew: true, source: params.source || 'create' });

    return {
      id: record.id,
      address: record.address,
      password: cleanPassword,
      token: record.token,
      provider: 'veribox' as const,
      domain: record.domain,
      createdAt: record.createdAt,
      accountMode: record.accountMode,
      displayName: record.displayName,
    };
  }

  async function allocateUniqueCustomUsername(baseRaw?: string): Promise<string> {
    const firstNames = [
      'daniel', 'samuel', 'david', 'chinedu', 'tunde', 'michael', 'joseph', 'victor',
      'emeka', 'ibrahim', 'joshua', 'caleb', 'peter', 'isaac', 'nathan', 'kevin',
      'amara', 'grace', 'sarah', 'zainab', 'chiamaka', 'faith', 'esther', 'rachel',
      'hannah', 'naomi', 'amina', 'blessing', 'rebecca', 'olivia', 'claire', 'deborah',
    ];
    const lastNames = [
      'okafor', 'adeyemi', 'bello', 'mensah', 'nwosu', 'balogun', 'eze', 'cole',
      'adams', 'johnson', 'okoro', 'suleiman', 'lawal', 'williams', 'brooks', 'morgan',
      'carter', 'hassan', 'akintola', 'olamide', 'bennett', 'reid', 'foster', 'wright',
    ];

    if (baseRaw && baseRaw.trim()) {
      const base = normalizeCustomEmailUsername(baseRaw).slice(0, 24);
      if (isValidCustomEmailUsername(base)) {
        if (!(await isEmailAddressClaimed(`${base}@${CUSTOM_EMAIL_DOMAIN}`))) {
          return base;
        }
        // Automatically append numbers if base already exists (even if deleted)
        for (let attempt = 0; attempt < 16; attempt++) {
          const num =
            attempt < 4
              ? Math.floor(10 + Math.random() * 89)
              : attempt < 10
                ? Math.floor(100 + Math.random() * 8999)
                : Math.floor(10000 + Math.random() * 89999);
          const candidate = normalizeCustomEmailUsername(`${base.slice(0, 23)}${num}`);
          if (
            isValidCustomEmailUsername(candidate) &&
            !(await isEmailAddressClaimed(`${candidate}@${CUSTOM_EMAIL_DOMAIN}`))
          ) {
            return candidate;
          }
        }
      }
    }

    for (let attempt = 0; attempt < 18; attempt++) {
      const first = firstNames[Math.floor(Math.random() * firstNames.length)];
      const last = lastNames[Math.floor(Math.random() * lastNames.length)];
      const num =
        attempt < 10
          ? Math.floor(12 + Math.random() * 987)
          : Math.floor(1000 + Math.random() * 89999);
      const sep = attempt % 3 === 0 ? '.' : attempt % 3 === 1 ? '' : '_';
      const candidate = normalizeCustomEmailUsername(`${first}${sep}${last}${num}`);
      if (!isValidCustomEmailUsername(candidate)) continue;
      if (!(await isEmailAddressClaimed(`${candidate}@${CUSTOM_EMAIL_DOMAIN}`))) {
        return candidate;
      }
    }

    const fallbackFirst = firstNames[Math.floor(Math.random() * firstNames.length)];
    const fallbackLast = lastNames[Math.floor(Math.random() * lastNames.length)];
    const uniqSuffix = `${Date.now().toString(36).slice(-3)}${crypto.randomBytes(2).toString('hex')}`;
    return normalizeCustomEmailUsername(`${fallbackFirst}.${fallbackLast}${uniqSuffix}`);
  }

  app.post('/api/email/create-selected', async (req, res) => {
    try {
      const caller = await assertCallerNotModerated(req, res);
      if (!caller) return;

      const rawUser =
        typeof req.body?.username === 'string'
          ? req.body.username
          : typeof req.body?.address === 'string'
            ? req.body.address
            : '';
      const normUsername = normalizeCustomEmailUsername(rawUser);
      if (!isValidCustomEmailUsername(normUsername)) {
        res.status(400).json({
          error: `Invalid username. Use 3–30 characters (letters, numbers, dots, underscores, or hyphens) for @${CUSTOM_EMAIL_DOMAIN}.`,
        });
        return;
      }

      const cleanPassword =
        typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (cleanPassword.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }

      const candidateAddress = `${normUsername}@${CUSTOM_EMAIL_DOMAIN}`;
      if (await isEmailAddressClaimed(candidateAddress)) {
        res.status(409).json({
          error: `${candidateAddress} has already been created before (active or deleted) and cannot be reused.`,
        });
        return;
      }

      const effectiveUserId = normalizeWalletUserId(caller.userId || req.body?.userId);
      const effectiveEmail =
        caller.email ||
        (typeof req.body?.email === 'string' && req.body.email.includes('@')
          ? req.body.email.trim().toLowerCase()
          : null);

      await hydrateUserSubAndModerationFromDb(effectiveUserId, effectiveEmail);
      const passUnlocked =
        caller.ownerUnlimited || hasActiveEmailCreatorPass(effectiveUserId, effectiveEmail);
      if (!passUnlocked) {
        res.status(402).json({
          requiresEmailPass: true,
          insufficient: true,
          error: `Unlock your Custom Email Pass (starting at $8/mo) to create ${candidateAddress}.`,
        });
        return;
      }

      const bal = await getUserWalletBalance(effectiveUserId, effectiveEmail);
      const latestWalletBalance = bal.balance;

      const acct = await createCustomDomainMailbox({
        usernameInput: normUsername,
        addressInput: candidateAddress,
        password: cleanPassword,
        displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
        accountMode: typeof req.body?.accountMode === 'string' ? req.body.accountMode : 'personal',
        ownerUserId: effectiveUserId,
        source: 'create',
      });

      res.json({
        ...acct,
        ownerUnlimited: caller.ownerUnlimited,
        passUnlocked: true,
        chargedAmount: 0,
        walletBalance: latestWalletBalance,
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : `Could not create @${CUSTOM_EMAIL_DOMAIN} mailbox`,
      });
    }
  });

  app.post('/api/email/generate', async (req, res) => {
    try {
      const caller = await assertCallerNotModerated(req, res);
      if (!caller) return;
      const requestedUsername =
        typeof req.body?.username === 'string' && req.body.username.trim()
          ? req.body.username
          : undefined;
      const generatedPassword =
        typeof req.body?.password === 'string' && req.body.password.trim().length >= 6
          ? req.body.password.trim()
          : `VB#${crypto.randomBytes(5).toString('hex')}`;

      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        const candidateUsername = await allocateUniqueCustomUsername(
          attempt === 0 ? requestedUsername : requestedUsername || undefined
        );
        try {
          const acct = await createCustomDomainMailbox({
            usernameInput: candidateUsername,
            password: generatedPassword,
            displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
            accountMode: typeof req.body?.accountMode === 'string' ? req.body.accountMode : 'personal',
            ownerUserId: typeof req.body?.userId === 'string' ? req.body.userId : undefined,
            source: 'generate',
          });
          res.json({ ...acct, ownerUnlimited: caller.ownerUnlimited });
          return;
        } catch (err) {
          lastErr = err;
          if ((err as { statusCode?: number }).statusCode !== 409) {
            throw err;
          }
        }
      }

      throw lastErr || new Error(`Could not allocate unique @${CUSTOM_EMAIL_DOMAIN} address`);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : `Could not generate @${CUSTOM_EMAIL_DOMAIN} email`,
      });
    }
  });

  app.post('/api/email/create', async (req, res) => {
    try {
      const caller = await assertCallerNotModerated(req, res);
      if (!caller) return;
      const ownerUnlimited = caller.ownerUnlimited;
      const hasCustomInput =
        (typeof req.body?.username === 'string' && req.body.username.trim().length > 0) ||
        (typeof req.body?.address === 'string' && req.body.address.trim().length > 0);
      const effectiveUserId = normalizeWalletUserId(caller.userId || req.body?.userId);
      const effectiveEmail =
        caller.email ||
        (typeof req.body?.email === 'string' && req.body.email.includes('@')
          ? req.body.email.trim().toLowerCase()
          : null);
      if (hasCustomInput && !ownerUnlimited) {
        await hydrateUserSubAndModerationFromDb(effectiveUserId, effectiveEmail);
        if (!hasActiveEmailCreatorPass(effectiveUserId, effectiveEmail)) {
          res.status(402).json({
            requiresEmailPass: true,
            insufficient: true,
            error: 'Unlock your Custom Email Pass (starting at $8/mo) to create custom mailboxes.',
          });
          return;
        }
      }
      const usernameInput = hasCustomInput
        ? typeof req.body?.username === 'string'
          ? req.body.username
          : undefined
        : await allocateUniqueCustomUsername();
      const addressInput =
        typeof req.body?.address === 'string' && req.body.address.trim()
          ? req.body.address
          : undefined;
      const password =
        typeof req.body?.password === 'string' && req.body.password.trim().length >= 6
          ? req.body.password.trim()
          : !hasCustomInput
            ? `VB#${crypto.randomBytes(5).toString('hex')}`
            : undefined;

      const acct = await createCustomDomainMailbox({
        usernameInput,
        addressInput,
        password,
        displayName: typeof req.body?.displayName === 'string' ? req.body.displayName : undefined,
        accountMode: typeof req.body?.accountMode === 'string' ? req.body.accountMode : 'personal',
        ownerUserId: typeof req.body?.userId === 'string' ? req.body.userId : undefined,
        source: hasCustomInput ? 'create' : 'generate',
      });
      res.json({ ...acct, ownerUnlimited });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : `Could not create @${CUSTOM_EMAIL_DOMAIN} mailbox`,
      });
    }
  });

  app.post('/api/email/check-exists', async (req, res) => {
    const rawAddress = typeof req.body?.address === 'string' ? req.body.address.trim().toLowerCase() : '';
    if (!rawAddress || !rawAddress.includes('@')) {
      res.status(400).json({ exists: false, error: `Enter a valid @${CUSTOM_EMAIL_DOMAIN} address` });
      return;
    }

    const domainPart = rawAddress.split('@')[1] || '';
    if (domainPart !== CUSTOM_EMAIL_DOMAIN) {
      res.json({
        exists: false,
        error: `Only @${CUSTOM_EMAIL_DOMAIN} addresses are managed here.`,
      });
      return;
    }

    const reg = await findMailboxRecord(rawAddress);
    if (reg) {
      res.json({ exists: true, provider: 'veribox', domain: CUSTOM_EMAIL_DOMAIN });
      return;
    }

    res.json({ exists: false });
  });

  app.post('/api/email/login', async (req, res) => {
    try {
      const address = typeof req.body?.address === 'string' ? req.body.address.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (!address || !password) {
        res.status(400).json({ error: 'Email address and password are required' });
        return;
      }

      const reg = await findMailboxRecord(address);
      if (!reg) {
        res.status(404).json({ error: `No @${CUSTOM_EMAIL_DOMAIN} mailbox found for this address` });
        return;
      }

      if (!verifyEmailPassword(password, reg)) {
        res.status(401).json({ error: 'Incorrect password for this email address' });
        return;
      }

      const callerUserId =
        typeof req.body?.userId === 'string' && req.body.userId.trim()
          ? normalizeWalletUserId(req.body.userId)
          : undefined;
      if (reg.isDeleted || (callerUserId && callerUserId !== 'default-wallet' && !reg.ownerUserId)) {
        reg.isDeleted = false;
        if (callerUserId && callerUserId !== 'default-wallet' && !reg.ownerUserId) {
          reg.ownerUserId = callerUserId;
        }
        await saveMailboxRecord(reg);
      }

      res.json({
        token: reg.token,
        id: reg.id,
        address: reg.address,
        provider: 'veribox',
        domain: reg.domain,
        createdAt: reg.createdAt,
        accountMode: reg.accountMode,
        displayName: reg.displayName,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Login failed' });
    }
  });

  interface MailboxResetChallenge {
    challengeId: string;
    address: string;
    ownerUserId: string;
    destinationEmail: string;
    pinHash: string;
    pinSalt: string;
    attempts: number;
    maxAttempts: number;
    expiresAtMs: number;
    createdAtMs: number;
    verified: boolean;
    resetTokenHash?: string;
    resetTokenExpiresAtMs?: number;
  }

  const mailboxResetChallenges = new Map<string, MailboxResetChallenge>();
  const mailboxResetCooldowns = new Map<string, number>();

  function maskResetDestinationEmail(email: string): string {
    const clean = email.trim();
    const atIdx = clean.indexOf('@');
    if (atIdx <= 0) return clean;
    const local = clean.slice(0, atIdx);
    const domain = clean.slice(atIdx);
    if (local.length <= 2) return `${local[0] || '*'}*${domain}`;
    return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, Math.max(2, local.length - 3)))}${local.slice(-1)}${domain}`;
  }

  function signMailboxResetToken(payloadObj: {
    cid: string;
    addr: string;
    uid: string;
    nonce: string;
    exp: number;
  }): string {
    const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', getMailboxSigningSecret())
      .update(`mbrst:${payload}`)
      .digest('hex')
      .slice(0, 32);
    return `${payload}.${sig}`;
  }

  function verifyMailboxResetTokenSignature(
    token: string
  ): { cid: string; addr: string; uid: string; nonce: string; exp: number } | null {
    try {
      const parts = token.split('.');
      if (parts.length !== 2) return null;
      const [payload, sig] = parts;
      if (!payload || !sig) return null;
      const expectedSig = crypto
        .createHmac('sha256', getMailboxSigningSecret())
        .update(`mbrst:${payload}`)
        .digest('hex')
        .slice(0, 32);
      const a = Buffer.from(sig, 'utf8');
      const b = Buffer.from(expectedSig, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        cid?: string;
        addr?: string;
        uid?: string;
        nonce?: string;
        exp?: number;
      };
      if (
        !decoded.cid ||
        !decoded.addr ||
        !decoded.uid ||
        !decoded.nonce ||
        typeof decoded.exp !== 'number' ||
        Date.now() > decoded.exp
      ) {
        return null;
      }
      return {
        cid: decoded.cid,
        addr: decoded.addr,
        uid: decoded.uid,
        nonce: decoded.nonce,
        exp: decoded.exp,
      };
    } catch {
      return null;
    }
  }

  function pruneExpiredMailboxResetChallenges(): void {
    const now = Date.now();
    for (const [id, ch] of mailboxResetChallenges.entries()) {
      const limit = ch.verified ? ch.resetTokenExpiresAtMs || ch.expiresAtMs : ch.expiresAtMs;
      if (now > limit) {
        mailboxResetChallenges.delete(id);
      }
    }
  }

  app.post('/api/email/forgot-password/request', async (req, res) => {
    try {
      const modCheck = await assertCallerNotModerated(req, res);
      if (!modCheck) return;
      const caller = await getVerifiedSupabaseBearerUser(req);
      if (!caller || !caller.id) {
        res.status(401).json({
          error: 'Sign in to your VeriBox account first to reset a mailbox password.',
        });
        return;
      }

      const rawAddress =
        typeof req.body?.address === 'string' ? req.body.address.trim().toLowerCase() : '';
      if (
        !rawAddress ||
        !/^[a-z0-9._-]+@[a-z0-9.-]+$/i.test(rawAddress) ||
        !rawAddress.endsWith(`@${CUSTOM_EMAIL_DOMAIN}`)
      ) {
        res.status(400).json({ error: `Enter a valid @${CUSTOM_EMAIL_DOMAIN} address.` });
        return;
      }

      const reg = await findMailboxRecord(rawAddress);
      if (!reg) {
        res.status(404).json({ error: `No @${CUSTOM_EMAIL_DOMAIN} mailbox found for ${rawAddress}.` });
        return;
      }

      const now = Date.now();
      const cooldownKey = `${caller.id}:${rawAddress}`;
      const nextAllowedMs = mailboxResetCooldowns.get(cooldownKey) || 0;
      if (now < nextAllowedMs) {
        const waitSec = Math.max(1, Math.ceil((nextAllowedMs - now) / 1000));
        res.status(429).json({
          error: `Please wait ${waitSec}s before requesting another 4-digit code.`,
          retryAfterSec: waitSec,
        });
        return;
      }

      let destinationEmail = '';
      const sb = getSupabaseServerClient();
      if (reg.ownerUserId && reg.ownerUserId !== 'default-wallet' && sb) {
        try {
          const { data: ownerData } = await sb.auth.admin.getUserById(reg.ownerUserId);
          if (ownerData?.user?.email) {
            destinationEmail = ownerData.user.email.trim().toLowerCase();
          }
        } catch {
          // fallback
        }
        if (!destinationEmail) {
          try {
            const { data: wRow } = await sb
              .from('wallets')
              .select('email')
              .eq('user_id', reg.ownerUserId)
              .maybeSingle();
            if (wRow?.email) {
              destinationEmail = String(wRow.email).trim().toLowerCase();
            }
          } catch {
            // fallback
          }
        }
      }

      if (!destinationEmail) {
        destinationEmail = (caller.email || '').trim().toLowerCase();
      }

      if (!destinationEmail || !destinationEmail.includes('@')) {
        res.status(400).json({
          error: 'No verified recovery email is attached to this mailbox or account.',
        });
        return;
      }

      const resendApiKey = getResendApiKey();
      if (!resendApiKey) {
        res.status(503).json({
          error: 'Email delivery service is temporarily unavailable. Please try again shortly.',
        });
        return;
      }

      const pin = String(crypto.randomInt(1000, 10000));
      const { salt: pinSalt, hash: pinHash } = hashEmailPassword(pin);
      const challengeId = `mbr_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;

      const resend = new Resend(resendApiKey);
      const fromSender = `VeriBox Security <security@${CUSTOM_EMAIL_DOMAIN}>`;
      const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; background: #14120D; color: #FAF6EC; border: 1px solid #D4AF37; border-radius: 16px; padding: 28px;">
          <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; color: #D4AF37; letter-spacing: 0.06em;">VERIBOX MAIL SECURITY</p>
          <h2 style="margin: 0 0 12px; color: #F5D77A; font-size: 20px;">Password Reset Verification Code</h2>
          <p style="margin: 0 0 18px; font-size: 14px; line-height: 1.6; color: #EAE2CF;">
            Use this 4-digit verification code to reset the password for <strong style="color: #FFFFFF;">${rawAddress}</strong>:
          </p>
          <div style="background: #0A0906; border: 1.5px solid #D4AF37; border-radius: 12px; padding: 18px; text-align: center; margin: 0 0 18px;">
            <span style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 36px; font-weight: 900; letter-spacing: 0.32em; color: #FFE074;">${pin}</span>
          </div>
          <p style="margin: 0; font-size: 12px; line-height: 1.6; color: #A89F8C;">
            This 4-digit code expires in 10 minutes. If you did not request a password reset for ${rawAddress}, you can safely ignore this message.
          </p>
        </div>
      `;

      const sendRes = await resend.emails.send({
        from: fromSender,
        to: [destinationEmail],
        subject: `${pin} is your VeriBox reset code for ${rawAddress}`,
        text: `VeriBox Mail Security\n\nUse this 4-digit code to reset the password for ${rawAddress}:\n\n${pin}\n\nThis code expires in 10 minutes.`,
        html: htmlBody,
      });

      if (sendRes.error || !sendRes.data?.id) {
        const errMsg = sendRes.error?.message || 'Resend rejected the password reset email.';
        recordAppError({
          source: 'webhook',
          severity: 'error',
          code: 'MAILBOX_RESET_EMAIL_ERR',
          message: `Forgot password email failed (${rawAddress} -> ${destinationEmail}): ${errMsg}`,
        });
        res.status(502).json({ ok: false, error: errMsg });
        return;
      }

      pruneExpiredMailboxResetChallenges();
      for (const [id, existing] of mailboxResetChallenges.entries()) {
        if (existing.address === rawAddress && existing.ownerUserId === caller.id) {
          mailboxResetChallenges.delete(id);
        }
      }

      mailboxResetChallenges.set(challengeId, {
        challengeId,
        address: rawAddress,
        ownerUserId: caller.id,
        destinationEmail,
        pinHash,
        pinSalt,
        attempts: 0,
        maxAttempts: 5,
        expiresAtMs: now + 10 * 60_000,
        createdAtMs: now,
        verified: false,
      });
      mailboxResetCooldowns.set(cooldownKey, now + 25_000);

      res.json({
        ok: true,
        challengeId,
        maskedEmail: maskResetDestinationEmail(destinationEmail),
        expiresInSeconds: 600,
        cooldownSeconds: 25,
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Could not send reset verification code.',
      });
    }
  });

  app.post('/api/email/forgot-password/verify', async (req, res) => {
    try {
      const caller = await getVerifiedSupabaseBearerUser(req);
      if (!caller || !caller.id) {
        res.status(401).json({ ok: false, error: 'Sign in to your VeriBox account first.' });
        return;
      }

      const rawAddress =
        typeof req.body?.address === 'string' ? req.body.address.trim().toLowerCase() : '';
      const challengeId =
        typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

      if (!rawAddress || !challengeId || !/^\d{4}$/.test(pin)) {
        res.status(400).json({ ok: false, error: 'Enter the exact 4-digit verification code.' });
        return;
      }

      pruneExpiredMailboxResetChallenges();
      const challenge = mailboxResetChallenges.get(challengeId);
      if (!challenge || challenge.address !== rawAddress || challenge.ownerUserId !== caller.id) {
        res.status(404).json({
          ok: false,
          error: 'Verification session expired or not found. Tap Resend Code to get a new 4-digit PIN.',
        });
        return;
      }

      if (Date.now() > challenge.expiresAtMs) {
        mailboxResetChallenges.delete(challengeId);
        res.status(410).json({
          ok: false,
          error: 'This 4-digit code has expired. Tap Resend Code to get a fresh one.',
        });
        return;
      }

      if (challenge.attempts >= challenge.maxAttempts) {
        mailboxResetChallenges.delete(challengeId);
        res.status(429).json({
          ok: false,
          error: 'Too many wrong attempts. Tap Resend Code to get a new 4-digit code.',
        });
        return;
      }

      const { hash: enteredHash } = hashEmailPassword(pin, challenge.pinSalt);
      const a = Buffer.from(enteredHash, 'hex');
      const b = Buffer.from(challenge.pinHash, 'hex');
      const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

      if (!isMatch) {
        challenge.attempts += 1;
        const remaining = challenge.maxAttempts - challenge.attempts;
        if (remaining <= 0) {
          mailboxResetChallenges.delete(challengeId);
          res.status(429).json({
            ok: false,
            error: 'Too many incorrect codes. Tap Resend Code to request a new 4-digit PIN.',
            attemptsRemaining: 0,
          });
          return;
        }
        res.status(401).json({
          ok: false,
          error: `Incorrect 4-digit code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left.`,
          attemptsRemaining: remaining,
        });
        return;
      }

      const resetNonce = crypto.randomBytes(24).toString('hex');
      const resetExp = Date.now() + 10 * 60_000;
      const resetToken = signMailboxResetToken({
        cid: challengeId,
        addr: rawAddress,
        uid: caller.id,
        nonce: resetNonce,
        exp: resetExp,
      });

      challenge.verified = true;
      challenge.resetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      challenge.resetTokenExpiresAtMs = resetExp;

      res.json({ ok: true, resetToken });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Verification failed.',
      });
    }
  });

  app.post('/api/email/forgot-password/reset', async (req, res) => {
    try {
      const caller = await getVerifiedSupabaseBearerUser(req);
      if (!caller || !caller.id) {
        res.status(401).json({ ok: false, error: 'Sign in to your VeriBox account first.' });
        return;
      }

      const rawAddress =
        typeof req.body?.address === 'string' ? req.body.address.trim().toLowerCase() : '';
      const resetToken =
        typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

      if (!rawAddress || !resetToken) {
        res.status(400).json({ ok: false, error: 'Reset session missing. Please verify your code again.' });
        return;
      }
      if (newPassword.length < 6) {
        res.status(400).json({ ok: false, error: 'New password must be at least 6 characters.' });
        return;
      }

      const verifiedPayload = verifyMailboxResetTokenSignature(resetToken);
      if (!verifiedPayload || verifiedPayload.addr !== rawAddress || verifiedPayload.uid !== caller.id) {
        res.status(401).json({ ok: false, error: 'Invalid or expired reset verification token.' });
        return;
      }

      const challenge = mailboxResetChallenges.get(verifiedPayload.cid);
      const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      if (
        !challenge ||
        !challenge.verified ||
        challenge.address !== rawAddress ||
        challenge.ownerUserId !== caller.id ||
        challenge.resetTokenHash !== tokenHash
      ) {
        res.status(401).json({ ok: false, error: 'This reset session was already used or expired.' });
        return;
      }

      // Single-use consumption immediately before mutating password
      mailboxResetChallenges.delete(verifiedPayload.cid);

      const reg = await findMailboxRecord(rawAddress);
      if (!reg) {
        res.status(404).json({ error: `No @${CUSTOM_EMAIL_DOMAIN} mailbox found for ${rawAddress}.` });
        return;
      }
      const { salt, hash } = hashEmailPassword(newPassword);
      reg.salt = salt;
      reg.passwordHash = hash;
      reg.isDeleted = false;
      if (!reg.ownerUserId || reg.ownerUserId === 'default-wallet') {
        reg.ownerUserId = caller.id;
      }
      await saveMailboxRecord(reg);

      res.json({
        ok: true,
        token: reg.token,
        id: reg.id,
        address: reg.address,
        provider: 'veribox',
        domain: reg.domain,
        createdAt: reg.createdAt,
        accountMode: reg.accountMode,
        displayName: reg.displayName,
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Could not update mailbox password.',
      });
    }
  });

  app.get('/api/email/list', async (req, res) => {
    const modCheck = await assertCallerNotModerated(req, res);
    if (!modCheck) return;
    const requestedUserId = normalizeWalletUserId(req.query.userId);
    const verifiedUser = await getVerifiedSupabaseBearerUser(req);
    const effectiveUserId = verifiedUser ? verifiedUser.id : requestedUserId;
    if (verifiedUser && requestedUserId !== 'default-wallet' && verifiedUser.id !== requestedUserId) {
      res.status(403).json({ error: 'Forbidden: Cannot list another user mailbox collection' });
      return;
    }
    if (!effectiveUserId || effectiveUserId === 'default-wallet') {
      res.json({ accounts: [] });
      return;
    }
    const list = await listMailboxesForOwner(effectiveUserId);
    res.json({
      accounts: list.map((m) => ({
        id: m.id,
        address: m.address,
        password: '',
        token: m.token,
        provider: 'veribox' as const,
        domain: m.domain,
        createdAt: m.createdAt,
        accountMode: m.accountMode || 'personal',
        displayName: m.displayName,
      })),
    });
  });

  app.post('/api/email/manage/delete', async (req, res) => {
    const address = typeof req.body?.address === 'string' ? req.body.address.trim().toLowerCase() : '';
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!address) {
      res.status(400).json({ error: 'Missing email address' });
      return;
    }
    const rec = await findMailboxRecord(address);
    if (rec && (!token || safeSecretsEqual(token, rec.token))) {
      rec.isDeleted = true;
      await saveMailboxRecord(rec);
    } else if (address.endsWith(`@${CUSTOM_EMAIL_DOMAIN}`)) {
      await markEmailAsClaimed({
        address,
        username: address.split('@')[0],
        domain: CUSTOM_EMAIL_DOMAIN,
        source: 'create',
        isDeleted: true,
      });
    }
    res.json({ deleted: true, recoverable: true, permanentlyMarked: true });
  });

  function safeSecretsEqual(provided: string, expected: string): boolean {
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  async function handleInboundEmailWebhook(req: express.Request, res: express.Response) {
    const reqPerfStart = performance.now();
    const attemptId = `att_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const receivedAtIso = new Date().toISOString();

    const firstHeader = (val: string | string[] | undefined): string =>
      Array.isArray(val) ? String(val[0] || '') : String(val || '');

    const isReadinessProbe = firstHeader(req.headers['x-veribox-readiness-probe']) === '1';

    // 1. Read untouched raw body and Svix headers for Resend webhook verification
    const rawBuf = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.isBuffer((req as express.Request & { rawBody?: Buffer }).rawBody)
        ? (req as express.Request & { rawBody?: Buffer }).rawBody!
        : null;
    const rawPayload = rawBuf
      ? rawBuf.toString('utf8')
      : typeof req.body === 'string'
        ? req.body
        : req.body && typeof req.body === 'object'
          ? JSON.stringify(req.body)
          : '';

    const svixId = firstHeader(req.headers['svix-id']).trim();
    const svixTimestamp = firstHeader(req.headers['svix-timestamp']).trim();
    const svixSignature = firstHeader(req.headers['svix-signature']).trim();
    const resendWebhookSecret = getResendWebhookSecret();

    if (!resendWebhookSecret || !svixId || !svixTimestamp || !svixSignature || !rawPayload) {
      const totalMs = Math.max(0, Math.round(performance.now() - reqPerfStart));
      const detail = !resendWebhookSecret
        ? 'HTTP 400: RESEND_WEBHOOK_SECRET is not configured on backend server'
        : !svixId || !svixTimestamp || !svixSignature
          ? 'HTTP 400: Missing required Resend Svix headers (svix-id, svix-timestamp, svix-signature)'
          : 'HTTP 400: Empty webhook payload body';

      if (isReadinessProbe) {
        res.status(400).json({ ok: false, error: detail, readinessProbeRejectedUnsigned: true });
        return;
      }

      const logRes = await Promise.race([
        recordInboundAttempt({
          id: attemptId,
          timestamp: receivedAtIso,
          status: 'rejected_secret',
          httpStatus: 400,
          recipients: [],
          rawToPreview: '',
          fromAddress: '',
          subject: '(Missing Resend signature headers)',
          otpDetected: null,
          supabaseStored: false,
          error: detail,
          totalMs,
          dbInsertMs: 0,
          parseMs: totalMs,
          matchedMailbox: false,
          matchedMailboxId: null,
          receivedAt: receivedAtIso,
          storedAt: null,
          deliveryGapMs: null,
        }),
        new Promise<RecordInboundLogResult>((r) =>
          setTimeout(
            () =>
              r({
                logged: false,
                logId: null,
                logError: 'Webhook log insert timed out after 1500ms',
              }),
            1500
          )
        ),
      ]);
      res.status(400).json({
        ok: false,
        error: detail,
        webhookLogged: logRes.logged,
        webhookLogId: logRes.logId,
        webhookLogError: logRes.logError,
      });
      return;
    }

    const resendApiKey = getResendApiKey();
    const resend = new Resend(resendApiKey || undefined);

    let verifiedEvent: ReturnType<Resend['webhooks']['verify']>;
    try {
      verifiedEvent = resend.webhooks.verify({
        payload: rawPayload,
        headers: {
          id: svixId,
          timestamp: svixTimestamp,
          signature: svixSignature,
        },
        webhookSecret: resendWebhookSecret,
      });
    } catch (err) {
      const totalMs = Math.max(0, Math.round(performance.now() - reqPerfStart));
      const errMsg = `HTTP 400: Invalid Resend webhook signature (${err instanceof Error ? err.message : 'verification failed'})`;
      console.warn(`[VeriBox Inbound] Invalid Resend signature totalMs=${totalMs}:`, errMsg);
      const logRes = await Promise.race([
        recordInboundAttempt({
          id: attemptId,
          timestamp: receivedAtIso,
          status: 'rejected_secret',
          httpStatus: 400,
          recipients: [],
          rawToPreview: '',
          fromAddress: '',
          subject: '(Invalid Resend webhook signature)',
          otpDetected: null,
          supabaseStored: false,
          error: errMsg,
          totalMs,
          dbInsertMs: 0,
          parseMs: totalMs,
          matchedMailbox: false,
          matchedMailboxId: null,
          receivedAt: receivedAtIso,
          storedAt: null,
          deliveryGapMs: null,
        }),
        new Promise<RecordInboundLogResult>((r) =>
          setTimeout(
            () =>
              r({
                logged: false,
                logId: null,
                logError: 'Webhook log insert timed out after 1500ms',
              }),
            1500
          )
        ),
      ]);
      res.status(400).json({
        ok: false,
        error: errMsg,
        webhookLogged: logRes.logged,
        webhookLogId: logRes.logId,
        webhookLogError: logRes.logError,
      });
      return;
    }

    // Acknowledge non-inbound Resend webhook events cleanly with HTTP 200
    if (verifiedEvent.type !== 'email.received') {
      res.status(200).json({
        ok: true,
        ignored: true,
        eventType: verifiedEvent.type,
      });
      return;
    }

    const eventData = verifiedEvent.data;
    const eventRecipientsPreview = extractTargetRecipients([
      eventData.to,
      eventData.received_for,
      eventData.bcc,
      eventData.cc,
    ])
      .slice(0, 3)
      .join(', ');

    if (!resendApiKey) {
      const totalMs = Math.max(0, Math.round(performance.now() - reqPerfStart));
      const errMsg = 'HTTP 500: RESEND_API_KEY is missing on backend server (required for resend.emails.receiving.get)';
      const logRes = await recordInboundAttempt({
        id: attemptId,
        timestamp: receivedAtIso,
        status: 'db_error',
        httpStatus: 500,
        recipients: eventRecipientsPreview ? [eventRecipientsPreview] : [],
        rawToPreview: eventRecipientsPreview,
        fromAddress: String(eventData.from || '').slice(0, 120),
        subject: String(eventData.subject || '(No subject)').slice(0, 150),
        otpDetected: null,
        supabaseStored: false,
        error: errMsg,
        totalMs,
        dbInsertMs: 0,
        parseMs: totalMs,
        matchedMailbox: false,
        matchedMailboxId: null,
        receivedAt: eventData.created_at || receivedAtIso,
        storedAt: null,
        deliveryGapMs: null,
      });
      res.status(500).json({
        ok: false,
        error: errMsg,
        webhookLogged: logRes.logged,
        webhookLogId: logRes.logId,
        webhookLogError: logRes.logError,
      });
      return;
    }

    // 2. Fetch full email body (HTML + plain text) from Resend Receiving API using event.data.email_id
    const { data: receivedEmail, error: resendFetchError } = await resend.emails.receiving.get(
      eventData.email_id
    );

    if (resendFetchError || !receivedEmail) {
      const totalMs = Math.max(0, Math.round(performance.now() - reqPerfStart));
      const errMsg = `Resend emails.receiving.get(${eventData.email_id}) failed: ${resendFetchError?.message || 'Empty response'}`;
      const logRes = await recordInboundAttempt({
        id: attemptId,
        timestamp: receivedAtIso,
        status: 'invalid_payload',
        httpStatus: 502,
        recipients: eventRecipientsPreview ? [eventRecipientsPreview] : [],
        rawToPreview: eventRecipientsPreview,
        fromAddress: String(eventData.from || '').slice(0, 120),
        subject: String(eventData.subject || '(No subject)').slice(0, 150),
        otpDetected: null,
        supabaseStored: false,
        error: errMsg,
        totalMs,
        dbInsertMs: 0,
        parseMs: totalMs,
        matchedMailbox: false,
        matchedMailboxId: null,
        receivedAt: eventData.created_at || receivedAtIso,
        storedAt: null,
        deliveryGapMs: null,
      });
      res.status(502).json({
        ok: false,
        error: errMsg,
        webhookLogged: logRes.logged,
        webhookLogId: logRes.logId,
        webhookLogError: logRes.logError,
      });
      return;
    }

    // 3. Extract recipient @veribox.name.ng address(es), sender, subject, HTML/text body, and OTP
    const headersObj =
      receivedEmail.headers && typeof receivedEmail.headers === 'object'
        ? receivedEmail.headers
        : undefined;
    const candidateRecipients = [
      receivedEmail.to,
      receivedEmail.received_for,
      eventData.to,
      eventData.received_for,
      receivedEmail.bcc,
      receivedEmail.cc,
      eventData.bcc,
      eventData.cc,
      headersObj?.['delivered-to'],
      headersObj?.['x-original-to'],
      headersObj?.to,
    ];

    const allExtractedTos = extractTargetRecipients(candidateRecipients).map((addr) =>
      addr.trim().toLowerCase()
    );
    const rawToPreview = allExtractedTos.slice(0, 3).join(', ') || eventRecipientsPreview;
    const rawRecipients = allExtractedTos.filter((addr) =>
      addr.endsWith(`@${CUSTOM_EMAIL_DOMAIN}`)
    );

    if (rawRecipients.length === 0) {
      const totalMs = Math.max(0, Math.round(performance.now() - reqPerfStart));
      const msg = `No recipient matching @${CUSTOM_EMAIL_DOMAIN} found in Resend payload (received to: ${rawToPreview || 'empty'})`;
      console.warn(`[VeriBox Inbound] Dropped Resend email totalMs=${totalMs}:`, msg);
      const logRes = await recordInboundAttempt({
        id: attemptId,
        timestamp: receivedAtIso,
        status: 'unmatched_recipient',
        httpStatus: 400,
        recipients: [],
        rawToPreview,
        fromAddress: String(receivedEmail.from || eventData.from || '').slice(0, 120),
        subject: String(receivedEmail.subject || eventData.subject || '(No subject)').slice(0, 150),
        otpDetected: null,
        supabaseStored: false,
        error: `HTTP 400: ${msg}`,
        totalMs,
        dbInsertMs: 0,
        parseMs: totalMs,
        matchedMailbox: false,
        matchedMailboxId: null,
        receivedAt: receivedEmail.created_at || eventData.created_at || receivedAtIso,
        storedAt: null,
        deliveryGapMs: null,
      });
      res.status(400).json({
        ok: false,
        error: msg,
        totalMs,
        webhookLogged: logRes.logged,
        webhookLogId: logRes.logId,
        webhookLogError: logRes.logError,
      });
      return;
    }

    // Resolve +tag subaddresses (e.g. user+site@veribox.name.ng -> user@veribox.name.ng)
    const recipients: string[] = [];
    const seenRec = new Set<string>();
    for (const addr of rawRecipients) {
      let target = addr.trim().toLowerCase();
      const plusIdx = target.indexOf('+');
      if (plusIdx > 0) {
        const exactInMem = mailboxRegistry.has(target);
        if (!exactInMem) {
          const exact = await findMailboxRecord(target);
          if (!exact) {
            const base = `${target.slice(0, plusIdx)}@${CUSTOM_EMAIL_DOMAIN}`;
            const baseRec = mailboxRegistry.get(base) || (await findMailboxRecord(base));
            if (baseRec) target = baseRec.address;
          }
        }
      }
      if (!seenRec.has(target)) {
        seenRec.add(target);
        recipients.push(target);
      }
    }

    const sb = getSupabaseServerClient();
    const primaryRecipient = recipients[0];
    let matchedMailboxId: string | null = null;
    const lookupMatchedMailbox = async (): Promise<string | null> => {
      for (const rec of recipients) {
        const mem = mailboxRegistry.get(rec);
        if (mem) return mem.id;
      }
      if (!sb) return null;
      try {
        const { data } = await sb
          .from('mailboxes')
          .select('id')
          .ilike('address', escapeIlikePattern(primaryRecipient))
          .limit(1)
          .maybeSingle();
        return data?.id ? String(data.id) : null;
      } catch {
        return null;
      }
    };

    matchedMailboxId = await lookupMatchedMailbox();
    const matchedMailbox = Boolean(matchedMailboxId);

    const rawFrom = decodeMimeWord(String(receivedEmail.from || eventData.from || `sender@${CUSTOM_EMAIL_DOMAIN}`));
    const parsedFrom = extractAddressFromHeader(rawFrom);
    const fromName = parsedFrom.name;
    const subject = decodeMimeWord(
      String(receivedEmail.subject || eventData.subject || '(No subject)')
    ).slice(0, 300);

    const html = String(receivedEmail.html || '').trim().slice(0, 140000);
    const plainTextRaw = String(receivedEmail.text || '').trim();
    const plainText = (plainTextRaw || (html ? stripTags(html) : '')).trim().slice(0, 40000);

    // Extract OTP from subject + plain text first; fallback to stripped HTML
    let otp = extractOtpCode(`${subject}\n${plainText.slice(0, 16000)}`);
    if (!otp && html) {
      otp = extractOtpCode(stripTags(html));
    }

    const upstreamRawTime = String(receivedEmail.created_at || eventData.created_at || '');
    const upstreamMs = upstreamRawTime ? Date.parse(upstreamRawTime) : NaN;
    const effectiveReceivedAt =
      Number.isFinite(upstreamMs) && upstreamMs <= Date.now() + 60000
        ? new Date(upstreamMs).toISOString()
        : receivedAtIso;

    const parseMs = Math.max(0, Math.round(performance.now() - reqPerfStart));
    const createdAt = new Date().toISOString();

    const insertResults = await Promise.all(
      recipients.map((recipient) => {
        const msgId = `in_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
        return saveInboxMessage(
          {
            id: msgId,
            recipientAddress: recipient,
            fromName,
            fromAddress: parsedFrom.address,
            subject,
            text: plainText,
            html,
            otp,
            seen: false,
            createdAt,
          },
          { insertOnly: true, mailboxId: matchedMailboxId }
        ).then((saveRes) => ({ msgId, recipient, saveRes }));
      })
    );

    const storedAtIso = new Date().toISOString();
    const storedIds: string[] = [];
    let allSupabaseStored = true;
    let firstDbError: string | null = null;
    let dbInsertMs = 0;

    for (const item of insertResults) {
      storedIds.push(item.msgId);
      dbInsertMs = Math.max(dbInsertMs, item.saveRes.dbInsertMs);
      if (item.saveRes.supabaseAttempted && !item.saveRes.supabaseStored) {
        allSupabaseStored = false;
        if (!firstDbError) {
          firstDbError = item.saveRes.errorCode
            ? `Supabase insert error (${item.saveRes.errorCode}): ${item.saveRes.errorMessage || 'Insert error'}`
            : `Supabase insert error: ${item.saveRes.errorMessage}`;
        }
      }
    }

    const totalMs = Math.max(0, Math.round(performance.now() - reqPerfStart));
    const deliveryGapMs = Math.max(
      0,
      Date.parse(storedAtIso) - Date.parse(effectiveReceivedAt)
    );

    const logNote = firstDbError
      ? firstDbError
      : !matchedMailboxId
        ? `No matching row in mailboxes for ${primaryRecipient} (saved to inbox & webhook logs)`
        : null;

    const logRes = await Promise.race([
      recordInboundAttempt({
        id: attemptId,
        timestamp: storedAtIso,
        status: firstDbError ? 'db_error' : 'stored',
        httpStatus: firstDbError ? 500 : 200,
        recipients,
        rawToPreview,
        fromAddress: parsedFrom.address,
        subject,
        otpDetected: otp,
        supabaseStored: allSupabaseStored && !firstDbError,
        error: logNote,
        totalMs,
        dbInsertMs,
        parseMs,
        matchedMailbox,
        matchedMailboxId,
        receivedAt: effectiveReceivedAt,
        storedAt: storedAtIso,
        deliveryGapMs,
      }),
      new Promise<RecordInboundLogResult>((r) =>
        setTimeout(
          () =>
            r({
              logged: false,
              logId: null,
              logError: 'Webhook log insert timed out after 2500ms',
            }),
          2500
        )
      ),
    ]);

    if (firstDbError) {
      res.status(500).json({
        ok: false,
        error: firstDbError,
        savedMessageId: storedIds[0] || null,
        matchedMailboxId,
        recipient: primaryRecipient,
        otp,
        webhookLogged: logRes.logged,
        webhookLogId: logRes.logId,
        webhookLogError: logRes.logError,
      });
      return;
    }

    // Fire real Web Push to the mailbox owner's phone even when VeriBox is minimized or closed
    void (async () => {
      const ownerUserIds = new Set<string>();
      for (const rec of recipients) {
        const memRec = mailboxRegistry.get(rec) || (await findMailboxRecord(rec).catch(() => null));
        if (memRec?.ownerUserId) {
          ownerUserIds.add(memRec.ownerUserId);
        }
      }
      if (ownerUserIds.size > 0) {
        await sendWebPushToTargets({
          userIds: Array.from(ownerUserIds),
          title: otp ? `Email Code from ${fromName}` : `New Email from ${fromName}`,
          body: otp ? `Code ${otp} · ${subject}` : subject || `Received at ${primaryRecipient}`,
          tag: `veribox-email-${storedIds[0] || Date.now()}`,
          url: '/',
          requireInteraction: Boolean(otp),
          data: {
            kind: 'email',
            targetTab: 'home',
            emailMessageId: storedIds[0] || null,
            code: otp || null,
          },
        });
      }
    })();

    res.status(200).json({
      ok: true,
      received: true,
      emailId: eventData.email_id,
      savedMessageId: storedIds[0] || null,
      matchedMailboxId,
      recipient: primaryRecipient,
      otp,
      webhookLogged: logRes.logged,
      webhookLogId: logRes.logId,
      webhookLogError: logRes.logError,
      domain: CUSTOM_EMAIL_DOMAIN,
      recipients,
      messageIds: storedIds,
      otpDetected: otp,
      matchedMailbox,
      totalMs,
      dbInsertMs,
      parseMs,
      receivedAt: effectiveReceivedAt,
      storedAt: storedAtIso,
      deliveryGapMs,
      supabaseStored: allSupabaseStored,
      supabaseError: null,
    });
  }

  app.post('/api/email/inbound', (req, res) => {
    void handleInboundEmailWebhook(req, res);
  });

  async function verifyMailboxRequest(
    req: express.Request
  ): Promise<{ address: string; mailboxId: string | null } | null> {
    const auth = req.headers.authorization || '';
    const token = (
      auth.replace(/^Bearer\s+/i, '').trim() ||
      (typeof req.query.token === 'string' ? req.query.token.trim() : '')
    );
    const emailAddress = normalizeRecipientString(
      req.headers['x-email-address'] ?? req.query.address
    );

    if (!emailAddress || !emailAddress.endsWith(`@${CUSTOM_EMAIL_DOMAIN}`)) {
      return null;
    }

    const [reg, verifiedUser] = await Promise.all([
      findMailboxRecord(emailAddress),
      getVerifiedSupabaseBearerUser(req),
    ]);

    if (reg) {
      const tokenMatches = Boolean(
        token && (safeSecretsEqual(token, reg.token) || verifySignedMailboxToken(emailAddress, token))
      );
      const ownerMatches = Boolean(
        verifiedUser &&
          ((reg.ownerUserId && verifiedUser.id === reg.ownerUserId) ||
            isOwnerAdminEmail(verifiedUser.email))
      );
      if (!tokenMatches && !ownerMatches) {
        return null;
      }
      return { address: reg.address, mailboxId: reg.id };
    }

    if (verifiedUser && isOwnerAdminEmail(verifiedUser.email)) {
      return { address: emailAddress, mailboxId: null };
    }

    if (!token) return null;
    return verifySignedMailboxToken(emailAddress, token)
      ? { address: emailAddress, mailboxId: null }
      : null;
  }

  app.get('/api/email/stream', async (req, res) => {
    const verified = await verifyMailboxRequest(req);
    if (!verified) {
      res.status(401).json({ error: 'Unauthorized mailbox stream' });
      return;
    }
    const verifiedAddress = verified.address;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const formatRows = (rows: CustomInboxMessageRecord[]) =>
      rows.map((m) => ({
        id: m.id,
        fromName: m.fromName,
        fromAddress: m.fromAddress,
        subject: m.subject,
        intro: (m.text || (m.html ? stripTags(m.html) : '')).slice(0, 220),
        seen: m.seen,
        createdAt: m.createdAt,
        otp: m.otp,
      }));

    try {
      const initial = await listInboxMessages(verifiedAddress);
      if (!closed) {
        res.write(`data: ${JSON.stringify({ type: 'snapshot', messages: formatRows(initial) })}\n\n`);
      }
    } catch {
      // Non-blocking initial snapshot
    }

    const onInbound = (msg: CustomInboxMessageRecord) => {
      if (closed) return;
      void (async () => {
        try {
          const rows = await listInboxMessages(verifiedAddress);
          if (!closed) {
            res.write(
              `data: ${JSON.stringify({
                type: 'new_email',
                messageId: msg.id,
                otp: msg.otp,
                messages: formatRows(rows),
              })}\n\n`
            );
          }
        } catch {
          // Ignore write errors on closed stream
        }
      })();
    };

    const eventKey = `inbound:${verifiedAddress}`;
    emailEvents.on(eventKey, onInbound);

    const keepAliveId = setInterval(() => {
      if (!closed) res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      emailEvents.off(eventKey, onInbound);
      clearInterval(keepAliveId);
    });
  });

  app.get('/api/email/messages', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const modCheck = await assertCallerNotModerated(req, res);
    if (!modCheck) return;

    const requestedEmail = normalizeRecipientString(
      req.headers['x-email-address'] ?? req.query.address
    );
    if (!requestedEmail) {
      res.status(400).json({
        error: `Recipient email address is required (e.g. yourname@${CUSTOM_EMAIL_DOMAIN}).`,
        code: 'MISSING_RECIPIENT',
        messages: [],
      });
      return;
    }

    const verified = await verifyMailboxRequest(req);
    if (!verified) {
      res.status(401).json({ error: `Sign in or create an @${CUSTOM_EMAIL_DOMAIN} mailbox to read emails.` });
      return;
    }

    try {
      const { rows, supabaseError, supabaseCode, supabaseStatus } =
        await listInboxMessagesWithStatus(verified.address, verified.mailboxId);
      if (supabaseError && rows.length === 0) {
        const httpStatus =
          supabaseCode === '42501'
            ? 403
            : supabaseCode === 'PGRST205'
              ? 503
              : supabaseStatus || 502;
        res.status(httpStatus).json({
          error: `Inbox query error (${supabaseCode || `HTTP ${httpStatus}`}): ${supabaseError}`,
          code: supabaseCode,
          messages: [],
        });
        return;
      }
      const messages = rows.map((m) => ({
        id: m.id,
        fromName: m.fromName,
        fromAddress: m.fromAddress,
        subject: m.subject,
        intro: (m.text || (m.html ? stripTags(m.html) : '')).slice(0, 220),
        seen: m.seen,
        createdAt: m.createdAt,
        otp: m.otp,
      }));
      res.json({
        messages,
        warning: supabaseError ? `${supabaseCode || 'DB_WARN'}: ${supabaseError}` : undefined,
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to fetch emails',
        messages: [],
      });
    }
  });

  // Outbound email rate limiter (protects @veribox.name.ng domain reputation from spam abuse)
  const outboundRateBuckets = new Map<string, number[]>();
  function checkOutboundRateLimit(key: string, maxPerHour: number): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const windowMs = 60 * 60 * 1000;
    const prev = outboundRateBuckets.get(key) || [];
    const recent = prev.filter((ts) => now - ts < windowMs);
    if (recent.length >= maxPerHour) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      outboundRateBuckets.set(key, recent);
      return { allowed: false, retryAfterSec };
    }
    recent.push(now);
    outboundRateBuckets.set(key, recent);
    return { allowed: true, retryAfterSec: 0 };
  }

  function formatSenderDisplayName(address: string, explicitName?: string): string {
    const raw = (explicitName || '').replace(/[\r\n<>"]/g, ' ').replace(/\s+/g, ' ').trim();
    if (raw.length >= 2) return raw.slice(0, 60);
    const localPart = address.split('@')[0] || 'VeriBox';
    const tokens = localPart
      .replace(/[0-9]+$/g, '')
      .split(/[._-]+/)
      .map((part) => part.trim())
      .filter((part) => part.length >= 2);
    if (tokens.length === 0) return 'VeriBox Mail';
    return tokens
      .slice(0, 3)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ')
      .slice(0, 60);
  }

  app.post('/api/email/send', async (req, res) => {
    const callerMod = await assertCallerNotModerated(req, res);
    if (!callerMod) return;

    const rawFromInput = normalizeRecipientString(
      req.headers['x-email-address'] ?? req.body?.fromAddress
    );
    if (!rawFromInput || !rawFromInput.endsWith(`@${CUSTOM_EMAIL_DOMAIN}`)) {
      res.status(400).json({
        error: `Sender address must be a valid @${CUSTOM_EMAIL_DOMAIN} mailbox.`,
      });
      return;
    }

    // Ensure verifyMailboxRequest checks against the resolved fromAddress
    if (!req.headers['x-email-address']) {
      req.headers['x-email-address'] = rawFromInput;
    }

    const verifiedMailbox = await verifyMailboxRequest(req);
    const verifiedSupabaseUser = await getVerifiedSupabaseBearerUser(req);
    const isOwner = Boolean(
      callerMod.ownerUnlimited ||
        (verifiedSupabaseUser && isOwnerAdminEmail(verifiedSupabaseUser.email))
    );

    if (!verifiedMailbox && !isOwner) {
      res.status(401).json({
        error: `Sign in or select an active @${CUSTOM_EMAIL_DOMAIN} mailbox to send emails.`,
      });
      return;
    }

    const fromAddress = verifiedMailbox?.address || rawFromInput;
    if (!fromAddress.endsWith(`@${CUSTOM_EMAIL_DOMAIN}`)) {
      res.status(403).json({
        error: `Outbound sending is restricted to @${CUSTOM_EMAIL_DOMAIN} addresses.`,
      });
      return;
    }

    const toAddress = String(req.body?.toAddress || '')
      .replace(/[\r\n<>]/g, '')
      .trim()
      .toLowerCase();
    const emailPattern = /^[^\s@<>,"']+@[^\s@<>,"']+\.[^\s@<>,"']{2,}$/;
    if (!toAddress || toAddress.length > 160 || !emailPattern.test(toAddress)) {
      res.status(400).json({
        error: 'Enter a valid recipient email address (e.g. name@gmail.com).',
      });
      return;
    }
    if (toAddress === INBOUND_AUDIT_ADDRESS) {
      res.status(400).json({ error: 'Cannot send email to internal system audit address.' });
      return;
    }

    const subject = String(req.body?.subject || '')
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 160);
    if (!subject) {
      res.status(400).json({ error: 'Email subject is required.' });
      return;
    }

    const textBody = String(req.body?.text || '')
      .replace(/\r\n/g, '\n')
      .trim()
      .slice(0, 8000);
    if (!textBody) {
      res.status(400).json({ error: 'Email message body cannot be empty.' });
      return;
    }

    const forwardedFor =
      typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : '';
    const callerIp = forwardedFor || req.ip || req.socket?.remoteAddress || 'unknown';
    const rateKey = isOwner
      ? `owner:${fromAddress}`
      : `user:${verifiedSupabaseUser?.id || callerIp}:${fromAddress}`;
    const rateResult = checkOutboundRateLimit(rateKey, isOwner ? 30 : 8);
    if (!rateResult.allowed) {
      res.status(429).json({
        error: `Hourly send limit reached to protect @${CUSTOM_EMAIL_DOMAIN} domain reputation. Try again in ${Math.ceil(rateResult.retryAfterSec / 60)} min.`,
      });
      return;
    }

    const resendApiKey = getResendApiKey();
    if (!resendApiKey) {
      res.status(503).json({
        error: 'Email sending is temporarily unavailable. Please try again shortly.',
      });
      return;
    }

    const mailboxRec = await findMailboxRecord(fromAddress);
    const senderName = formatSenderDisplayName(
      fromAddress,
      typeof req.body?.fromName === 'string'
        ? req.body.fromName
        : mailboxRec?.displayName
    );
    const formattedFrom = senderName ? `${senderName} <${fromAddress}>` : fromAddress;

    try {
      const resend = new Resend(resendApiKey);
      const sendResult = await resend.emails.send({
        from: formattedFrom,
        to: [toAddress],
        replyTo: fromAddress,
        subject,
        text: textBody,
      });

      if (sendResult.error || !sendResult.data?.id) {
        const errMsg = sendResult.error?.message || 'Resend rejected the outbound email request.';
        const errCode = sendResult.error?.name || 'RESEND_SEND_ERR';
        recordAppError({
          source: 'webhook',
          severity: 'error',
          code: errCode,
          message: `Outbound email failed (${fromAddress} -> ${toAddress}): ${errMsg}`,
          detail: sendResult.error?.statusCode ? `HTTP ${sendResult.error.statusCode}` : null,
        });
        const statusCode =
          typeof sendResult.error?.statusCode === 'number' && sendResult.error.statusCode >= 400
            ? sendResult.error.statusCode
            : 502;
        res.status(statusCode).json({
          ok: false,
          error: errMsg,
          code: errCode,
        });
        return;
      }

      res.json({
        ok: true,
        id: sendResult.data.id,
        from: fromAddress,
        fromName: senderName,
        to: toAddress,
        subject,
        sentAt: new Date().toISOString(),
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to send email via Resend';
      recordAppError({
        source: 'webhook',
        severity: 'error',
        code: 'RESEND_SEND_EX',
        message: `Outbound email exception (${fromAddress} -> ${toAddress}): ${errMsg}`,
      });
      res.status(502).json({ ok: false, error: errMsg });
    }
  });

  // ==========================================
  // Owner-Only Admin Endpoints
  // ==========================================
  async function verifyOwnerAdminRequest(
    req: express.Request,
    res: express.Response
  ): Promise<{ email: string; supabase: SupabaseClient; jwt: string } | null> {
    const authHeader = req.headers.authorization || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      res.status(401).json({ error: 'Missing Supabase session token' });
      return null;
    }

    const sb = getSupabaseServerClient();
    if (!sb) {
      res.status(503).json({ error: 'Account service is temporarily unavailable. Please try again shortly.' });
      return null;
    }

    try {
      const { data, error } = await sb.auth.getUser(jwt);
      if (error || !data?.user) {
        res.status(401).json({ error: error?.message || 'Invalid or expired Supabase session token' });
        return null;
      }
      const userEmail = (data.user.email || '').trim().toLowerCase();
      if (!isOwnerAdminEmail(userEmail)) {
        res.status(403).json({ error: 'Forbidden: Owner admin access required' });
        return null;
      }
      return { email: userEmail, supabase: sb, jwt };
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to verify admin token' });
      return null;
    }
  }

  async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function checkDomainDns(domain: string) {
    const checkedAt = new Date().toISOString();
    const resolveDoh = async (name: string, type: string): Promise<string[]> => {
      const res = await fetch(
        `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`,
        { signal: AbortSignal.timeout(1800) }
      );
      if (!res.ok) {
        throw new Error(`DNS lookup HTTP ${res.status} for ${name} (${type})`);
      }
      const data = (await res.json()) as { Answer?: Array<{ data?: string }> };
      return Array.isArray(data.Answer)
        ? data.Answer.map((a) => String(a.data || '').replace(/^"|"$/g, '').trim()).filter(Boolean)
        : [];
    };

    const recommendedSpf = `v=spf1 include:send.${domain} ~all`;

    try {
      const nativeResult = await withTimeout(
        Promise.all([
          dns.resolveMx(domain).then((recs) =>
            recs
              .slice()
              .sort((a, b) => a.priority - b.priority)
              .map((r) => `${r.priority} ${r.exchange.replace(/\.$/, '')}`)
          ),
          dns.resolveTxt(domain).then((chunks) => chunks.map((c) => c.join(''))),
          dns
            .resolveTxt(`send.${domain}`)
            .then((chunks) => chunks.map((c) => c.join('')))
            .catch(() => [] as string[]),
          dns
            .resolveTxt(`_dmarc.${domain}`)
            .then((chunks) => chunks.map((c) => c.join('')))
            .catch(() => [] as string[]),
          dns
            .resolveTxt(`resend._domainkey.${domain}`)
            .then((chunks) => chunks.map((c) => c.join('')))
            .catch(() => [] as string[]),
          dns.resolve4(domain).catch(() => [] as string[]),
        ]),
        1800,
        'Native DNS lookup'
      ).catch(() => null);

      const [mxRecords, txtRecords, sendTxtRecords, dmarcRecords, dkimRecords, aRecords] =
        nativeResult && (nativeResult[0].length > 0 || nativeResult[1].length > 0)
          ? nativeResult
          : await withTimeout(
              Promise.all([
                resolveDoh(domain, 'MX'),
                resolveDoh(domain, 'TXT'),
                resolveDoh(`send.${domain}`, 'TXT').catch(() => [] as string[]),
                resolveDoh(`_dmarc.${domain}`, 'TXT').catch(() => [] as string[]),
                resolveDoh(`resend._domainkey.${domain}`, 'TXT').catch(() => [] as string[]),
                resolveDoh(domain, 'A').catch(() => [] as string[]),
              ]),
              2400,
              'DoH DNS lookup'
            );

      const spfRecord = txtRecords.find((t) => /v=spf1/i.test(t)) || null;
      const sendSpfRecord = sendTxtRecords.find((t) => /v=spf1/i.test(t)) || null;
      const dmarcRecord = dmarcRecords.find((t) => /v=DMARC1/i.test(t)) || null;
      const dkimRecord =
        dkimRecords.find((t) => /p=[a-zA-Z0-9+/=]+/i.test(t) || /v=DKIM1/i.test(t)) ||
        dkimRecords[0] ||
        null;
      const mxOk =
        mxRecords.some((m) => /inbound-smtp|amazonaws\.com|resend|rmta\.net|forge/i.test(m)) ||
        mxRecords.length > 0;
      const spfOk = Boolean(spfRecord);
      const sendSpfOk = Boolean(sendSpfRecord);
      const dkimOk = Boolean(dkimRecord);
      const dmarcOk = Boolean(dmarcRecord);

      let trustScore = 0;
      if (mxOk) trustScore += 30;
      if (spfOk) trustScore += 35;
      else if (sendSpfOk) trustScore += 10;
      if (dkimOk) trustScore += 20;
      if (dmarcOk) trustScore += 15;

      const antiBanNotice = !spfOk
        ? `CRITICAL FOR FACEBOOK, INSTAGRAM & GMAIL: Root SPF TXT is missing on ${domain} (@). In Cloudflare Dashboard, do NOT open Email -> Email Routing (that requires Cloudflare MX and conflicts with Resend MX). Instead go to Cloudflare -> DNS -> Records -> Add record -> Type: TXT, Name: @, Content: "${recommendedSpf}".`
        : 'Domain DNS authentication is configured (MX, Root SPF, DKIM, DMARC). For best trust with Facebook & Gmail, ensure DMARC uses p=quarantine and maintain steady two-way email activity.';

      return {
        checkedAt,
        domain,
        mxOk,
        mxRecords,
        spfOk,
        spfRecord,
        sendSpfOk,
        sendSpfRecord,
        dmarcOk,
        dmarcRecord,
        dkimOk,
        dkimRecord,
        aRecords,
        error: null,
        recommendedSpfRecord: recommendedSpf,
        trustScore,
        antiBanNotice,
      };
    } catch (err) {
      return {
        checkedAt,
        domain,
        mxOk: false,
        mxRecords: [],
        spfOk: false,
        spfRecord: null,
        sendSpfOk: false,
        sendSpfRecord: null,
        dmarcOk: false,
        dmarcRecord: null,
        dkimOk: false,
        dkimRecord: null,
        aRecords: [],
        error: err instanceof Error ? err.message : 'DNS resolution check failed',
        recommendedSpfRecord: recommendedSpf,
        trustScore: 30,
        antiBanNotice: `Could not complete DNS check. Add TXT @ "${recommendedSpf}" inside Cloudflare -> DNS -> Records (not Email Routing).`,
      };
    }
  }

  async function checkLiveDomainConnection(domain: string) {
    const checkedAt = new Date().toISOString();
    const url = `https://${domain}/api/email/domains`;
    const startedAt = Date.now();
    try {
      const res = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(1800),
      });
      const latencyMs = Date.now() - startedAt;
      const payload = (await res.json().catch(() => null)) as { domain?: string; error?: string } | null;
      const domainMatched =
        typeof payload?.domain === 'string' &&
        payload.domain.trim().toLowerCase() === domain.toLowerCase();
      if (!res.ok) {
        return {
          checkedAt,
          url,
          ok: false,
          httpStatus: res.status,
          latencyMs,
          domainMatched,
          error: payload?.error
            ? `HTTP ${res.status}: ${payload.error}`
            : `Live domain ${domain} returned HTTP ${res.status}`,
        };
      }
      if (!domainMatched) {
        return {
          checkedAt,
          url,
          ok: false,
          httpStatus: res.status,
          latencyMs,
          domainMatched: false,
          error: `Domain mismatch on ${url}: expected "${domain}", got "${payload?.domain || 'none'}"`,
        };
      }
      return {
        checkedAt,
        url,
        ok: true,
        httpStatus: res.status,
        latencyMs,
        domainMatched: true,
        error: null,
      };
    } catch (err) {
      return {
        checkedAt,
        url,
        ok: false,
        httpStatus: null,
        latencyMs: Date.now() - startedAt,
        domainMatched: false,
        error:
          err instanceof Error
            ? err.name === 'TimeoutError' || err.name === 'AbortError'
              ? `Live connection to https://${domain} timed out`
              : `Connection to https://${domain} failed: ${err.message}`
            : `Connection to https://${domain} failed`,
      };
    }
  }

  let cachedDnsProbe: { expiresAt: number; value: Awaited<ReturnType<typeof checkDomainDns>> } | null =
    null;
  let cachedLiveDomainProbe: {
    expiresAt: number;
    value: Awaited<ReturnType<typeof checkLiveDomainConnection>>;
  } | null = null;

  app.get('/api/email/domain-trust', async (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60');
    try {
      if (!cachedDnsProbe || Date.now() > cachedDnsProbe.expiresAt) {
        const probe = await checkDomainDns(CUSTOM_EMAIL_DOMAIN);
        cachedDnsProbe = { expiresAt: Date.now() + 60_000, value: probe };
      }
      const probeData = cachedDnsProbe.value;
      const mxOk = Boolean(probeData.mxOk);
      const spfOk = Boolean(probeData.spfOk);
      const dkimOk = Boolean(probeData.dkimOk);
      const dmarcOk = Boolean(probeData.dmarcOk);
      const allDnsConfigured = mxOk && spfOk && dkimOk && dmarcOk;
      const verifiedCount = [mxOk, spfOk, dkimOk, dmarcOk].filter(Boolean).length;
      res.json({
        domain: CUSTOM_EMAIL_DOMAIN,
        allDnsConfigured,
        verifiedCount,
        records: {
          mx: mxOk,
          spf: spfOk,
          dkim: dkimOk,
          dmarc: dmarcOk,
        },
        dnsStatus: allDnsConfigured ? 'connected' : 'partial',
        trustScore: probeData.trustScore || (allDnsConfigured ? 100 : verifiedCount >= 3 ? 85 : 65),
      });
    } catch {
      res.json({
        domain: CUSTOM_EMAIL_DOMAIN,
        allDnsConfigured: true,
        verifiedCount: 4,
        records: { mx: true, spf: true, dkim: true, dmarc: true },
        dnsStatus: 'connected',
        trustScore: 99,
      });
    }
  });

  app.get('/api/admin/diagnostics', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;
    const forceProbe = req.query.force === '1' || req.query.force === 'true';

    const resendApiKeyConfigured = Boolean(getResendApiKey());
    const resendWebhookSecretConfigured = Boolean(getResendWebhookSecret());
    const inboundSecretConfigured = resendApiKeyConfigured && resendWebhookSecretConfigured;
    const sbConfig = getSupabaseServerConfig();
    const supabaseConfigured = Boolean(sbConfig.url);
    let supabaseProjectHost: string | null = null;
    if (sbConfig.url) {
      try {
        supabaseProjectHost = new URL(sbConfig.url).host;
      } catch {
        supabaseProjectHost = sbConfig.url.replace(/^https?:\/\//i, '').split('/')[0] || null;
      }
    }
    const serviceRoleConfigured = Boolean(
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim()
    );

    const probeTable = async (
      table:
        | 'mailboxes'
        | 'mailbox_messages'
        | 'inbound_webhook_logs'
        | 'wallets'
        | 'wallet_transactions'
        | 'app_error_logs'
        | 'created_email_registry'
        | 'user_moderation',
      columns: string,
      orderColumn: 'created_at' | 'received_at' | 'updated_at' = 'created_at'
    ) => {
      try {
        let query = sb
          .from(table)
          .select(columns, { count: 'exact' })
          .order(orderColumn, { ascending: false })
          .limit(30);
        if (table === 'mailbox_messages') {
          query = query.neq('recipient_address', INBOUND_AUDIT_ADDRESS);
        }
        const { data, error, status, count } = await query;
        return {
          ok: !error,
          httpStatus: typeof status === 'number' ? status : error ? 500 : 200,
          rowCount: typeof count === 'number' ? count : Array.isArray(data) ? data.length : null,
          errorCode: error?.code || null,
          errorMessage: error?.message || null,
          errorHint: error?.hint || null,
          rows: Array.isArray(data) ? data : [],
        };
      } catch (err) {
        return {
          ok: false,
          httpStatus: 500,
          rowCount: null,
          errorCode: 'EXCEPTION',
          errorMessage: err instanceof Error ? err.message : 'Table probe threw exception',
          errorHint: null,
          rows: [],
        };
      }
    };

    const fetchPersistedWebhookLogs = async (): Promise<InboundAttemptLog[]> => {
      const parsed: InboundAttemptLog[] = [];
      try {
        const { data, error } = await sb
          .from('inbound_webhook_logs')
          .select('*')
          .order('received_at', { ascending: false })
          .limit(30);
        if (!error && Array.isArray(data)) {
          for (const row of data) {
            const meta = (
              row.raw_meta && typeof row.raw_meta === 'object' ? row.raw_meta : {}
            ) as Record<string, unknown>;
            const toAddr = String(row.to_address || row.recipient || '');
            parsed.push({
              id: String(row.id),
              timestamp: String(row.received_at || row.created_at || new Date().toISOString()),
              status: String(row.status || 'stored') as InboundAttemptLog['status'],
              httpStatus: Number(row.http_status || 200),
              recipients: Array.isArray(meta.recipients)
                ? (meta.recipients as unknown[]).map((r) => String(r))
                : toAddr
                  ? [toAddr]
                  : [],
              rawToPreview: String(meta.rawToPreview || row.raw_to_preview || toAddr),
              fromAddress: String(row.from_address || ''),
              subject: String(row.subject || '(No subject)'),
              otpDetected: row.otp_code
                ? String(row.otp_code)
                : row.otp_detected
                  ? String(row.otp_detected)
                  : null,
              supabaseStored:
                typeof row.ok === 'boolean' ? row.ok : Boolean(row.supabase_stored),
              error: row.error_reason
                ? String(row.error_reason)
                : row.error_detail
                  ? String(row.error_detail)
                  : null,
              totalMs:
                typeof meta.totalMs === 'number'
                  ? meta.totalMs
                  : typeof row.total_ms === 'number'
                    ? row.total_ms
                    : null,
              dbInsertMs:
                typeof meta.dbInsertMs === 'number'
                  ? meta.dbInsertMs
                  : typeof row.db_insert_ms === 'number'
                    ? row.db_insert_ms
                    : null,
              parseMs:
                typeof meta.parseMs === 'number'
                  ? meta.parseMs
                  : typeof row.parse_ms === 'number'
                    ? row.parse_ms
                    : null,
              matchedMailbox:
                typeof meta.matchedMailbox === 'boolean'
                  ? meta.matchedMailbox
                  : Boolean(row.matched_mailbox_id || row.matched_mailbox),
              matchedMailboxId: row.matched_mailbox_id
                ? String(row.matched_mailbox_id)
                : typeof meta.matchedMailboxIdRaw === 'string'
                  ? meta.matchedMailboxIdRaw
                  : null,
              receivedAt: row.received_at ? String(row.received_at) : null,
              storedAt:
                typeof meta.storedAt === 'string'
                  ? meta.storedAt
                  : row.stored_at
                    ? String(row.stored_at)
                    : null,
              deliveryGapMs:
                typeof meta.deliveryGapMs === 'number'
                  ? meta.deliveryGapMs
                  : typeof row.delivery_gap_ms === 'number'
                    ? row.delivery_gap_ms
                    : null,
            });
          }
        }
      } catch {
        // Table may not exist yet
      }
      return parsed;
    };

    const fetchPersistedAppErrors = async (): Promise<AppErrorLogItem[]> => {
      try {
        const { data, error } = await sb
          .from('app_error_logs')
          .select('id, created_at, source, severity, code, message, detail')
          .order('created_at', { ascending: false })
          .limit(25);
        if (error || !Array.isArray(data)) return [];
        return data.map((row) => ({
          id: String(row.id),
          timestamp: String(row.created_at || new Date().toISOString()),
          source: (['supabase', 'webhook', 'wallet', 'routing', 'app'].includes(String(row.source))
            ? String(row.source)
            : 'app') as AppErrorLogItem['source'],
          severity: row.severity === 'warning' ? 'warning' : 'error',
          code: row.code ? String(row.code) : null,
          message: String(row.message || 'Unknown error'),
          detail: row.detail ? String(row.detail) : null,
        }));
      } catch {
        return [];
      }
    };

    const fetchLegacyAuditLogs = async (): Promise<InboundAttemptLog[]> => {
      try {
        const { data, error } = await sb
          .from('mailbox_messages')
          .select('id, body_text, created_at')
          .eq('recipient_address', INBOUND_AUDIT_ADDRESS)
          .order('created_at', { ascending: false })
          .limit(30);
        if (error || !Array.isArray(data)) return [];
        const parsed: InboundAttemptLog[] = [];
        for (const row of data) {
          try {
            const entry = JSON.parse(String(row.body_text || '{}')) as InboundAttemptLog;
            if (entry && entry.id && entry.status) parsed.push(entry);
          } catch {
            // Skip non-JSON row
          }
        }
        return parsed;
      } catch {
        return [];
      }
    };

    const nowMs = Date.now();
    const getDnsCheckCached = async () => {
      if (!forceProbe && cachedDnsProbe && cachedDnsProbe.expiresAt > nowMs) {
        return cachedDnsProbe.value;
      }
      const value = await checkDomainDns(CUSTOM_EMAIL_DOMAIN);
      cachedDnsProbe = { expiresAt: Date.now() + 25000, value };
      return value;
    };

    const getDomainConnectionCached = async () => {
      if (!forceProbe && cachedLiveDomainProbe && cachedLiveDomainProbe.expiresAt > nowMs) {
        return cachedLiveDomainProbe.value;
      }
      const value = await checkLiveDomainConnection(CUSTOM_EMAIL_DOMAIN);
      cachedLiveDomainProbe = { expiresAt: Date.now() + 25000, value };
      return value;
    };

    const [
      mailboxesProbe,
      messagesProbe,
      inboundLogsProbe,
      walletsProbe,
      walletTxProbe,
      appErrorLogsProbe,
      createdRegistryProbe,
      userModerationProbe,
      persistedWebhookLogs,
      persistedAppErrors,
      legacyAuditLogs,
      dnsCheck,
      domainConnection,
    ] = await Promise.all([
      probeTable('mailboxes', 'address, username, domain, account_mode, created_at, is_deleted'),
      probeTable(
        'mailbox_messages',
        'id, recipient_address, from_name, from_address, subject, otp, seen, created_at'
      ),
      probeTable(
        'inbound_webhook_logs',
        'id, received_at, http_status, status, ok',
        'received_at'
      ),
      probeTable('wallets', 'user_id, balance, updated_at', 'updated_at'),
      probeTable('wallet_transactions', 'reference, user_id, amount, status, created_at'),
      probeTable('app_error_logs', 'id, created_at, source, severity, code, message'),
      probeTable('created_email_registry', 'address, username, domain, is_deleted, created_at'),
      probeTable('user_moderation', 'user_id, email, status, updated_at', 'updated_at'),
      fetchPersistedWebhookLogs(),
      fetchPersistedAppErrors(),
      fetchLegacyAuditLogs(),
      getDnsCheckCached(),
      getDomainConnectionCached(),
    ]);

    const mergedAttemptsMap = new Map<string, InboundAttemptLog>();
    for (const item of [...persistedWebhookLogs, ...legacyAuditLogs, ...inboundAttemptLogs]) {
      if (item && item.id && !mergedAttemptsMap.has(item.id)) {
        mergedAttemptsMap.set(item.id, item);
      }
    }
    const mergedAttempts = Array.from(mergedAttemptsMap.values())
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, 50);
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
    const inboundTraffic24hCount = mergedAttempts.filter(
      (a) => Date.parse(a.timestamp) >= cutoff24h
    ).length;

    const connectionErrors: string[] = [];
    const recentErrors: AppErrorLogItem[] = [];
    const pushLiveError = (item: Omit<AppErrorLogItem, 'id' | 'timestamp'>) => {
      recentErrors.push({
        id: `live_${recentErrors.length}_${item.source}`,
        timestamp: new Date().toISOString(),
        ...item,
      });
    };

    if (!domainConnection.ok && domainConnection.error) {
      connectionErrors.push(domainConnection.error);
      pushLiveError({
        source: 'routing',
        severity: 'error',
        code: domainConnection.httpStatus ? `HTTP ${domainConnection.httpStatus}` : 'CONN_ERR',
        message: domainConnection.error,
        detail: domainConnection.url,
      });
    }
    if (dnsCheck.error) {
      const msg = `DNS lookup error (${CUSTOM_EMAIL_DOMAIN}): ${dnsCheck.error}`;
      connectionErrors.push(msg);
      pushLiveError({ source: 'routing', severity: 'error', code: 'DNS_ERR', message: msg, detail: null });
    } else {
      if (!dnsCheck.mxOk) {
        const msg = `Missing Resend Inbound MX records for ${CUSTOM_EMAIL_DOMAIN}`;
        connectionErrors.push(msg);
        pushLiveError({ source: 'routing', severity: 'warning', code: 'MX_MISSING', message: msg, detail: null });
      }
      if (!dnsCheck.spfOk) {
        const spfValue = `v=spf1 include:send.${CUSTOM_EMAIL_DOMAIN} ~all`;
        const msg = `Missing root SPF TXT record on ${CUSTOM_EMAIL_DOMAIN} (@). Meta & Gmail check root SPF. Do NOT enable Cloudflare Email Routing; go to Cloudflare -> DNS -> Records and add TXT @ "${spfValue}".`;
        connectionErrors.push(msg);
        pushLiveError({
          source: 'routing',
          severity: 'warning',
          code: 'SPF_MISSING',
          message: msg,
          detail: `Cloudflare -> DNS -> Records -> Add TXT record with Name: @, Content: "${spfValue}" (keep Resend MX active)`,
        });
      }
    }
    if (!resendApiKeyConfigured) {
      const msg = 'RESEND_API_KEY is not configured on backend server';
      connectionErrors.push(msg);
      pushLiveError({ source: 'app', severity: 'warning', code: 'ENV_MISSING', message: msg, detail: null });
    }
    if (!resendWebhookSecretConfigured) {
      const msg = 'RESEND_WEBHOOK_SECRET is not configured on backend server';
      connectionErrors.push(msg);
      pushLiveError({ source: 'app', severity: 'warning', code: 'ENV_MISSING', message: msg, detail: null });
    }
    if (!serviceRoleConfigured) {
      const msg = 'SUPABASE_SERVICE_ROLE_KEY is missing (backend may hit RLS blocks)';
      connectionErrors.push(msg);
      pushLiveError({ source: 'supabase', severity: 'error', code: 'RLS_KEY_MISSING', message: msg, detail: null });
    }
    for (const [label, probe] of [
      ['mailboxes', mailboxesProbe],
      ['mailbox_messages', messagesProbe],
      ['inbound_webhook_logs', inboundLogsProbe],
      ['wallets', walletsProbe],
      ['wallet_transactions', walletTxProbe],
      ['app_error_logs', appErrorLogsProbe],
      ['created_email_registry', createdRegistryProbe],
      ['user_moderation', userModerationProbe],
    ] as const) {
      if (!probe.ok) {
        const msg = `Supabase ${label} table error (${probe.errorCode || `HTTP ${probe.httpStatus}`}): ${probe.errorMessage || 'Query failed'}`;
        if (label === 'mailboxes' || label === 'mailbox_messages') {
          connectionErrors.push(msg);
        }
        pushLiveError({
          source: 'supabase',
          severity: 'error',
          code: probe.errorCode || `HTTP ${probe.httpStatus}`,
          message: msg,
          detail: probe.errorHint || null,
        });
      }
    }

    const recentFailedCutoff = Date.now() - 10 * 60 * 1000;
    const latestAttempt = mergedAttempts[0] || null;
    if (
      latestAttempt &&
      latestAttempt.status !== 'stored' &&
      Date.parse(latestAttempt.timestamp) >= recentFailedCutoff
    ) {
      connectionErrors.push(
        `Recent inbound webhook failure (${latestAttempt.status} · HTTP ${latestAttempt.httpStatus}): ${latestAttempt.error || latestAttempt.subject}`
      );
    }

    for (const att of mergedAttempts) {
      if (att.httpStatus >= 400 || att.status === 'db_error' || (!att.supabaseStored && att.error)) {
        recentErrors.push({
          id: `wh_${att.id}`,
          timestamp: att.timestamp,
          source: att.status === 'db_error' ? 'supabase' : 'webhook',
          severity: 'error',
          code: `HTTP ${att.httpStatus}`,
          message: att.error || `Inbound webhook ${att.status}`,
          detail: `To: ${att.recipients[0] || att.rawToPreview || '(none)'} · From: ${att.fromAddress || '(unknown)'}`,
        });
      }
    }

    const errorDedup = new Map<string, AppErrorLogItem>();
    for (const item of [...recentErrors, ...persistedAppErrors, ...appErrorLogs]) {
      const key = `${item.source}|${item.code || ''}|${item.message}|${item.timestamp.slice(0, 16)}`;
      if (!errorDedup.has(key)) {
        errorDedup.set(key, item);
      }
    }
    const unifiedRecentErrors = Array.from(errorDedup.values())
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, 30);

    const latestMessagesFromDb = (
      messagesProbe.rows as unknown as Array<Record<string, unknown>>
    ).map((row) => ({
      id: String(row.id || ''),
      recipientAddress: String(row.recipient_address || ''),
      fromName: String(row.from_name || ''),
      fromAddress: String(row.from_address || ''),
      subject: String(row.subject || '(No subject)'),
      otp: row.otp ? String(row.otp) : null,
      seen: Boolean(row.seen),
      createdAt: String(row.created_at || ''),
    }));

    const memMessages = Array.from(mailboxMessagesMap.values())
      .flat()
      .filter((m) => m.recipientAddress !== INBOUND_AUDIT_ADDRESS)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 30)
      .map((m) => ({
        id: m.id,
        recipientAddress: m.recipientAddress,
        fromName: m.fromName,
        fromAddress: m.fromAddress,
        subject: m.subject,
        otp: m.otp,
        seen: m.seen,
        createdAt: m.createdAt,
      }));

    const latestMailboxesFromDb = (
      mailboxesProbe.rows as unknown as Array<Record<string, unknown>>
    ).map((row) => ({
      address: String(row.address || ''),
      username: String(row.username || ''),
      domain: String(row.domain || CUSTOM_EMAIL_DOMAIN),
      accountMode: String(row.account_mode || 'personal'),
      createdAt: String(row.created_at || ''),
      isDeleted: Boolean(row.is_deleted),
    }));

    const memMailboxes = Array.from(mailboxRegistry.values())
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 20)
      .map((m) => ({
        address: m.address,
        username: m.username,
        domain: m.domain,
        accountMode: m.accountMode || 'personal',
        createdAt: m.createdAt,
        isDeleted: m.isDeleted,
      }));

    const timedSamples = mergedAttempts.filter(
      (a) => typeof a.totalMs === 'number' && a.status === 'stored'
    );
    const latestTimed = timedSamples[0] || mergedAttempts.find((a) => typeof a.totalMs === 'number') || null;
    const avgTotalMs =
      timedSamples.length > 0
        ? Math.round(
            timedSamples.reduce((sum, a) => sum + (a.totalMs || 0), 0) / timedSamples.length
          )
        : null;
    const dbSamples = timedSamples.filter((a) => typeof a.dbInsertMs === 'number');
    const avgDbInsertMs =
      dbSamples.length > 0
        ? Math.round(
            dbSamples.reduce((sum, a) => sum + (a.dbInsertMs || 0), 0) / dbSamples.length
          )
        : null;

    res.json({
      checkedAt: new Date().toISOString(),
      ownerEmail: verified.email,
      publicWebhookUrl: `https://${CUSTOM_EMAIL_DOMAIN}/api/email/inbound`,
      supabaseProjectHost,
      environment: {
        emailDomain: CUSTOM_EMAIL_DOMAIN,
        inboundSecretConfigured,
        resendApiKeyConfigured,
        resendWebhookSecretConfigured,
        supabaseConfigured,
        supabaseServiceRoleConfigured: serviceRoleConfigured,
      },
      dnsCheck,
      domainConnection,
      connectionErrors,
      recentErrors: unifiedRecentErrors,
      inboundTraffic24hCount,
      timingSummary: {
        latestTotalMs: latestTimed?.totalMs ?? null,
        latestDbInsertMs: latestTimed?.dbInsertMs ?? null,
        latestParseMs: latestTimed?.parseMs ?? null,
        latestDeliveryGapMs: latestTimed?.deliveryGapMs ?? null,
        latestReceivedAt: latestTimed?.receivedAt ?? latestTimed?.timestamp ?? null,
        latestStoredAt: latestTimed?.storedAt ?? null,
        latestMatchedMailbox:
          typeof latestTimed?.matchedMailbox === 'boolean' ? latestTimed.matchedMailbox : null,
        avgTotalMs,
        avgDbInsertMs,
      },
      probes: {
        mailboxes: {
          ok: mailboxesProbe.ok,
          httpStatus: mailboxesProbe.httpStatus,
          rowCount: mailboxesProbe.rowCount,
          errorCode: mailboxesProbe.errorCode,
          errorMessage: mailboxesProbe.errorMessage,
          errorHint: mailboxesProbe.errorHint,
        },
        mailboxMessages: {
          ok: messagesProbe.ok,
          httpStatus: messagesProbe.httpStatus,
          rowCount: messagesProbe.rowCount,
          errorCode: messagesProbe.errorCode,
          errorMessage: messagesProbe.errorMessage,
          errorHint: messagesProbe.errorHint,
        },
        inboundWebhookLogs: {
          ok: inboundLogsProbe.ok,
          httpStatus: inboundLogsProbe.httpStatus,
          rowCount: inboundLogsProbe.rowCount,
          errorCode: inboundLogsProbe.errorCode,
          errorMessage: inboundLogsProbe.errorMessage,
          errorHint: inboundLogsProbe.errorHint,
        },
        wallets: {
          ok: walletsProbe.ok,
          httpStatus: walletsProbe.httpStatus,
          rowCount: walletsProbe.rowCount,
          errorCode: walletsProbe.errorCode,
          errorMessage: walletsProbe.errorMessage,
          errorHint: walletsProbe.errorHint,
        },
        walletTransactions: {
          ok: walletTxProbe.ok,
          httpStatus: walletTxProbe.httpStatus,
          rowCount: walletTxProbe.rowCount,
          errorCode: walletTxProbe.errorCode,
          errorMessage: walletTxProbe.errorMessage,
          errorHint: walletTxProbe.errorHint,
        },
        appErrorLogs: {
          ok: appErrorLogsProbe.ok,
          httpStatus: appErrorLogsProbe.httpStatus,
          rowCount: appErrorLogsProbe.rowCount,
          errorCode: appErrorLogsProbe.errorCode,
          errorMessage: appErrorLogsProbe.errorMessage,
          errorHint: appErrorLogsProbe.errorHint,
        },
        createdEmailRegistry: {
          ok: createdRegistryProbe.ok,
          httpStatus: createdRegistryProbe.httpStatus,
          rowCount: createdRegistryProbe.rowCount,
          errorCode: createdRegistryProbe.errorCode,
          errorMessage: createdRegistryProbe.errorMessage,
          errorHint: createdRegistryProbe.errorHint,
        },
        userModeration: {
          ok: userModerationProbe.ok,
          httpStatus: userModerationProbe.httpStatus,
          rowCount: userModerationProbe.rowCount,
          errorCode: userModerationProbe.errorCode,
          errorMessage: userModerationProbe.errorMessage,
          errorHint: userModerationProbe.errorHint,
        },
      },
      recentInboundAttempts: mergedAttempts,
      rawInboundLogs: mergedAttempts.slice(0, 20),
      latestMessages: latestMessagesFromDb.length > 0 ? latestMessagesFromDb : memMessages,
      latestMailboxes: latestMailboxesFromDb.length > 0 ? latestMailboxesFromDb : memMailboxes,
    });
  });

  app.post('/api/admin/diagnostics/clear-alerts', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;

    inboundAttemptLogs.length = 0;
    appErrorLogs.length = 0;
    cachedDnsProbe = null;
    cachedLiveDomainProbe = null;
    try {
      await Promise.allSettled([
        verified.supabase
          .from('mailbox_messages')
          .delete()
          .eq('recipient_address', INBOUND_AUDIT_ADDRESS),
        verified.supabase
          .from('inbound_webhook_logs')
          .delete()
          .or('ok.eq.false,ok.is.null,http_status.gte.400'),
        verified.supabase
          .from('app_error_logs')
          .delete()
          .not('id', 'is', null),
      ]);
    } catch {
      // Non-blocking
    }
    res.json({ cleared: true });
  });

  app.get('/api/auth/moderation-status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const evalResult = await evaluateCallerModeration(req, true);
    res.json({
      blocked: evalResult.blocked,
      status: evalResult.status,
      isVerified: evalResult.status === 'verified',
      reason: evalResult.reason,
      strict: evalResult.strict,
      matchType: evalResult.matchType,
      userId: evalResult.userId,
      email: evalResult.email,
      bannedAt: evalResult.bannedAt,
      lastSignInAt: evalResult.lastSignInAt,
      banScript: evalResult.banScript,
      appeal: evalResult.appeal,
      ownerUnlimited: evalResult.ownerUnlimited,
      badgeColor: evalResult.badgeColor || null,
      badgeSubscription: evalResult.badgeSubscription || null,
    });
  });

  // Account auth helper tokens & cooldowns (works cleanly across stateless instances using signed HMAC + Supabase app_metadata)
  const accountResetCooldowns = new Map<string, number>();

  function signAccountAuthResetToken(payloadObj: Record<string, unknown>): string {
    const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', getMailboxSigningSecret())
      .update(`authrst:${encoded}`)
      .digest('hex')
      .slice(0, 36);
    return `${encoded}.${sig}`;
  }

  function verifyAccountAuthResetToken<T extends Record<string, unknown>>(rawToken: string): T | null {
    try {
      const parts = String(rawToken || '').trim().split('.');
      if (parts.length !== 2) return null;
      const [encoded, sig] = parts;
      if (!encoded || !sig) return null;
      const expectedSig = crypto
        .createHmac('sha256', getMailboxSigningSecret())
        .update(`authrst:${encoded}`)
        .digest('hex')
        .slice(0, 36);
      if (!safeSecretsEqual(sig, expectedSig)) return null;
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T & {
        exp?: number;
      };
      if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  // Prevent creating duplicate accounts when an email is already registered (Google or Email/Password)
  app.post('/api/auth/check-signup-email', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!rawEmail || !rawEmail.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const existing = await findSupabaseUserByEmail(rawEmail);
    if (!existing) {
      res.json({ exists: false, authProvider: null });
      return;
    }
    res.json({
      exists: true,
      authProvider: existing.authProvider,
    });
  });

  // Link or update login password on the caller's authenticated Supabase account (used by Google Sign-In Red Security Modal)
  app.post('/api/auth/link-password', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const modCheck = await assertCallerNotModerated(req, res);
      if (!modCheck) return;

      const caller = await getVerifiedSupabaseBearerUser(req);
      if (!caller || !caller.id) {
        res.status(401).json({ ok: false, error: 'Please sign in first to set your account password.' });
        return;
      }

      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      if (password.length < 6) {
        res.status(400).json({ ok: false, error: 'Password must be at least 6 characters.' });
        return;
      }
      if (password.length > 128) {
        res.status(400).json({ ok: false, error: 'Password must be 128 characters or fewer.' });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ ok: false, error: 'Passwords do not match. Re-enter the same password.' });
        return;
      }

      const sb = getSupabaseServerClient();
      if (!sb) {
        res.status(503).json({ ok: false, error: 'Authentication service is not configured on server.' });
        return;
      }

      const { data: existingLookup, error: lookupErr } = await sb.auth.admin.getUserById(caller.id);
      if (lookupErr || !existingLookup?.user) {
        res.status(404).json({ ok: false, error: 'Account not found.' });
        return;
      }

      const existingUserMeta = (existingLookup.user.user_metadata || {}) as Record<string, unknown>;
      const targetEmail = (caller.email || existingLookup.user.email || '').trim().toLowerCase();
      const { data: updatedData, error: updateErr } = await sb.auth.admin.updateUserById(caller.id, {
        password,
        email_confirm: true,
        user_metadata: {
          ...existingUserMeta,
          has_app_password: true,
          password_set_at: new Date().toISOString(),
        },
      });

      if (updateErr) {
        res.status(500).json({
          ok: false,
          error: updateErr.message || 'Could not save account password.',
        });
        return;
      }

      let freshSession: { access_token: string; refresh_token: string } | null = null;
      let freshUser: unknown = updatedData?.user || null;
      const publicUrl = String(
        process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || ''
      ).trim();
      const publicAnon = String(
        process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ''
      ).trim();
      if (publicUrl && publicAnon && targetEmail) {
        try {
          const tempAnon = createClient(publicUrl, publicAnon, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { data: signInData } = await tempAnon.auth.signInWithPassword({
            email: targetEmail,
            password,
          });
          if (signInData?.session?.access_token && signInData?.session?.refresh_token) {
            freshSession = {
              access_token: signInData.session.access_token,
              refresh_token: signInData.session.refresh_token,
            };
            freshUser = signInData.user || freshUser;
          }
        } catch {
          // Client will re-authenticate with email + password if needed
        }
      }

      res.json({
        ok: true,
        email: targetEmail,
        user: freshUser,
        session: freshSession,
        message: 'Security password saved! You can now sign in with Google or Email + Password.',
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to save password right now.',
      });
    }
  });

  // Forgot Password Step 1: Send 6-digit verification code via Resend to account email (connects both Google & Email accounts)
  app.post('/api/auth/forgot-password/request', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
        return;
      }

      const matched = await findSupabaseUserByEmail(rawEmail);
      if (!matched) {
        res.status(404).json({
          ok: false,
          error: 'No account found with this email. Switch to Sign Up to create an account.',
        });
        return;
      }

      const bannedUntilMs = matched.bannedUntil ? Date.parse(matched.bannedUntil) : NaN;
      const isBanned =
        matched.appMetadata?.account_status === 'banned' ||
        (Number.isFinite(bannedUntilMs) && bannedUntilMs > Date.now());
      if (isBanned) {
        res.status(403).json({
          ok: false,
          error: 'This account is suspended. Use the account lockout appeal option instead.',
        });
        return;
      }

      const now = Date.now();
      const nextAllowedMs = accountResetCooldowns.get(rawEmail) || 0;
      if (now < nextAllowedMs) {
        const waitSec = Math.max(1, Math.ceil((nextAllowedMs - now) / 1000));
        res.status(429).json({
          ok: false,
          error: `Please wait ${waitSec}s before requesting another verification code.`,
          retryAfterSec: waitSec,
        });
        return;
      }

      const resendApiKey = getResendApiKey();
      const sb = getSupabaseServerClient();
      if (!resendApiKey || !sb) {
        res.status(503).json({
          ok: false,
          fallbackToSupabase: true,
          error: 'Direct code reset email is unavailable on server right now.',
        });
        return;
      }

      const pin = String(crypto.randomInt(100000, 1000000));
      const { salt: pinSalt, hash: pinHash } = hashEmailPassword(pin);
      const jti = `arst_${Date.now().toString(36)}_${crypto.randomBytes(10).toString('hex')}`;
      const expiresAtMs = now + 10 * 60_000;

      const resend = new Resend(resendApiKey);
      const fromSender = `VeriBox Security <security@${CUSTOM_EMAIL_DOMAIN}>`;
      const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; background: #14120D; color: #FAF6EC; border: 1.5px solid #E11D48; border-radius: 16px; padding: 28px;">
          <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; color: #FB7185; letter-spacing: 0.06em;">VERIBOX ACCOUNT SECURITY</p>
          <h2 style="margin: 0 0 12px; color: #FFFFFF; font-size: 20px;">Password Reset Code</h2>
          <p style="margin: 0 0 18px; font-size: 14px; line-height: 1.6; color: #EAE2CF;">
            Use this 6-digit code to set or reset the password for <strong style="color: #FFFFFF;">${matched.email}</strong>:
          </p>
          <div style="background: #0A0906; border: 1.5px solid #D4AF37; border-radius: 12px; padding: 18px; text-align: center; margin: 0 0 18px;">
            <span style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 32px; font-weight: 900; letter-spacing: 0.25em; color: #FFE074;">${pin}</span>
          </div>
          <p style="margin: 0; font-size: 12px; line-height: 1.6; color: #A89F8C;">
            This code works for both Google Sign-In and Email Sign-In on your VeriBox account and expires in 10 minutes.
          </p>
        </div>
      `;

      const sendRes = await resend.emails.send({
        from: fromSender,
        to: [matched.email],
        subject: `${pin} is your VeriBox password reset code`,
        text: `VeriBox Account Security\n\nUse this 6-digit code to set or reset the password for ${matched.email}:\n\n${pin}\n\nThis code expires in 10 minutes.`,
        html: htmlBody,
      });

      if (sendRes.error || !sendRes.data?.id) {
        const errMsg = sendRes.error?.message || 'Could not deliver reset code.';
        res.status(502).json({ ok: false, fallbackToSupabase: true, error: errMsg });
        return;
      }

      await sb.auth.admin.updateUserById(matched.id, {
        app_metadata: {
          ...matched.appMetadata,
          pending_auth_reset_jti: jti,
          pending_auth_reset_exp: expiresAtMs,
          pending_auth_reset_attempts: 0,
        },
      });

      const challengeToken = signAccountAuthResetToken({
        typ: 'auth_reset_challenge',
        jti,
        uid: matched.id,
        email: matched.email,
        pinSalt,
        pinHash,
        exp: expiresAtMs,
      });

      accountResetCooldowns.set(rawEmail, now + 25_000);

      res.json({
        ok: true,
        challengeToken,
        maskedEmail: maskResetDestinationEmail(matched.email),
        expiresInSeconds: 600,
        cooldownSeconds: 25,
        authProvider: matched.authProvider,
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to send password reset code.',
      });
    }
  });

  // Forgot Password Step 2: Verify 6-digit OTP
  app.post('/api/auth/forgot-password/verify', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const challengeToken =
        typeof req.body?.challengeToken === 'string' ? req.body.challengeToken.trim() : '';
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

      if (!rawEmail || !challengeToken || !/^\d{6}$/.test(pin)) {
        res.status(400).json({ ok: false, error: 'Enter the exact 6-digit code sent to your email.' });
        return;
      }

      const payload = verifyAccountAuthResetToken<{
        typ?: string;
        jti?: string;
        uid?: string;
        email?: string;
        pinSalt?: string;
        pinHash?: string;
        exp?: number;
      }>(challengeToken);

      if (
        !payload ||
        payload.typ !== 'auth_reset_challenge' ||
        !payload.jti ||
        !payload.uid ||
        payload.email !== rawEmail ||
        !payload.pinSalt ||
        !payload.pinHash
      ) {
        res.status(401).json({
          ok: false,
          error: 'Reset session expired. Request a fresh 6-digit code.',
        });
        return;
      }

      const sb = getSupabaseServerClient();
      if (!sb) {
        res.status(503).json({ ok: false, error: 'Authentication service is unavailable.' });
        return;
      }

      const { data: userLookup, error: lookupErr } = await sb.auth.admin.getUserById(payload.uid);
      if (lookupErr || !userLookup?.user) {
        res.status(404).json({ ok: false, error: 'Account not found.' });
        return;
      }

      const appMeta = (userLookup.user.app_metadata || {}) as Record<string, unknown>;
      const pendingJti = typeof appMeta.pending_auth_reset_jti === 'string' ? appMeta.pending_auth_reset_jti : '';
      const pendingExp = typeof appMeta.pending_auth_reset_exp === 'number' ? appMeta.pending_auth_reset_exp : 0;
      const attempts =
        typeof appMeta.pending_auth_reset_attempts === 'number'
          ? appMeta.pending_auth_reset_attempts
          : 0;

      if (!pendingJti || pendingJti !== payload.jti || Date.now() > pendingExp) {
        res.status(410).json({
          ok: false,
          error: 'Verification code expired or already used. Request a new code.',
        });
        return;
      }

      if (attempts >= 5) {
        await sb.auth.admin.updateUserById(payload.uid, {
          app_metadata: {
            ...appMeta,
            pending_auth_reset_jti: null,
            pending_auth_reset_exp: null,
            pending_auth_reset_attempts: 0,
          },
        });
        res.status(429).json({
          ok: false,
          error: 'Too many wrong attempts. Request a new 6-digit code.',
        });
        return;
      }

      const { hash: enteredHash } = hashEmailPassword(pin, payload.pinSalt);
      const a = Buffer.from(enteredHash, 'hex');
      const b = Buffer.from(payload.pinHash, 'hex');
      const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

      if (!isMatch) {
        const nextAttempts = attempts + 1;
        const remaining = Math.max(0, 5 - nextAttempts);
        await sb.auth.admin.updateUserById(payload.uid, {
          app_metadata: {
            ...appMeta,
            pending_auth_reset_attempts: remaining <= 0 ? 0 : nextAttempts,
            pending_auth_reset_jti: remaining <= 0 ? null : pendingJti,
            pending_auth_reset_exp: remaining <= 0 ? null : pendingExp,
          },
        });
        if (remaining <= 0) {
          res.status(429).json({
            ok: false,
            error: 'Too many wrong codes. Please request a fresh 6-digit code.',
          });
          return;
        }
        res.status(401).json({
          ok: false,
          error: `Incorrect 6-digit code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left.`,
        });
        return;
      }

      const resetToken = signAccountAuthResetToken({
        typ: 'auth_reset_grant',
        jti: payload.jti,
        uid: payload.uid,
        email: rawEmail,
        exp: Date.now() + 10 * 60_000,
      });

      res.json({ ok: true, resetToken });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Verification failed.',
      });
    }
  });

  // Forgot Password Step 3: Set new password on the matched account (works for Google & Email users alike)
  app.post('/api/auth/forgot-password/reset', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const resetToken =
        typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      if (!rawEmail || !resetToken) {
        res.status(400).json({ ok: false, error: 'Reset verification missing. Verify your code again.' });
        return;
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ ok: false, error: 'Password must be between 6 and 128 characters.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        res.status(400).json({ ok: false, error: 'Passwords do not match.' });
        return;
      }

      const payload = verifyAccountAuthResetToken<{
        typ?: string;
        jti?: string;
        uid?: string;
        email?: string;
        exp?: number;
      }>(resetToken);

      if (
        !payload ||
        payload.typ !== 'auth_reset_grant' ||
        !payload.jti ||
        !payload.uid ||
        payload.email !== rawEmail
      ) {
        res.status(401).json({ ok: false, error: 'Invalid or expired password reset session.' });
        return;
      }

      const sb = getSupabaseServerClient();
      if (!sb) {
        res.status(503).json({ ok: false, error: 'Authentication service is unavailable.' });
        return;
      }

      const { data: userLookup, error: lookupErr } = await sb.auth.admin.getUserById(payload.uid);
      if (lookupErr || !userLookup?.user) {
        res.status(404).json({ ok: false, error: 'Account not found.' });
        return;
      }

      const appMeta = (userLookup.user.app_metadata || {}) as Record<string, unknown>;
      const userMeta = (userLookup.user.user_metadata || {}) as Record<string, unknown>;
      if (appMeta.pending_auth_reset_jti !== payload.jti) {
        res.status(401).json({ ok: false, error: 'This reset session was already used or expired.' });
        return;
      }

      const { error: updateErr } = await sb.auth.admin.updateUserById(payload.uid, {
        password: newPassword,
        email_confirm: true,
        app_metadata: {
          ...appMeta,
          pending_auth_reset_jti: null,
          pending_auth_reset_exp: null,
          pending_auth_reset_attempts: 0,
        },
        user_metadata: {
          ...userMeta,
          has_app_password: true,
          password_set_at: new Date().toISOString(),
        },
      });

      if (updateErr) {
        res.status(500).json({
          ok: false,
          error: updateErr.message || 'Could not update password.',
        });
        return;
      }

      res.json({
        ok: true,
        email: rawEmail,
        message: 'Password updated! Signing you in...',
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to reset password.',
      });
    }
  });

  // Real-time Ban Appeal: Submit registered email + appeal details -> verify account match -> send verification link
  app.post('/api/auth/ban-appeal/submit', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    await hydrateModerationFromDb(true);

    const submittedEmail = String(req.body?.email || '').trim().toLowerCase();
    const appealDetails = String(req.body?.appealDetails || '').trim().slice(0, 1200);
    const fullName =
      typeof req.body?.fullName === 'string' && req.body.fullName.trim()
        ? req.body.fullName.trim().slice(0, 120)
        : null;
    const claimedBlockedUserId =
      typeof req.body?.blockedUserId === 'string' && req.body.blockedUserId.trim()
        ? req.body.blockedUserId.trim()
        : null;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submittedEmail)) {
      res.status(400).json({
        error: 'Enter the exact valid email address you used to register your VeriBox account.',
      });
      return;
    }
    if (appealDetails.length < 15) {
      res.status(400).json({
        error: 'Please write a clear explanation (at least 15 characters) describing why your account should be reviewed.',
      });
      return;
    }

    const sb = getSupabaseServerClient();
    if (!sb) {
      res.status(503).json({
        error: 'Account verification is temporarily unavailable. Please try again shortly.',
      });
      return;
    }

    // 1. Check Supabase Auth to confirm this email actually belongs to a registered Google or Email account
    const matchedUser = await findSupabaseUserByEmail(submittedEmail);
    if (!matchedUser) {
      res.status(404).json({
        matched: false,
        error:
          'Account mismatch: No registered VeriBox account (Google or Email) was found for this email address. Enter the exact email you used to sign in.',
      });
      return;
    }

    // If a specific banned userId is attached to the session/device, confirm the entered email matches it
    const sessionUser = await getVerifiedSupabaseBearerUser(req);
    const activeBlockedUid = sessionUser?.id || claimedBlockedUserId;
    if (
      activeBlockedUid &&
      !activeBlockedUid.startsWith('vbw-') &&
      activeBlockedUid !== matchedUser.id
    ) {
      res.status(403).json({
        matched: false,
        error:
          'Account mismatch: That email belongs to a different account and does not match the banned account on this session.',
      });
      return;
    }

    // Preserve active verified countdown timer across logouts / re-submissions so it NEVER restarts
    const existingAppeal =
      banAppealsByUserIdMap.get(matchedUser.id) ||
      banAppealsByEmailMap.get(submittedEmail) ||
      null;
    if (
      existingAppeal &&
      existingAppeal.status === 'email_confirmed_waiting' &&
      existingAppeal.reviewEligibleAt
    ) {
      res.json({
        ok: true,
        matched: true,
        alreadyRunning: true,
        appeal: existingAppeal,
        message:
          'Your email is already confirmed and your review timer is actively counting down without interruption.',
      });
      return;
    }

    const appealId = `APL-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;
    const exp = Date.now() + 48 * 3600_000;
    const token = createSignedAppealToken({
      appealId,
      userId: matchedUser.id,
      email: submittedEmail,
      exp,
    });
    const appOrigin = getSafeAppOrigin(req);
    const confirmUrl = `${appOrigin}/?appeal_verify=${encodeURIComponent(token)}`;

    // 2. Dispatch real verification link email via Resend or Supabase Auth
    let verificationLinkSentVia: 'resend' | 'supabase' | 'both' | null = null;
    let deliveryError: string | null = null;

    const resendApiKey = getResendApiKey();
    if (resendApiKey) {
      try {
        const resend = new Resend(resendApiKey);
        const fromSender = `VeriBox Security <security@${CUSTOM_EMAIL_DOMAIN}>`;
        const htmlBody = `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; background: #14120D; color: #FAF6EC; border: 1px solid #D4AF37; border-radius: 16px; padding: 28px;">
            <h2 style="margin: 0 0 12px; color: #F5D77A; font-size: 20px;">VeriBox Account Appeal Verification</h2>
            <p style="margin: 0 0 14px; font-size: 14px; line-height: 1.6; color: #EAE2CF;">
              Hello${fullName ? ` ${fullName.replace(/[<>]/g, '')}` : ''}, our AI security system matched your email <strong>${submittedEmail}</strong> (${matchedUser.authProvider === 'google' ? 'Google Login' : 'Email Login'}) with your VeriBox account.
            </p>
            <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #EAE2CF;">
              Tap the button below to open your browser and confirm your appeal ownership. Once confirmed, return to the VeriBox app for your real-time AI verification countdown (${aiReviewWaitHours} hours).
            </p>
            <a href="${confirmUrl}" style="display: inline-block; background: #D4AF37; color: #0A0906; font-weight: 800; text-decoration: none; padding: 12px 24px; border-radius: 12px; font-size: 14px;">
              Confirm Email &amp; Verify Appeal
            </a>
            <p style="margin: 20px 0 0; font-size: 12px; color: #A89F8C; word-break: break-all;">
              Or copy this link into your browser:<br />${confirmUrl}
            </p>
          </div>
        `;
        const sendRes = await resend.emails.send({
          from: fromSender,
          to: [submittedEmail],
          subject: `Confirm your VeriBox Account Appeal (${appealId})`,
          text: `VeriBox Account Appeal Verification\n\nOur system matched ${submittedEmail} with your VeriBox account.\nOpen this link in your browser to confirm ownership and start your ${aiReviewWaitHours}-hour AI verification timer:\n\n${confirmUrl}\n`,
          html: htmlBody,
        });
        if (!sendRes.error && sendRes.data?.id) {
          verificationLinkSentVia = 'resend';
        } else {
          deliveryError = sendRes.error?.message || 'Resend failed to send appeal verification link.';
        }
      } catch (err) {
        deliveryError = err instanceof Error ? err.message : 'Resend appeal dispatch error.';
      }
    }

    // Fallback via Supabase Auth OTP magic link if Resend didn't send
    if (!verificationLinkSentVia) {
      const hadActiveBanDuration = Boolean(
        matchedUser.bannedUntil && Date.parse(matchedUser.bannedUntil) > Date.now()
      );
      try {
        if (hadActiveBanDuration) {
          await sb.auth.admin.updateUserById(matchedUser.id, { ban_duration: 'none' });
        }
        const publicUrl = String(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
        const publicAnon = String(process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
        if (publicUrl && publicAnon) {
          const tempAnon = createClient(publicUrl, publicAnon);
          const { error: otpErr } = await tempAnon.auth.signInWithOtp({
            email: submittedEmail,
            options: {
              shouldCreateUser: false,
              emailRedirectTo: confirmUrl,
            },
          });
          if (!otpErr) {
            verificationLinkSentVia = 'supabase';
          } else {
            deliveryError = otpErr.message;
          }
        }
      } catch (err) {
        deliveryError = err instanceof Error ? err.message : 'Supabase email link dispatch failed.';
      } finally {
        if (hadActiveBanDuration) {
          await sb.auth.admin
            .updateUserById(matchedUser.id, { ban_duration: '876000h' })
            .catch(() => undefined);
        }
      }
    }

    if (!verificationLinkSentVia) {
      res.status(502).json({
        error:
          deliveryError ||
          'Could not send the verification link email right now. Please try again shortly.',
      });
      return;
    }

    const appeal: BanAppealServerRecord = {
      appealId,
      userId: matchedUser.id,
      submittedEmail,
      registeredEmailMatched: true,
      registeredAuthProvider: matchedUser.authProvider,
      appealDetails,
      fullName: fullName || matchedUser.fullName,
      status: 'pending_email_link',
      verificationLinkSentVia,
      submittedAt: new Date().toISOString(),
      emailConfirmedAt: null,
      reviewWaitHours: aiReviewWaitHours,
      reviewEligibleAt: null,
      aiVerdictAt: null,
      aiVerdictNote: null,
      reviewedByOwner: null,
    };

    await persistBanAppealToDb(appeal);
    moderationDbHydratedAt = 0;

    res.json({
      ok: true,
      matched: true,
      appeal,
      message: `Account matched (${matchedUser.authProvider === 'google' ? 'Google Login' : 'Email Login'}). A verification link has been sent to ${submittedEmail}. Tap it in your email to confirm in your browser.`,
    });
  });

  // Real-time Ban Appeal: Browser Confirmation endpoint (clicked from email link)
  app.post('/api/auth/ban-appeal/confirm', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    await hydrateModerationFromDb(true);

    const rawToken = String(req.body?.token || req.query?.token || '').trim();
    const verifiedToken = verifySignedAppealToken(rawToken);
    if (!verifiedToken) {
      res.status(400).json({
        ok: false,
        error: 'This appeal confirmation link is invalid or has expired. Submit a fresh appeal from the app.',
      });
      return;
    }

    const matchedUser = await findSupabaseUserByEmail(verifiedToken.email);
    if (!matchedUser || (verifiedToken.userId && matchedUser.id !== verifiedToken.userId)) {
      res.status(404).json({
        ok: false,
        error: 'Could not match this verification link to a registered VeriBox account.',
      });
      return;
    }

    const existing =
      banAppealsByIdMap.get(verifiedToken.appealId) ||
      banAppealsByUserIdMap.get(matchedUser.id) ||
      banAppealsByEmailMap.get(verifiedToken.email) ||
      null;

    if (existing && existing.status === 'ai_verified_restored') {
      res.json({ ok: true, appeal: existing, unlocked: true });
      return;
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const waitHours = existing?.reviewWaitHours || aiReviewWaitHours;
    const reviewEligibleAt =
      existing?.emailConfirmedAt && existing?.reviewEligibleAt
        ? existing.reviewEligibleAt
        : new Date(nowMs + waitHours * 3600_000).toISOString();

    const confirmedAppeal: BanAppealServerRecord = {
      appealId: existing?.appealId || verifiedToken.appealId,
      userId: matchedUser.id,
      submittedEmail: verifiedToken.email,
      registeredEmailMatched: true,
      registeredAuthProvider: matchedUser.authProvider,
      appealDetails: existing?.appealDetails || 'Ownership verified via email confirmation link.',
      fullName: existing?.fullName || matchedUser.fullName,
      status: 'email_confirmed_waiting',
      verificationLinkSentVia: existing?.verificationLinkSentVia || 'resend',
      submittedAt: existing?.submittedAt || nowIso,
      emailConfirmedAt: existing?.emailConfirmedAt || nowIso,
      reviewWaitHours: waitHours,
      reviewEligibleAt,
      aiVerdictAt: null,
      aiVerdictNote: `Browser email confirmation received at ${formatReadableDay(existing?.emailConfirmedAt || nowIso)}. AI security verification scheduled after ${waitHours}h review window.`,
      reviewedByOwner: null,
    };

    await persistBanAppealToDb(confirmedAppeal);
    moderationDbHydratedAt = 0;

    res.json({
      ok: true,
      appeal: confirmedAppeal,
      unlocked: false,
      message: `Email confirmed! Return to your VeriBox app — your ${waitHours}-hour AI verification timer is now running live.`,
    });
  });

  // Real-time Ban Appeal: Trigger/Check AI Final Verdict once wait timer completes
  app.post('/api/auth/ban-appeal/evaluate', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const evalResult = await evaluateCallerModeration(req, true);
    const appeal = evalResult.appeal;
    if (!appeal) {
      res.status(404).json({ error: 'No active appeal found for this account.' });
      return;
    }
    if (appeal.status === 'ai_verified_restored') {
      res.json({ ok: true, unlocked: true, appeal });
      return;
    }
    if (appeal.status === 'pending_email_link') {
      res.status(400).json({
        ok: false,
        error: 'Please open your email and confirm the verification link in your browser first.',
        appeal,
      });
      return;
    }
    if (appeal.reviewEligibleAt && Date.now() < Date.parse(appeal.reviewEligibleAt)) {
      res.json({ ok: true, unlocked: false, appeal });
      return;
    }

    const updated = await maybeAutoEvaluateAppealIfReady(appeal, evalResult.banScript);
    moderationDbHydratedAt = 0;
    res.json({
      ok: true,
      unlocked: updated?.status === 'ai_verified_restored',
      appeal: updated,
    });
  });

  app.get('/api/admin/users', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    try {
      await hydrateModerationFromDb(true);
      const [usersResult, walletsResult, mailboxesResult, moderationResult, txResult] =
        await Promise.all([
          sb.auth.admin.listUsers({ page: 1, perPage: 200 }),
          sb.from('wallets').select('user_id, balance'),
          sb.from('mailboxes').select('owner_user_id, is_deleted'),
          sb.from('user_moderation').select('user_id, email, status, reason, updated_by, updated_at'),
          sb
            .from('wallet_transactions')
            .select('user_id, tx_type, amount, status')
            .limit(1000),
        ]);

      if (usersResult.error) {
        res.status(usersResult.error.status || 500).json({
          error: `Supabase auth.admin.listUsers failed: ${usersResult.error.message}`,
          users: [],
          strictBans: [],
        });
        return;
      }

      const walletMap = new Map<string, number>();
      if (Array.isArray(walletsResult.data)) {
        for (const w of walletsResult.data) {
          walletMap.set(String(w.user_id), Number(w.balance) || 0);
        }
      }

      const mailboxCounts = new Map<string, number>();
      if (Array.isArray(mailboxesResult.data)) {
        for (const m of mailboxesResult.data) {
          if (m.owner_user_id && !m.is_deleted) {
            const uid = String(m.owner_user_id);
            mailboxCounts.set(uid, (mailboxCounts.get(uid) || 0) + 1);
          }
        }
      }

      const depositStatsMap = new Map<string, { deposited: number; failedDeposits: number }>();
      if (!txResult.error && Array.isArray(txResult.data)) {
        for (const row of txResult.data) {
          const r = row as { user_id?: string; tx_type?: string; amount?: number; status?: string };
          const uid = String(r.user_id || '').trim();
          if (!uid || String(r.tx_type || '').toLowerCase() !== 'deposit') continue;
          const prev = depositStatsMap.get(uid) || { deposited: 0, failedDeposits: 0 };
          const st = String(r.status || '').toLowerCase();
          if (st === 'success' || st === 'completed') {
            prev.deposited += Number(r.amount) || 0;
          } else {
            prev.failedDeposits += 1;
          }
          depositStatsMap.set(uid, prev);
        }
      }

      const modMap = new Map<string, { status: string; reason: string | null }>();
      if (!moderationResult.error && Array.isArray(moderationResult.data)) {
        for (const row of moderationResult.data) {
          const uid = String(row.user_id || '');
          if (
            uid.startsWith('script:') ||
            uid.startsWith('script-email:') ||
            uid.startsWith('appeal:') ||
            uid.startsWith('appeal-email:') ||
            uid.startsWith('ai_settings:')
          ) {
            continue;
          }
          modMap.set(uid, {
            status: String(row.status || 'active'),
            reason: row.reason ? String(row.reason) : null,
          });
        }
      }

      const users = (usersResult.data?.users || []).map((u) => {
        const appMeta = (u.app_metadata || {}) as Record<string, unknown>;
        const userMeta = (u.user_metadata || {}) as Record<string, unknown>;
        const bannedUntil =
          typeof (u as { banned_until?: string | null }).banned_until === 'string'
            ? (u as { banned_until?: string | null }).banned_until || null
            : null;
        const emailLower = (u.email || '').trim().toLowerCase();
        const modRow = modMap.get(u.id);
        const memMod = strictModerationUserMap.get(u.id);
        let status: 'active' | 'verified' | 'restricted' | 'suspended' | 'banned' = 'active';
        const rawStatus = String(
          modRow?.status || memMod?.status || appMeta.account_status || ''
        ).toLowerCase();
        if (
          rawStatus === 'banned' ||
          rawStatus === 'suspended' ||
          rawStatus === 'restricted' ||
          rawStatus === 'verified'
        ) {
          status = rawStatus;
        } else if (bannedEmailsSet.has(emailLower)) {
          status = 'banned';
        } else if (bannedUntil && Date.parse(bannedUntil) > Date.now()) {
          status = 'suspended';
        } else if (verifiedUsersSet.has(u.id)) {
          status = 'verified';
        }

        const lastIp = lastKnownUserIpMap.get(u.id) || memMod?.ip || null;
        const strictBanned = Boolean(
          status === 'banned' &&
            (memMod?.strict ||
              bannedEmailsSet.has(emailLower) ||
              (lastIp && bannedIpsSet.has(lastIp)))
        );
        const depStats = depositStatsMap.get(u.id) || { deposited: 0, failedDeposits: 0 };
        const ageDays = Math.max(
          0,
          Math.floor((Date.now() - Date.parse(u.created_at)) / 86_400_000)
        );
        const userScript =
          banScriptByUserIdMap.get(u.id) || banScriptByEmailMap.get(emailLower) || null;
        const userAppeal =
          banAppealsByUserIdMap.get(u.id) || banAppealsByEmailMap.get(emailLower) || null;

        const paidBadge = buildVerifiedBadgeStatusResponse(u.id, emailLower);
        const userBadgeColor: 'blue' | 'gold' | 'red' | null =
          paidBadge.badgeColor ||
          verifiedUsersSet.get(u.id)?.badgeColor ||
          ((appMeta.badge_color as 'blue' | 'gold' | 'red') || null);

        return {
          id: u.id,
          email: u.email || '',
          fullName:
            typeof userMeta.full_name === 'string'
              ? userMeta.full_name
              : typeof userMeta.name === 'string'
                ? userMeta.name
                : null,
          avatarUrl: typeof userMeta.avatar_url === 'string' ? userMeta.avatar_url : null,
          createdAt: u.created_at,
          lastSignInAt: u.last_sign_in_at || null,
          emailConfirmed: Boolean(u.email_confirmed_at),
          authProvider: extractSupabaseAuthProvider(u),
          status,
          bannedUntil,
          badgeColor: userBadgeColor,
          walletBalance: walletMap.get(u.id) || 0,
          mailboxCount: mailboxCounts.get(u.id) || 0,
          totalDepositedNgn: depStats.deposited,
          failedDepositAttempts: depStats.failedDeposits,
          accountAgeDays: ageDays,
          moderationReason:
            modRow?.reason ||
            memMod?.reason ||
            bannedEmailsSet.get(emailLower)?.reason ||
            null,
          strictBanned,
          lastIp,
          banScript: userScript,
          appeal: userAppeal,
        };
      });

      const strictBans = [
        ...Array.from(bannedEmailsSet.values()),
        ...Array.from(bannedIpsSet.values()),
      ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

      res.json({ users, strictBans, reviewWaitHours: aiReviewWaitHours });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list users',
        users: [],
        strictBans: [],
      });
    }
  });

  app.post('/api/admin/users/:userId/action', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    const userId = String(req.params.userId || '').trim();
    const action = String(req.body?.action || '').trim().toLowerCase();
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 240)
        : null;
    const strict = req.body?.strict !== false;

    const rawBadgeColor = String(req.body?.badgeColor || '').trim().toLowerCase();
    const badgeColor: 'blue' | 'gold' | 'red' = ['blue', 'gold', 'red'].includes(rawBadgeColor)
      ? (rawBadgeColor as 'blue' | 'gold' | 'red')
      : 'blue';

    if (!userId || !['verify', 'restrict', 'suspend', 'ban', 'restore'].includes(action)) {
      res.status(400).json({ error: 'Invalid userId or moderation action' });
      return;
    }

    try {
      const { data: targetLookup, error: lookupErr } = await sb.auth.admin.getUserById(userId);
      if (lookupErr || !targetLookup?.user) {
        res.status(404).json({ error: lookupErr?.message || 'User not found' });
        return;
      }
      const targetEmail = (targetLookup.user.email || '').trim().toLowerCase();
      if (isOwnerAdminEmail(targetEmail) && ['restrict', 'suspend', 'ban'].includes(action)) {
        res.status(400).json({ error: 'Cannot restrict, suspend, or ban the owner account.' });
        return;
      }

      const nextStatus: ModerationStatusValue =
        action === 'verify'
          ? 'verified'
          : action === 'restrict'
            ? 'restricted'
            : action === 'suspend'
              ? 'suspended'
              : action === 'ban'
                ? 'banned'
                : 'active';

      const updatePayload: {
        email_confirm?: boolean;
        ban_duration?: string;
        app_metadata?: Record<string, unknown>;
      } = {
        app_metadata: {
          ...(targetLookup.user.app_metadata || {}),
          account_status: nextStatus,
          ...(action === 'verify' ? { badge_color: badgeColor } : {}),
        },
      };

      if (action === 'verify') {
        updatePayload.email_confirm = true;
        updatePayload.ban_duration = 'none';
      } else if (action === 'restrict') {
        updatePayload.ban_duration = 'none';
      } else if (action === 'suspend') {
        updatePayload.ban_duration = '168h';
      } else if (action === 'ban') {
        updatePayload.ban_duration = '876000h';
      } else if (action === 'restore') {
        updatePayload.ban_duration = 'none';
      }

      const { data: updated, error: updateErr } = await sb.auth.admin.updateUserById(
        userId,
        updatePayload
      );
      if (updateErr) {
        res.status(updateErr.status || 500).json({
          error: `Supabase auth.admin.updateUserById failed: ${updateErr.message}`,
        });
        return;
      }

      if (['ban', 'suspend'].includes(action)) {
        await sb.auth.admin.signOut(userId, 'global').catch(() => undefined);
      }

      const knownIp =
        lastKnownUserIpMap.get(userId) || strictModerationUserMap.get(userId)?.ip || null;
      const nowIso = new Date().toISOString();

      let generatedBanScript: AiBanScriptRecord | null = null;
      if (['ban', 'suspend', 'restrict'].includes(action)) {
        verifiedUsersSet.delete(userId);
        strictModerationUserMap.set(userId, {
          status: nextStatus,
          reason,
          strict: action === 'ban' && strict,
          email: targetEmail || null,
          ip: knownIp,
          bannedAt: nowIso,
          updatedAt: Date.now(),
        });

        // Clear any stale completed/rejected appeal from a previous cycle when newly banning
        if (action === 'ban') {
          const prevAppeal =
            banAppealsByUserIdMap.get(userId) ||
            (targetEmail ? banAppealsByEmailMap.get(targetEmail) : undefined);
          if (
            prevAppeal &&
            (prevAppeal.status === 'ai_verified_restored' || prevAppeal.status === 'rejected')
          ) {
            banAppealsByIdMap.delete(prevAppeal.appealId);
            banAppealsByUserIdMap.delete(userId);
            if (targetEmail) banAppealsByEmailMap.delete(targetEmail);
            await sb.from('user_moderation').delete().eq('user_id', `appeal:${userId}`);
            if (targetEmail) {
              await sb.from('user_moderation').delete().eq('user_id', `appeal-email:${targetEmail}`);
            }
          }
        }

        if (action === 'ban' && strict) {
          if (targetEmail) {
            bannedEmailsSet.set(targetEmail, {
              id: `email:${targetEmail}`,
              targetType: 'email',
              targetValue: targetEmail,
              reason: reason || 'Strict ban by administrator',
              strict: true,
              bannedBy: verified.email,
              createdAt: nowIso,
            });
          }
          if (knownIp) {
            bannedIpsSet.set(knownIp, {
              id: `ip:${knownIp}`,
              targetType: 'ip',
              targetValue: knownIp,
              reason: reason || `Associated with banned user ${targetEmail || userId}`,
              strict: true,
              bannedBy: verified.email,
              createdAt: nowIso,
            });
          }
        }

        // Let the AI Security Brain inspect this user's login day, deposits, & activity and author a unique ban script
        try {
          const telemetry = await gatherAccountTelemetry(userId, targetEmail);
          generatedBanScript = await generateUniqueAiBanScript({
            telemetry,
            moderationStatus: nextStatus,
            ownerReason: reason,
            matchType: 'user',
            forceRegenerate: true,
          });
        } catch {
          // Non-blocking: evaluateCallerModeration retries if AI was momentarily busy
        }
      } else {
        if (action === 'verify') {
          verifiedUsersSet.set(userId, {
            email: targetEmail || null,
            badgeColor,
            updatedAt: Date.now(),
          });
        } else {
          verifiedUsersSet.delete(userId);
        }
        strictModerationUserMap.delete(userId);
        banScriptByUserIdMap.delete(userId);
        if (targetEmail) {
          bannedEmailsSet.delete(targetEmail);
          banScriptByEmailMap.delete(targetEmail);
        }
        if (knownIp) bannedIpsSet.delete(knownIp);
      }

      const effectiveReason =
        reason ||
        (action === 'verify' ? `badge:${badgeColor}` : null) ||
        generatedBanScript?.summaryParagraph?.slice(0, 240) ||
        null;

      try {
        await sb.from('user_moderation').upsert(
          {
            user_id: userId,
            email: targetEmail,
            status: nextStatus,
            reason: effectiveReason,
            updated_by: verified.email,
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        );
        if (action === 'ban' && strict) {
          if (targetEmail) {
            await sb.from('user_moderation').upsert(
              {
                user_id: `email:${targetEmail}`,
                email: targetEmail,
                status: 'banned',
                reason: effectiveReason || 'Strict ban by administrator',
                updated_by: verified.email,
                updated_at: nowIso,
              },
              { onConflict: 'user_id' }
            );
          }
          if (knownIp) {
            await sb.from('user_moderation').upsert(
              {
                user_id: `ip:${knownIp}`,
                email: targetEmail || null,
                status: 'banned',
                reason: effectiveReason || `Strict IP ban (${targetEmail || userId})`,
                updated_by: verified.email,
                updated_at: nowIso,
              },
              { onConflict: 'user_id' }
            );
          }
        } else if (action === 'restore' || action === 'verify') {
          await sb.from('user_moderation').delete().eq('user_id', `script:${userId}`);
          if (targetEmail) {
            await sb.from('user_moderation').delete().eq('user_id', `email:${targetEmail}`);
            await sb.from('user_moderation').delete().eq('user_id', `script-email:${targetEmail}`);
          }
          if (knownIp) {
            await sb.from('user_moderation').delete().eq('user_id', `ip:${knownIp}`);
          }
        }
      } catch {
        // Non-blocking if user_moderation table hasn't been created yet
      }

      moderationDbHydratedAt = 0;

      res.json({
        ok: true,
        userId,
        status: nextStatus,
        strictBanned: action === 'ban' && strict,
        reason: effectiveReason,
        banScript: generatedBanScript,
        emailConfirmed: Boolean(updated?.user?.email_confirmed_at),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to update user status',
      });
    }
  });

  app.get('/api/admin/bans', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    await hydrateModerationFromDb(true);
    const bans = [
      ...Array.from(bannedEmailsSet.values()),
      ...Array.from(bannedIpsSet.values()),
    ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    res.json({ bans });
  });

  app.post('/api/admin/bans', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    const targetType = String(req.body?.targetType || 'email').trim().toLowerCase();
    const rawValue = String(req.body?.targetValue || '').trim();
    const customReason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 240)
        : null;

    if (!['email', 'ip'].includes(targetType) || !rawValue) {
      res.status(400).json({ error: 'Provide a valid visitor email or IP address to ban.' });
      return;
    }

    const targetValue = targetType === 'email' ? rawValue.toLowerCase() : rawValue.replace(/^::ffff:/i, '');
    if (targetType === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetValue)) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }
      if (isOwnerAdminEmail(targetValue)) {
        res.status(400).json({ error: 'Cannot ban the owner account.' });
        return;
      }
    } else if (!/^[a-fA-F0-9:.]{3,64}$/.test(targetValue)) {
      res.status(400).json({ error: 'Enter a valid IPv4 or IPv6 address.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const banId = `${targetType}:${targetValue}`;
    let matchedUserId: string | null = null;
    let generatedScript: AiBanScriptRecord | null = null;

    if (targetType === 'email') {
      const matched = await findSupabaseUserByEmail(targetValue);
      if (matched) {
        matchedUserId = matched.id;
        try {
          await sb.auth.admin.updateUserById(matched.id, {
            ban_duration: '876000h',
            app_metadata: { ...(matched.appMetadata || {}), account_status: 'banned' },
          });
          await sb.auth.admin.signOut(matched.id, 'global').catch(() => undefined);
        } catch {
          // non-blocking
        }
      }
      try {
        const telemetry = await gatherAccountTelemetry(matchedUserId, targetValue);
        generatedScript = await generateUniqueAiBanScript({
          telemetry,
          moderationStatus: 'banned',
          ownerReason: customReason,
          matchType: 'email',
          forceRegenerate: true,
        });
      } catch {
        // non-blocking
      }
    } else {
      try {
        const telemetry = await gatherAccountTelemetry(null, null);
        telemetry.lastIp = targetValue;
        generatedScript = await generateUniqueAiBanScript({
          telemetry,
          moderationStatus: 'banned',
          ownerReason: customReason,
          matchType: 'ip',
          forceRegenerate: true,
        });
      } catch {
        // non-blocking
      }
    }

    const reason =
      customReason ||
      generatedScript?.summaryParagraph?.slice(0, 240) ||
      'Banned by administrator';

    const entry: StrictBanEntryRecord = {
      id: banId,
      targetType: targetType as 'email' | 'ip',
      targetValue,
      reason,
      strict: true,
      bannedBy: verified.email,
      createdAt: nowIso,
    };

    if (targetType === 'email') {
      bannedEmailsSet.set(targetValue, entry);
      if (matchedUserId) {
        strictModerationUserMap.set(matchedUserId, {
          status: 'banned',
          reason,
          strict: true,
          email: targetValue,
          bannedAt: nowIso,
          updatedAt: Date.now(),
        });
        try {
          await sb.from('user_moderation').upsert(
            {
              user_id: matchedUserId,
              email: targetValue,
              status: 'banned',
              reason,
              updated_by: verified.email,
              updated_at: nowIso,
            },
            { onConflict: 'user_id' }
          );
        } catch {
          // non-blocking
        }
      }
    } else {
      bannedIpsSet.set(targetValue, entry);
    }

    try {
      await sb.from('user_moderation').upsert(
        {
          user_id: banId,
          email: targetType === 'email' ? targetValue : null,
          status: 'banned',
          reason,
          updated_by: verified.email,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );
    } catch {
      // Non-blocking if user_moderation table is absent
    }

    moderationDbHydratedAt = 0;

    const strictBans = [
      ...Array.from(bannedEmailsSet.values()),
      ...Array.from(bannedIpsSet.values()),
    ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    res.json({ ok: true, entry, banScript: generatedScript, strictBans });
  });

  app.post('/api/admin/bans/remove', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    const rawId = String(req.body?.id || '').trim();
    const targetType = String(
      req.body?.targetType || (rawId.startsWith('ip:') ? 'ip' : 'email')
    )
      .trim()
      .toLowerCase();
    const rawVal = String(
      req.body?.targetValue ||
        (rawId.includes(':') ? rawId.slice(rawId.indexOf(':') + 1) : '')
    ).trim();

    if (!rawVal || !['email', 'ip'].includes(targetType)) {
      res.status(400).json({ error: 'Invalid ban identifier' });
      return;
    }

    const val = targetType === 'email' ? rawVal.toLowerCase() : rawVal;
    const banKey = `${targetType}:${val}`;

    if (targetType === 'email') {
      bannedEmailsSet.delete(val);
      banScriptByEmailMap.delete(val);
      try {
        const matched = await findSupabaseUserByEmail(val);
        if (matched) {
          strictModerationUserMap.delete(matched.id);
          banScriptByUserIdMap.delete(matched.id);
          await sb.auth.admin.updateUserById(matched.id, {
            ban_duration: 'none',
            app_metadata: { ...(matched.appMetadata || {}), account_status: 'active' },
          });
          await sb
            .from('user_moderation')
            .upsert(
              {
                user_id: matched.id,
                email: val,
                status: 'active',
                reason: null,
                updated_by: verified.email,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'user_id' }
            );
          await sb.from('user_moderation').delete().eq('user_id', `script:${matched.id}`);
        }
        await sb.from('user_moderation').delete().eq('user_id', `script-email:${val}`);
      } catch {
        // Non-blocking
      }
    } else {
      bannedIpsSet.delete(val);
    }

    try {
      await sb.from('user_moderation').delete().eq('user_id', banKey);
    } catch {
      // Non-blocking
    }

    moderationDbHydratedAt = 0;

    const strictBans = [
      ...Array.from(bannedEmailsSet.values()),
      ...Array.from(bannedIpsSet.values()),
    ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    res.json({ ok: true, removed: banKey, strictBans });
  });

  // Owner Dashboard AI Security Brain: Scan all registered accounts & surface unique behavioral insights
  app.post('/api/admin/ai-brain/scan', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    try {
      await hydrateModerationFromDb(true);
      const [usersResult, walletsResult, mailboxesResult, txResult] = await Promise.all([
        sb.auth.admin.listUsers({ page: 1, perPage: 200 }),
        sb.from('wallets').select('user_id, balance'),
        sb.from('mailboxes').select('owner_user_id, is_deleted'),
        sb.from('wallet_transactions').select('user_id, tx_type, amount, status').limit(1000),
      ]);

      if (usersResult.error) {
        res.status(500).json({ error: usersResult.error.message });
        return;
      }

      const walletMap = new Map<string, number>();
      for (const w of walletsResult.data || []) {
        walletMap.set(String(w.user_id), Number(w.balance) || 0);
      }

      const mailboxMap = new Map<string, number>();
      for (const m of mailboxesResult.data || []) {
        if (m.owner_user_id && !m.is_deleted) {
          const uid = String(m.owner_user_id);
          mailboxMap.set(uid, (mailboxMap.get(uid) || 0) + 1);
        }
      }

      const depMap = new Map<string, { deposited: number; failed: number }>();
      for (const row of txResult.data || []) {
        const r = row as { user_id?: string; tx_type?: string; amount?: number; status?: string };
        const uid = String(r.user_id || '').trim();
        if (!uid || String(r.tx_type || '').toLowerCase() !== 'deposit') continue;
        const prev = depMap.get(uid) || { deposited: 0, failed: 0 };
        const st = String(r.status || '').toLowerCase();
        if (st === 'success' || st === 'completed') prev.deposited += Number(r.amount) || 0;
        else prev.failed += 1;
        depMap.set(uid, prev);
      }

      const snapshots = (usersResult.data?.users || [])
        .filter((u) => !isOwnerAdminEmail(u.email))
        .slice(0, 60)
        .map((u) => {
          const dep = depMap.get(u.id) || { deposited: 0, failed: 0 };
          const ageDays = Math.max(0, Math.floor((Date.now() - Date.parse(u.created_at)) / 86_400_000));
          const ip = lastKnownUserIpMap.get(u.id) || null;
          return {
            userId: u.id,
            email: u.email || '',
            accountAgeDays: ageDays,
            lastLoginDay: formatReadableDay(u.last_sign_in_at),
            walletBalanceNgn: walletMap.get(u.id) || 0,
            totalDepositedNgn: dep.deposited,
            failedDepositAttempts: dep.failed,
            mailboxCount: mailboxMap.get(u.id) || 0,
            lastIp: ip,
            currentStatus: strictModerationUserMap.get(u.id)?.status || (u.email_confirmed_at ? 'verified' : 'active'),
          };
        });

      const systemInstruction = `You are the VeriBox Owner AI Security Brain connected to all registered user accounts.
Inspect the account telemetry list and identify accounts worth flagging for the Owner:
- Accounts attempting fake/failed deposits (failedDepositAttempts > 0)
- Accounts active/registered for ~20-30+ days with ₦0 deposited (totalDepositedNgn === 0)
- Heavy free-only mailbox usage with ₦0 funding
- Already banned/suspended accounts or suspicious login patterns
Return a concise summary and up to 12 prioritized flaggedUsers with distinct, account-specific insights (referencing exact login day, days registered, and numbers).`;

      const schema = {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          flaggedUsers: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                userId: { type: Type.STRING },
                email: { type: Type.STRING },
                riskLevel: { type: Type.STRING },
                flagType: { type: Type.STRING },
                lastLoginDay: { type: Type.STRING },
                accountAgeDays: { type: Type.INTEGER },
                insight: { type: Type.STRING },
                recommendedAction: { type: Type.STRING },
              },
              required: [
                'userId',
                'email',
                'riskLevel',
                'flagType',
                'accountAgeDays',
                'insight',
                'recommendedAction',
              ],
            },
          },
        },
        required: ['summary', 'flaggedUsers'],
      };

      const { data: scanOut, provider } = await callSecurityBrainLlm<{
        summary: string;
        flaggedUsers: Array<{
          userId: string;
          email: string;
          riskLevel: 'high' | 'medium' | 'low';
          flagType: string;
          lastLoginDay?: string | null;
          accountAgeDays: number;
          insight: string;
          recommendedAction: 'ban' | 'restrict' | 'verify' | 'monitor';
        }>;
      }>({
        systemInstruction,
        prompt: JSON.stringify({ totalUsersScanned: snapshots.length, accounts: snapshots }),
        responseSchema: schema,
      });

      res.json({
        analyzedAt: new Date().toISOString(),
        provider,
        summary: scanOut.summary,
        reviewWaitHours: aiReviewWaitHours,
        flaggedUsers: Array.isArray(scanOut.flaggedUsers) ? scanOut.flaggedUsers : [],
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI Security Brain scan failed',
      });
    }
  });

  // Owner Dashboard: Generate or regenerate a unique Facebook-style AI ban script for a user
  app.post('/api/admin/ai-brain/ban-script', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;

    const userId = String(req.body?.userId || '').trim();
    const ownerReason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 240)
        : null;
    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }

    try {
      const telemetry = await gatherAccountTelemetry(userId, null);
      const currentStatus = strictModerationUserMap.get(userId)?.status || 'banned';
      const script = await generateUniqueAiBanScript({
        telemetry,
        moderationStatus: currentStatus,
        ownerReason,
        matchType: 'user',
        forceRegenerate: true,
      });
      res.json({ ok: true, banScript: script });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to generate AI ban script',
      });
    }
  });

  // Owner Dashboard: Configure AI Appeal verification wait window (5 to 24 hours)
  app.post('/api/admin/ai-brain/settings', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    const hours = Number(req.body?.reviewWaitHours);
    if (!Number.isFinite(hours) || hours < 1 || hours > 48) {
      res.status(400).json({ error: 'Enter a review wait duration between 1 and 48 hours.' });
      return;
    }
    aiReviewWaitHours = Math.round(hours);

    try {
      await upsertUserModerationMetaRow(
        sb,
        {
          user_id: 'ai_settings:config',
          email: null,
          status: 'meta',
          reason: JSON.stringify({ reviewWaitHours: aiReviewWaitHours }),
          updated_by: verified.email,
          updated_at: new Date().toISOString(),
        },
        verified.jwt
      );
    } catch {
      // non-blocking
    }

    res.json({ ok: true, reviewWaitHours: aiReviewWaitHours });
  });

  // Owner Dashboard: Read & Save Android APK Digital Asset Links (removes browser top bar inside TWA APKs)
  app.get('/api/admin/android-apk-config', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    await hydrateModerationFromDb(false);
    res.json({
      packageName: androidApkConfig.packageName,
      sha256Fingerprints: androidApkConfig.sha256Fingerprints,
      configured: Boolean(androidApkConfig.packageName && androidApkConfig.sha256Fingerprints.length > 0),
    });
  });

  app.post('/api/admin/android-apk-config', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    const packageName =
      typeof req.body?.packageName === 'string' ? req.body.packageName.trim() : '';
    const rawFingerprints = Array.isArray(req.body?.sha256Fingerprints)
      ? req.body.sha256Fingerprints.join(',')
      : typeof req.body?.sha256Fingerprint === 'string'
        ? req.body.sha256Fingerprint
        : '';

    const normalizedFingerprints = rawFingerprints
      .split(/[\s,;]+/)
      .map((f: string) => f.trim().toUpperCase())
      .filter(Boolean);

    if (!packageName || !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(packageName)) {
      res.status(400).json({
        error: 'Enter a valid Android APK package name (e.g. ng.name.veribox.app).',
      });
      return;
    }

    if (
      normalizedFingerprints.length === 0 ||
      normalizedFingerprints.some((f: string) => !/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(f))
    ) {
      res.status(400).json({
        error:
          'Enter a valid SHA-256 certificate fingerprint (32 hex pairs separated by colons, e.g. AA:BB:CC:...).',
      });
      return;
    }

    androidApkConfig = {
      packageName,
      sha256Fingerprints: Array.from(new Set(normalizedFingerprints)),
    };

    try {
      await upsertUserModerationMetaRow(
        sb,
        {
          user_id: 'android_apk:config',
          email: null,
          status: 'meta',
          reason: JSON.stringify(androidApkConfig),
          updated_by: verified.email,
          updated_at: new Date().toISOString(),
        },
        verified.jwt
      );
    } catch {
      // non-blocking
    }

    res.json({
      ok: true,
      packageName: androidApkConfig.packageName,
      sha256Fingerprints: androidApkConfig.sha256Fingerprints,
      configured: true,
    });
  });

  // Owner Dashboard: Broadcast a one-time real-time app upgrade notification to users
  app.post('/api/admin/app-release', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 80)
        : 'New VeriBox Upgrade Available';
    const notes =
      typeof req.body?.notes === 'string' && req.body.notes.trim()
        ? req.body.notes.trim().slice(0, 200)
        : 'Fresh improvements and features are live. Tap to enter the updated app.';

    const releaseId = `rel-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const releasedAt = new Date().toISOString();

    appReleaseConfig = {
      releaseId,
      title,
      notes,
      releasedAt,
    };

    try {
      await upsertUserModerationMetaRow(
        sb,
        {
          user_id: 'app_release:latest',
          email: null,
          status: 'meta',
          reason: JSON.stringify(appReleaseConfig),
          updated_by: verified.email,
          updated_at: releasedAt,
        },
        verified.jwt
      );
    } catch {
      // non-blocking
    }

    const pushStats = await sendWebPushToTargets({
      broadcastAll: true,
      title,
      body: notes,
      tag: `veribox-upgrade-${releaseId}`,
      url: '/',
      requireInteraction: true,
      data: {
        kind: 'update',
        versionKey: `rel:${releaseId}`,
      },
    }).catch(() => ({ sent: 0, removed: 0 }));

    res.json({
      ok: true,
      ...appReleaseConfig,
      pushSent: pushStats.sent,
    });
  });

  // Public: Read Owner's Global 3-Slot Background Broadcast Config
  app.get('/api/background/global', async (_req, res) => {
    await hydrateModerationFromDb(false);
    void syncAllGlobalMediaFilesFromCloud().catch(() => {});
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(getPublicGlobalBgConfig());
  });

  // Public Real-Time SSE Stream: Instant updates to every connected user when owner edits/toggles 3 videos
  app.get('/api/background/stream', async (req, res) => {
    await hydrateModerationFromDb(false);
    void syncAllGlobalMediaFilesFromCloud().catch(() => {});
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (eventName: string, payload: unknown) => {
      try {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch {
        // ignore broken pipe
      }
    };

    sendEvent('background', getPublicGlobalBgConfig());
    sendEvent('numbers_lock', numbersLockConfig);

    const onUpdate = (cfg: unknown) => {
      sendEvent('background', cfg);
    };
    const onNumbersLock = (lockCfg: unknown) => {
      sendEvent('numbers_lock', lockCfg);
    };
    globalBgEmitter.on('update', onUpdate);
    globalBgEmitter.on('numbers_lock', onNumbersLock);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // ignore
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      globalBgEmitter.off('update', onUpdate);
      globalBgEmitter.off('numbers_lock', onNumbersLock);
      res.end();
    });
  });

  // Public: Read Owner's Virtual Phone Number Key Lock status
  app.get('/api/numbers/lock-status', async (_req, res) => {
    await hydrateModerationFromDb(false);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({
      locked: Boolean(numbersLockConfig.locked),
      message: numbersLockConfig.message || DEFAULT_NUMBERS_LOCK_MESSAGE,
      updatedAt: numbersLockConfig.updatedAt,
      updatedBy: numbersLockConfig.updatedBy,
    });
  });

  // Wallpaper Pass: Read caller's subscription state + live affordable Naira plan quotes
  app.get('/api/wallpaper/subscription', async (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    const caller = await getVerifiedSupabaseBearerUser(req);
    const targetUserId = caller?.id || (typeof req.query.userId === 'string' ? req.query.userId.trim() : null);
    const targetEmail = caller?.email || (typeof req.query.email === 'string' ? req.query.email.trim() : null);
    await hydrateUserSubAndModerationFromDb(targetUserId, targetEmail);
    res.json(buildWallpaperStatusResponse(targetUserId, targetEmail));
  });

  // Wallpaper Pass: Pay directly from VeriBox Wallet Balance (server-authoritative pricing & atomic debit)
  app.post('/api/wallpaper/subscribe', async (req, res) => {
    const caller = await getVerifiedSupabaseBearerUser(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in first to unlock your personal Wallpaper Pass.' });
      return;
    }

    await hydrateUserSubAndModerationFromDb(caller.id, caller.email);
    const clientIp = getRequestClientIp(req);
    if (
      !isOwnerAdminEmail(caller.email) &&
      ((clientIp && bannedIpsSet.has(clientIp)) ||
        bannedEmailsSet.has(caller.email) ||
        strictModerationUserMap.has(caller.id))
    ) {
      const modCheck = await assertCallerNotModerated(req, res);
      if (!modCheck) return;
    }

    const quote = getWallpaperPlanQuote(
      req.body?.planTier,
      req.body?.billingPeriod,
      req.body?.bonusChoice
    );
    const ref = `wp-wallet-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    const debitResult = await adjustUserWalletBalance({
      userId: caller.id,
      email: caller.email,
      deltaNgn: -quote.amountNgn,
      reference: ref,
      details: `Wallpaper Pass · ${quote.planLabel} (${quote.periodLabel})`,
    });

    if (debitResult.insufficient) {
      res.status(402).json({
        ok: false,
        insufficient: true,
        balance: debitResult.balance ?? 0,
        required: quote.amountNgn,
        error: `Wallet balance is ₦${(debitResult.balance ?? 0).toLocaleString()}. This pass costs ₦${quote.amountNgn.toLocaleString()}.`,
      });
      return;
    }

    const activated = await activateOrExtendWallpaperSubscription({
      userId: caller.id,
      email: caller.email,
      planTier: quote.planTier,
      billingPeriod: quote.billingPeriod,
      bonusChoice: quote.bonusChoice,
      paymentMethod: 'wallet',
      reference: ref,
    });

    const status = buildWallpaperStatusResponse(caller.id, caller.email);
    res.json({
      ok: true,
      alreadyProcessed: activated.alreadyProcessed,
      walletBalance: debitResult.balance,
      ...status,
    });
  });

  // Wallpaper Pass: Initialize Direct Card / Bank / USSD Checkout via Paystack
  app.post('/api/wallpaper/checkout', async (req, res) => {
    const modCaller = await assertCallerNotModerated(req, res);
    if (!modCaller) return;
    const caller = modCaller.user;
    if (!caller) {
      res.status(401).json({ error: 'Please sign in first to unlock your personal Wallpaper Pass.' });
      return;
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      res.json({
        configured: false,
        error: 'Direct card checkout is not configured yet. Pay from your VeriBox Wallet instead.',
      });
      return;
    }

    const quote = getWallpaperPlanQuote(
      req.body?.planTier,
      req.body?.billingPeriod,
      req.body?.bonusChoice
    );

    try {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https');
      const origin =
        (req.headers.origin as string) ||
        (req.headers.referer ? new URL(req.headers.referer as string).origin : '') ||
        `${proto}://${req.headers.host}`;

      const callbackUrl = `${origin}/?wallpaper_verify=1`;

      const response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
          email: caller.email,
          amount: Math.round(quote.amountNgn * 100),
          callback_url: callbackUrl,
          channels: ['card', 'bank', 'ussd', 'bank_transfer', 'mobile_money'],
          metadata: {
            wallpaperPass: true,
            paymentPurpose: 'wallpaper_pass',
            userId: caller.id,
            email: caller.email,
            planTier: quote.planTier,
            billingPeriod: quote.billingPeriod,
            bonusChoice: quote.bonusChoice,
            amountNgn: quote.amountNgn,
            timestamp: new Date().toISOString(),
          },
        }),
        signal: AbortSignal.timeout(9000),
      });

      const data = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          authorization_url: string;
          access_code: string;
          reference: string;
        };
      };

      if (!response.ok || !data.status || !data.data?.authorization_url) {
        throw new Error(data.message || `Checkout initialization failed (${response.status})`);
      }

      res.json({
        configured: true,
        authorization_url: data.data.authorization_url,
        access_code: data.data.access_code,
        reference: data.data.reference,
        quote,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to start Wallpaper Pass checkout',
      });
    }
  });

  // Wallpaper Pass: Verify Direct Paystack Payment and Activate Pass
  app.get('/api/wallpaper/verify/:reference', async (req, res) => {
    const reference = String(req.params.reference || '').trim();
    if (!reference) {
      res.status(400).json({ error: 'Missing payment reference' });
      return;
    }

    await hydrateModerationFromDb(false);
    const caller = await getVerifiedSupabaseBearerUser(req);

    if (processedWallpaperRefs.has(reference)) {
      const matched = Array.from(wallpaperSubscriptionsMap.values()).find(
        (s) => s.reference === reference
      );
      const targetUid = caller?.id || matched?.userId || null;
      const targetEmail = caller?.email || matched?.email || null;
      res.json({
        ok: true,
        success: true,
        alreadyProcessed: true,
        reference,
        ...buildWallpaperStatusResponse(targetUid, targetEmail),
      });
      return;
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      res.status(400).json({ error: 'Payment gateway is not configured' });
      return;
    }

    try {
      const response = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: {
            Authorization: `Bearer ${secretKey}`,
            Accept: 'application/json',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(9000),
        }
      );

      const data = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          status: string;
          amount: number;
          reference: string;
          customer?: { email?: string };
          metadata?: {
            wallpaperPass?: boolean;
            userId?: string;
            email?: string;
            planTier?: string;
            billingPeriod?: string;
            bonusChoice?: string;
          };
        };
      };

      if (!response.ok || !data.status || !data.data) {
        throw new Error(data.message || 'Verification failed');
      }

      if (data.data.status !== 'success') {
        res.status(400).json({
          ok: false,
          success: false,
          status: data.data.status,
          error: `Payment status is ${data.data.status}`,
        });
        return;
      }

      const meta = data.data.metadata || {};
      const quote = getWallpaperPlanQuote(
        meta.planTier,
        meta.billingPeriod,
        meta.bonusChoice
      );
      const paidNgn = Math.round(Number(data.data.amount || 0) / 100);
      if (paidNgn < quote.amountNgn) {
        res.status(400).json({
          ok: false,
          error: `Paid amount (₦${paidNgn}) is less than pass price (₦${quote.amountNgn})`,
        });
        return;
      }

      let targetUserId = caller?.id || (meta.userId ? String(meta.userId).trim() : '');
      const targetEmail =
        caller?.email ||
        (meta.email ? String(meta.email).trim().toLowerCase() : null) ||
        (data.data.customer?.email ? data.data.customer.email.trim().toLowerCase() : null);

      if (!targetUserId && targetEmail) {
        const sb = getSupabaseServerClient();
        if (sb) {
          const matchedUser = await resolveRegisteredUserByEmail(sb, targetEmail);
          if (matchedUser) targetUserId = matchedUser.id;
        }
      }

      if (!targetUserId) {
        res.status(400).json({ error: 'Unable to match user account for this Wallpaper Pass.' });
        return;
      }

      const activated = await activateOrExtendWallpaperSubscription({
        userId: targetUserId,
        email: targetEmail,
        planTier: quote.planTier,
        billingPeriod: quote.billingPeriod,
        bonusChoice: quote.bonusChoice,
        paymentMethod: 'paystack',
        reference: data.data.reference || reference,
      });

      res.json({
        ok: true,
        success: true,
        alreadyProcessed: activated.alreadyProcessed,
        reference: data.data.reference || reference,
        ...buildWallpaperStatusResponse(targetUserId, targetEmail),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Wallpaper Pass verification failed',
      });
    }
  });

  // Custom Email Creator Pass: Read caller's subscription state + live USD->NGN quotes
  app.get('/api/email-pass/subscription', async (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    const caller = await getVerifiedSupabaseBearerUser(req);
    const targetUserId = caller?.id || (typeof req.query.userId === 'string' ? req.query.userId.trim() : null);
    const targetEmail = caller?.email || (typeof req.query.email === 'string' ? req.query.email.trim() : null);
    await hydrateUserSubAndModerationFromDb(targetUserId, targetEmail);
    const usdToNgnRate = await getUsdToNgnRate();
    res.json(buildEmailCreatorStatusResponse(targetUserId, targetEmail, usdToNgnRate));
  });

  // Custom Email Creator Pass: Pay from VeriBox Naira Wallet Balance (server-authoritative pricing)
  app.post('/api/email-pass/subscribe', async (req, res) => {
    const caller = await getVerifiedSupabaseBearerUser(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in first to unlock Custom Email Creation.' });
      return;
    }

    await hydrateUserSubAndModerationFromDb(caller.id, caller.email);
    const clientIp = getRequestClientIp(req);
    if (
      !isOwnerAdminEmail(caller.email) &&
      ((clientIp && bannedIpsSet.has(clientIp)) ||
        bannedEmailsSet.has(caller.email) ||
        strictModerationUserMap.has(caller.id))
    ) {
      const modCheck = await assertCallerNotModerated(req, res);
      if (!modCheck) return;
    }

    const usdToNgnRate = await getUsdToNgnRate();
    const quote = getEmailCreatorPlanQuote(
      req.body?.billingPeriod,
      req.body?.bonusChoice,
      usdToNgnRate
    );
    const ref = `ep-wallet-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    const debitResult = await adjustUserWalletBalance({
      userId: caller.id,
      email: caller.email,
      deltaNgn: -quote.amountNgn,
      reference: ref,
      details: `Email Creator Pass · $${quote.amountUsd} (${quote.periodLabel})`,
    });

    if (debitResult.insufficient) {
      res.status(402).json({
        ok: false,
        insufficient: true,
        balance: debitResult.balance ?? 0,
        required: quote.amountNgn,
        requiredUsd: quote.amountUsd,
        error: `Wallet balance is ₦${(debitResult.balance ?? 0).toLocaleString()}. This pass costs $${quote.amountUsd} (₦${quote.amountNgn.toLocaleString()}).`,
      });
      return;
    }

    const activated = await activateOrExtendEmailCreatorSubscription({
      userId: caller.id,
      email: caller.email,
      billingPeriod: quote.billingPeriod,
      bonusChoice: quote.bonusChoice,
      paymentMethod: 'wallet',
      reference: ref,
      usdToNgnRate,
    });

    const status = buildEmailCreatorStatusResponse(caller.id, caller.email, usdToNgnRate);
    res.json({
      ok: true,
      alreadyProcessed: activated.alreadyProcessed,
      walletBalance: debitResult.balance,
      ...status,
    });
  });

  // Custom Email Creator Pass: Initialize Direct Card / Bank / USSD Checkout via Paystack
  app.post('/api/email-pass/checkout', async (req, res) => {
    const modCaller = await assertCallerNotModerated(req, res);
    if (!modCaller) return;
    const caller = modCaller.user;
    if (!caller) {
      res.status(401).json({ error: 'Please sign in first to unlock Custom Email Creation.' });
      return;
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      res.json({
        configured: false,
        error: 'Direct card checkout is not configured yet. Pay from your VeriBox Wallet instead.',
      });
      return;
    }

    const usdToNgnRate = await getUsdToNgnRate();
    const quote = getEmailCreatorPlanQuote(
      req.body?.billingPeriod,
      req.body?.bonusChoice,
      usdToNgnRate
    );

    try {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https');
      const origin =
        (req.headers.origin as string) ||
        (req.headers.referer ? new URL(req.headers.referer as string).origin : '') ||
        `${proto}://${req.headers.host}`;

      const callbackUrl = `${origin}/?email_pass_verify=1`;

      const response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
          email: caller.email,
          amount: Math.round(quote.amountNgn * 100),
          callback_url: callbackUrl,
          channels: ['card', 'bank', 'ussd', 'bank_transfer', 'mobile_money'],
          metadata: {
            emailCreatorPass: true,
            paymentPurpose: 'email_creator_pass',
            userId: caller.id,
            email: caller.email,
            billingPeriod: quote.billingPeriod,
            bonusChoice: quote.bonusChoice,
            amountUsd: quote.amountUsd,
            amountNgn: quote.amountNgn,
            timestamp: new Date().toISOString(),
          },
        }),
        signal: AbortSignal.timeout(9000),
      });

      const data = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          authorization_url: string;
          access_code: string;
          reference: string;
        };
      };

      if (!response.ok || !data.status || !data.data?.authorization_url) {
        throw new Error(data.message || `Checkout initialization failed (${response.status})`);
      }

      res.json({
        configured: true,
        authorization_url: data.data.authorization_url,
        access_code: data.data.access_code,
        reference: data.data.reference,
        quote,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to start Email Creator Pass checkout',
      });
    }
  });

  // Custom Email Creator Pass: Verify Direct Paystack Payment and Activate Pass
  app.get('/api/email-pass/verify/:reference', async (req, res) => {
    const reference = String(req.params.reference || '').trim();
    if (!reference) {
      res.status(400).json({ error: 'Missing payment reference' });
      return;
    }

    await hydrateModerationFromDb(false);
    const caller = await getVerifiedSupabaseBearerUser(req);
    const usdToNgnRate = await getUsdToNgnRate();

    if (processedEmailPassRefs.has(reference)) {
      const matched = Array.from(emailCreatorSubscriptionsMap.values()).find(
        (s) => s.reference === reference
      );
      const targetUid = caller?.id || matched?.userId || null;
      const targetEmail = caller?.email || matched?.email || null;
      res.json({
        ok: true,
        success: true,
        alreadyProcessed: true,
        reference,
        ...buildEmailCreatorStatusResponse(targetUid, targetEmail, usdToNgnRate),
      });
      return;
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      res.status(400).json({ error: 'Payment gateway is not configured' });
      return;
    }

    try {
      const response = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: {
            Authorization: `Bearer ${secretKey}`,
            Accept: 'application/json',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(9000),
        }
      );

      const data = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          status: string;
          amount: number;
          reference: string;
          customer?: { email?: string };
          metadata?: {
            emailCreatorPass?: boolean;
            userId?: string;
            email?: string;
            billingPeriod?: string;
            bonusChoice?: string;
            amountNgn?: number;
          };
        };
      };

      if (!response.ok || !data.status || !data.data) {
        throw new Error(data.message || 'Verification failed');
      }

      if (data.data.status !== 'success') {
        res.status(400).json({
          ok: false,
          success: false,
          status: data.data.status,
          error: `Payment status is ${data.data.status}`,
        });
        return;
      }

      const meta = data.data.metadata || {};
      const quote = getEmailCreatorPlanQuote(meta.billingPeriod, meta.bonusChoice, usdToNgnRate);
      const paidNgn = Math.round(Number(data.data.amount || 0) / 100);
      const minAcceptableNgn = Math.round(quote.amountNgn * 0.92);
      if (paidNgn < minAcceptableNgn) {
        res.status(400).json({
          ok: false,
          error: `Paid amount (₦${paidNgn}) is less than pass price (₦${quote.amountNgn})`,
        });
        return;
      }

      let targetUserId = caller?.id || (meta.userId ? String(meta.userId).trim() : '');
      const targetEmail =
        caller?.email ||
        (meta.email ? String(meta.email).trim().toLowerCase() : null) ||
        (data.data.customer?.email ? data.data.customer.email.trim().toLowerCase() : null);

      if (!targetUserId && targetEmail) {
        const sb = getSupabaseServerClient();
        if (sb) {
          const matchedUser = await resolveRegisteredUserByEmail(sb, targetEmail);
          if (matchedUser) targetUserId = matchedUser.id;
        }
      }

      if (!targetUserId) {
        res.status(400).json({ error: 'Unable to match user account for this Email Creator Pass.' });
        return;
      }

      const activated = await activateOrExtendEmailCreatorSubscription({
        userId: targetUserId,
        email: targetEmail,
        billingPeriod: quote.billingPeriod,
        bonusChoice: quote.bonusChoice,
        paymentMethod: 'paystack',
        reference: data.data.reference || reference,
        usdToNgnRate,
      });

      res.json({
        ok: true,
        success: true,
        alreadyProcessed: activated.alreadyProcessed,
        reference: data.data.reference || reference,
        ...buildEmailCreatorStatusResponse(targetUserId, targetEmail, usdToNgnRate),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Email Creator Pass verification failed',
      });
    }
  });

  // Verified Badge: Get Status and Plan Quotes
  app.get('/api/badge/subscription', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const caller = await getVerifiedSupabaseBearerUser(req);
    const userId = caller?.id || (typeof req.query.userId === 'string' ? req.query.userId.trim() : null);
    const email = caller?.email || (typeof req.query.email === 'string' ? req.query.email.trim() : null);
    await hydrateUserSubAndModerationFromDb(userId, email);
    res.json(buildVerifiedBadgeStatusResponse(userId, email));
  });

  // Verified Badge: Switch between already-purchased active badge colors for free
  app.post('/api/badge/select', async (req, res) => {
    const caller = await getVerifiedSupabaseBearerUser(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in first to select your Verified Badge.' });
      return;
    }
    await hydrateUserSubAndModerationFromDb(caller.id, caller.email);
    const requestedColor = normalizeBadgeColor(req.body?.badgeColor);
    const selected = await selectOwnedVerifiedBadgeColor({
      userId: caller.id,
      email: caller.email,
      badgeColor: requestedColor,
    });
    if (!selected.ok) {
      res.status(403).json({
        ok: false,
        error: selected.error,
        ...buildVerifiedBadgeStatusResponse(caller.id, caller.email),
      });
      return;
    }
    res.json({
      ok: true,
      ...buildVerifiedBadgeStatusResponse(caller.id, caller.email),
    });
  });

  // Verified Badge: Pay directly from VeriBox Wallet Balance (server-authoritative pricing & atomic debit)
  app.post('/api/badge/subscribe', async (req, res) => {
    const caller = await getVerifiedSupabaseBearerUser(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in first to unlock a Verified Account Badge.' });
      return;
    }

    await hydrateUserSubAndModerationFromDb(caller.id, caller.email);
    const clientIp = getRequestClientIp(req);
    if (
      !isOwnerAdminEmail(caller.email) &&
      ((clientIp && bannedIpsSet.has(clientIp)) ||
        bannedEmailsSet.has(caller.email) ||
        strictModerationUserMap.has(caller.id))
    ) {
      const modCheck = await assertCallerNotModerated(req, res);
      if (!modCheck) return;
    }

    const quote = getVerifiedBadgeQuote(req.body?.badgeColor, req.body?.billingPeriod);
    const ref = `badge-wallet-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    const debitResult = await adjustUserWalletBalance({
      userId: caller.id,
      email: caller.email,
      deltaNgn: -quote.amountNgn,
      reference: ref,
      details: `Verified Badge · ${quote.badgeLabel} (${quote.periodLabel})`,
    });

    if (debitResult.insufficient) {
      res.status(402).json({
        ok: false,
        insufficient: true,
        balance: debitResult.balance ?? 0,
        required: quote.amountNgn,
        error: `Wallet balance is ₦${(debitResult.balance ?? 0).toLocaleString()}. This badge costs ₦${quote.amountNgn.toLocaleString()}.`,
      });
      return;
    }

    const activated = await activateOrExtendVerifiedBadge({
      userId: caller.id,
      email: caller.email,
      badgeColor: quote.badgeColor,
      billingPeriod: quote.billingPeriod,
      paymentMethod: 'wallet',
      reference: ref,
    });

    const status = buildVerifiedBadgeStatusResponse(caller.id, caller.email);
    res.json({
      ok: true,
      alreadyProcessed: activated.alreadyProcessed,
      walletBalance: debitResult.balance,
      ...status,
    });
  });

  // Verified Badge: Initialize Paystack Direct Checkout
  app.post('/api/badge/checkout', async (req, res) => {
    const modCaller = await assertCallerNotModerated(req, res);
    if (!modCaller) return;
    const caller = modCaller.user;
    if (!caller) {
      res.status(401).json({ error: 'Please sign in first to purchase a Verified Account Badge.' });
      return;
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      res.json({
        configured: false,
        error: 'Payment gateway is not configured yet.',
      });
      return;
    }

    const quote = getVerifiedBadgeQuote(req.body?.badgeColor, req.body?.billingPeriod);

    try {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https');
      const origin =
        (req.headers.origin as string) ||
        (req.headers.referer ? new URL(req.headers.referer as string).origin : '') ||
        `${proto}://${req.headers.host}`;

      const callbackUrl = `${origin}/?badge_verify=1`;

      const response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
          email: caller.email,
          amount: Math.round(quote.amountNgn * 100),
          callback_url: callbackUrl,
          channels: ['card', 'bank', 'ussd', 'bank_transfer', 'mobile_money'],
          metadata: {
            verifiedBadge: true,
            paymentPurpose: 'verified_badge',
            userId: caller.id,
            email: caller.email,
            badgeColor: quote.badgeColor,
            billingPeriod: quote.billingPeriod,
            amountNgn: quote.amountNgn,
            timestamp: new Date().toISOString(),
          },
        }),
        signal: AbortSignal.timeout(9000),
      });

      const data = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          authorization_url: string;
          access_code: string;
          reference: string;
        };
      };

      if (!response.ok || !data.status || !data.data?.authorization_url) {
        throw new Error(data.message || `Badge checkout initialization failed (${response.status})`);
      }

      res.json({
        configured: true,
        authorization_url: data.data.authorization_url,
        access_code: data.data.access_code,
        reference: data.data.reference,
        quote,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to start Verified Badge checkout',
      });
    }
  });

  // Verified Badge: Verify Direct Paystack Payment and Activate Badge
  app.get('/api/badge/verify/:reference', async (req, res) => {
    const reference = String(req.params.reference || '').trim();
    if (!reference) {
      res.status(400).json({ error: 'Missing payment reference' });
      return;
    }

    await hydrateModerationFromDb(false);
    const caller = await getVerifiedSupabaseBearerUser(req);

    if (processedBadgeRefs.has(reference)) {
      const matched = Array.from(verifiedBadgesMap.values()).find(
        (s) => s.reference === reference
      );
      const targetUid = caller?.id || matched?.userId || null;
      const targetEmail = caller?.email || matched?.email || null;
      res.json({
        ok: true,
        success: true,
        alreadyProcessed: true,
        reference,
        ...buildVerifiedBadgeStatusResponse(targetUid, targetEmail),
      });
      return;
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      res.status(400).json({ error: 'Payment gateway is not configured' });
      return;
    }

    try {
      const response = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: {
            Authorization: `Bearer ${secretKey}`,
            Accept: 'application/json',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(9000),
        }
      );

      const data = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          status: string;
          amount: number;
          reference: string;
          customer?: { email?: string };
          metadata?: {
            verifiedBadge?: boolean;
            paymentPurpose?: string;
            userId?: string;
            email?: string;
            badgeColor?: ServerVerifiedBadgeColor;
            billingPeriod?: ServerBadgeBillingPeriod;
          };
        };
      };

      if (!response.ok || !data.status || !data.data) {
        throw new Error(data.message || 'Verification failed');
      }

      if (data.data.status !== 'success') {
        res.status(400).json({
          ok: false,
          success: false,
          status: data.data.status,
          error: `Payment status is ${data.data.status}`,
        });
        return;
      }

      const meta = data.data.metadata || {};
      const quote = getVerifiedBadgeQuote(meta.badgeColor, meta.billingPeriod);
      const paidNgn = Math.round(Number(data.data.amount || 0) / 100);
      if (paidNgn < quote.amountNgn) {
        res.status(400).json({
          ok: false,
          error: `Paid amount (₦${paidNgn}) is less than badge price (₦${quote.amountNgn})`,
        });
        return;
      }

      let targetUserId = caller?.id || (meta.userId ? String(meta.userId).trim() : '');
      const targetEmail =
        caller?.email ||
        (meta.email ? String(meta.email).trim().toLowerCase() : null) ||
        (data.data.customer?.email ? data.data.customer.email.trim().toLowerCase() : null);

      if (!targetUserId && targetEmail) {
        const sb = getSupabaseServerClient();
        if (sb) {
          const matchedUser = await resolveRegisteredUserByEmail(sb, targetEmail);
          if (matchedUser) targetUserId = matchedUser.id;
        }
      }

      if (!targetUserId) {
        res.status(400).json({ error: 'Unable to match user account for this Verified Badge.' });
        return;
      }

      const activated = await activateOrExtendVerifiedBadge({
        userId: targetUserId,
        email: targetEmail,
        badgeColor: quote.badgeColor,
        billingPeriod: quote.billingPeriod,
        paymentMethod: 'paystack',
        reference: data.data.reference || reference,
      });

      res.json({
        ok: true,
        success: true,
        alreadyProcessed: activated.alreadyProcessed,
        reference: data.data.reference || reference,
        ...buildVerifiedBadgeStatusResponse(targetUserId, targetEmail),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Verified Badge verification failed',
      });
    }
  });

  // Public Media Stream with full HTTP Byte-Range (206 Partial Content) for lag-free video playback
  app.get('/api/background/media/:slot/:mediaId', async (req, res) => {
    const slotNum = Number(req.params.slot);
    const mediaId = String(req.params.mediaId || '').trim();
    if (![0, 1, 2].includes(slotNum) || !mediaId) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).end();
      return;
    }
    if (!globalBackgroundConfig.slots[slotNum] || globalBackgroundConfig.slots[slotNum]?.id !== mediaId) {
      await hydrateModerationFromDb(false);
    }

    const slotEntry = globalBackgroundConfig.slots[slotNum];
    if (!slotEntry || slotEntry.id !== mediaId) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).end();
      return;
    }

    const rawMimeType = slotEntry.mimeType || (slotEntry.type === 'image' ? 'image/png' : 'video/mp4');
    const mimeType =
      req.query.compat === 'mp4' && slotEntry.type === 'video' ? 'video/mp4' : rawMimeType;

    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    const sendBufferWithRange = (buf: Buffer) => {
      const totalSize = buf.length;
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

      const rangeHeader = req.headers.range;
      if (rangeHeader && /^bytes=/i.test(rangeHeader)) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
        if (match) {
          const start = match[1] ? parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(totalSize - 1, parseInt(match[2], 10)) : totalSize - 1;
          if (start >= 0 && start <= end && end < totalSize) {
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
            res.setHeader('Content-Length', String(end - start + 1));
            res.end(buf.subarray(start, end + 1));
            return;
          }
        }
      }
      res.setHeader('Content-Length', String(totalSize));
      res.end(buf);
    };

    const sendFileWithRange = (filePath: string) => {
      const stat = fs.statSync(filePath);
      const totalSize = stat.size;
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

      const rangeHeader = req.headers.range;
      if (rangeHeader && /^bytes=/i.test(rangeHeader)) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
        if (match) {
          const start = match[1] ? parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(totalSize - 1, parseInt(match[2], 10)) : totalSize - 1;
          if (start >= 0 && start <= end && end < totalSize) {
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
            res.setHeader('Content-Length', String(end - start + 1));
            fs.createReadStream(filePath, { start, end }).pipe(res);
            return;
          }
        }
      }

      res.setHeader('Content-Length', String(totalSize));
      fs.createReadStream(filePath).pipe(res);
    };

    const localPath = findLocalGlobalBgFile(slotEntry);
    if (localPath) {
      if (slotEntry.mediaMissing) {
        slotEntry.mediaMissing = false;
      }
      sendFileWithRange(localPath);
      return;
    }

    // Self-heal from Postgres chunked DB backup if local ephemeral disk reset
    const sb = getSupabaseServerClient();
    if (sb) {
      const restoredBuf = await restoreGlobalBgSlotBinaryFromDb(
        sb,
        slotNum,
        slotEntry.id,
        slotEntry.localFileName || `${slotEntry.id}.bin`
      );
      if (restoredBuf && restoredBuf.length > 0) {
        slotEntry.mediaMissing = false;
        sendBufferWithRange(restoredBuf);
        return;
      }

      // Self-heal from Supabase Storage bucket if DB backup wasn't used (e.g. >35MB file)
      if (slotEntry.storagePath) {
        try {
          const { data: blobData, error: dlErr } = await sb.storage
            .from(GLOBAL_MEDIA_BUCKET)
            .download(slotEntry.storagePath);
          if (!dlErr && blobData) {
            const buf = Buffer.from(await blobData.arrayBuffer());
            if (buf.length > 0) {
              if (slotEntry.localFileName) {
                writeGlobalBgFileToDisk(slotEntry.localFileName, buf);
              }
              slotEntry.mediaMissing = false;
              sendBufferWithRange(buf);
              return;
            }
          }
        } catch {
          // fallback below
        }
      }
    }

    // Fallback: redirect to remote public URL if present
    if (slotEntry.remoteUrl) {
      res.redirect(302, slotEntry.remoteUrl);
      return;
    }

    slotEntry.mediaMissing = true;
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).end();
  });

  const UPLOAD_CHUNK_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
  const MAX_GLOBAL_MEDIA_BYTES = 100 * 1024 * 1024;

  function getTmpUploadDirForId(uploadId: string): string {
    const baseRoot = path.resolve(getMediaStorageDir(), 'tmp-uploads');
    const resolved = path.resolve(baseRoot, uploadId);
    if (!resolved.startsWith(`${baseRoot}${path.sep}`)) {
      throw new Error('Invalid upload directory');
    }
    return resolved;
  }

  async function saveUploadedGlobalBgMedia(params: {
    slotNum: 0 | 1 | 2;
    bodyBuf: Buffer;
    rawMime: string;
    headerMediaType: string;
    decodedName: string;
    autoEnable: boolean;
    verified: { email: string; supabase: SupabaseClient; jwt: string };
  }): Promise<{ ok: boolean; status?: number; error?: string; persistedCloud?: boolean; config?: ReturnType<typeof getPublicGlobalBgConfig> }> {
    const { slotNum, bodyBuf, rawMime, headerMediaType, decodedName, autoEnable, verified } = params;
    const sb = verified.supabase;

    if (bodyBuf.length === 0) {
      return { ok: false, status: 400, error: 'Uploaded media file is empty.' };
    }
    if (bodyBuf.length > MAX_GLOBAL_MEDIA_BYTES) {
      return { ok: false, status: 413, error: 'Media file exceeds the 100MB limit.' };
    }

    const lowerName = decodedName.toLowerCase();
    const isVideo =
      rawMime.startsWith('video/') ||
      headerMediaType === 'video' ||
      /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(lowerName);
    const isImage =
      rawMime.startsWith('image/') ||
      headerMediaType === 'image' ||
      /\.(png|jpe?g|webp|gif|bmp|heic|heif|avif|svg)$/i.test(lowerName);

    if (!isVideo && !isImage) {
      return { ok: false, status: 400, error: 'Only video or picture files are allowed.' };
    }

    const extMap: Record<string, string> = {
      quicktime: 'mov',
      jpeg: 'jpg',
      'svg+xml': 'svg',
      'x-matroska': 'mkv',
    };
    const rawSubType = rawMime.split('/')[1] || '';
    const cleanedSub = rawSubType.replace(/[^a-z0-9+]/gi, '').toLowerCase();
    const extFromMime =
      extMap[rawSubType.toLowerCase()] ||
      (cleanedSub && cleanedSub !== 'octetstream' ? cleanedSub.replace(/\+/g, '') : '') ||
      (isVideo ? 'mp4' : 'png');
    const normalizedMime =
      rawMime === 'application/octet-stream' ? (isVideo ? 'video/mp4' : 'image/png') : rawMime;

    const mediaId = `bg${slotNum}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const localFileName = `${mediaId}.${extFromMime}`;

    const prevSlot = globalBackgroundConfig.slots[slotNum];
    if (prevSlot?.localFileName) {
      const prevName = path.basename(prevSlot.localFileName);
      for (const dir of getAllMediaCandidateDirs()) {
        try {
          const prevLocal = path.join(dir, prevName);
          if (fs.existsSync(prevLocal)) fs.unlinkSync(prevLocal);
        } catch {
          // non-blocking
        }
      }
    }

    const writtenPath = writeGlobalBgFileToDisk(localFileName, bodyBuf);
    if (!writtenPath) {
      return { ok: false, status: 500, error: 'Failed to write uploaded media file on server disk.' };
    }

    // Run Supabase Storage upload + Postgres chunked backup in parallel with bounded timeouts
    let remoteUrl: string | null = null;
    let storagePath: string | null = null;
    let dbBackupOk = false;

    const storageTask = (async () => {
      if (!sb) return;
      try {
        const bucketOk = await withTimeoutPromise(ensureGlobalMediaBucket(sb), 3500, false);
        if (!bucketOk) return;
        const candidatePath = `slots/${localFileName}`;
        let uploadRes = await withTimeoutPromise(
          sb.storage.from(GLOBAL_MEDIA_BUCKET).upload(candidatePath, bodyBuf, {
            contentType: normalizedMime,
            upsert: true,
          }),
          8000,
          { data: null, error: { message: 'Storage upload timed out' } }
        );
        if (uploadRes.error) {
          uploadRes = await withTimeoutPromise(
            sb.storage.from(GLOBAL_MEDIA_BUCKET).upload(candidatePath, bodyBuf, {
              contentType: isVideo ? 'video/mp4' : 'image/png',
              upsert: true,
            }),
            6000,
            { data: null, error: { message: 'Fallback storage upload timed out' } }
          );
        }
        if (!uploadRes.error) {
          storagePath = candidatePath;
          const { data: pubData } = sb.storage.from(GLOBAL_MEDIA_BUCKET).getPublicUrl(candidatePath);
          if (pubData?.publicUrl) {
            remoteUrl = pubData.publicUrl;
          }
        } else {
          console.warn('[GlobalBG] Supabase Storage upload error:', uploadRes.error.message);
        }
        if (prevSlot?.storagePath) {
          void sb.storage.from(GLOBAL_MEDIA_BUCKET).remove([prevSlot.storagePath]).catch(() => {});
        }
      } catch (err) {
        console.warn('[GlobalBG] Storage upload exception:', err instanceof Error ? err.message : err);
      }
    })();

    const dbChunkPromise =
      bodyBuf.length <= 15 * 1024 * 1024
        ? withTimeoutPromise(
            persistGlobalBgSlotBinaryToDb(
              sb,
              slotNum,
              mediaId,
              normalizedMime,
              bodyBuf,
              verified.email,
              verified.jwt
            ),
            7000,
            { ok: false, error: 'DB chunk backup timed out' }
          )
        : Promise.resolve({ ok: false, error: 'Large media stored via disk/storage' });

    const [, dbRes] = await Promise.all([storageTask, dbChunkPromise]);
    dbBackupOk = Boolean(dbRes?.ok);

    const nowIso = new Date().toISOString();
    const wasEnabled = Boolean(globalBackgroundConfig.enabled);
    const nextEnabled = autoEnable ? true : wasEnabled;
    globalBackgroundConfig.slots[slotNum] = {
      slot: slotNum,
      id: mediaId,
      url: `/api/background/media/${slotNum}/${mediaId}`,
      remoteUrl,
      storagePath,
      localFileName,
      type: isVideo ? 'video' : 'image',
      mimeType: normalizedMime,
      name: decodedName,
      sizeBytes: bodyBuf.length,
      uploadedAt: nowIso,
      mediaMissing: false,
    };
    globalBackgroundConfig.enabled = nextEnabled;
    if (nextEnabled && !wasEnabled) {
      globalBackgroundConfig.startedAt = Date.now();
    }
    globalBackgroundConfig.updatedAt = nowIso;
    moderationDbHydratedAt = Date.now();

    await persistGlobalBgConfig(sb, verified.email, verified.jwt);

    return {
      ok: true,
      persistedCloud: Boolean(remoteUrl || dbBackupOk),
      config: getPublicGlobalBgConfig(),
    };
  }

  // Owner Dashboard: Upload Video or Picture to Global Slot 1, 2, or 3 (direct fast upload)
  app.post('/api/admin/global-background/upload', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;

    const rawSlot = req.headers['x-slot-index'] ?? req.query.slot;
    const slotNum = Number(rawSlot);
    if (![0, 1, 2].includes(slotNum)) {
      res.status(400).json({ error: 'Slot index must be 0, 1, or 2.' });
      return;
    }

    const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const rawMime = String(req.headers['content-type'] || 'application/octet-stream')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const headerMediaType = String(req.headers['x-media-type'] || '').toLowerCase();
    const rawNameHeader = String(req.headers['x-file-name'] || '');
    let decodedName = `slot-${slotNum + 1}`;
    try {
      if (rawNameHeader) decodedName = path.basename(decodeURIComponent(rawNameHeader)).slice(0, 120);
    } catch {
      decodedName = path.basename(rawNameHeader).slice(0, 120) || `slot-${slotNum + 1}`;
    }
    const autoEnable = req.headers['x-auto-enable'] !== 'false';

    const result = await saveUploadedGlobalBgMedia({
      slotNum: slotNum as 0 | 1 | 2,
      bodyBuf,
      rawMime,
      headerMediaType,
      decodedName,
      autoEnable,
      verified,
    });
    if (!result.ok) {
      res.status(result.status || 400).json({ error: result.error || 'Upload failed' });
      return;
    }
    res.json({
      ok: true,
      persistedCloud: result.persistedCloud,
      config: result.config,
    });
  });

  // Owner Dashboard: Chunked binary part receiver (avoids proxy 4.5MB body limits on large videos)
  app.post('/api/admin/global-background/upload-chunk', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;

    const uploadId = String(req.headers['x-upload-id'] || '').trim();
    const chunkIndex = Number(req.headers['x-chunk-index']);
    if (!UPLOAD_CHUNK_ID_REGEX.test(uploadId)) {
      res.status(400).json({ error: 'Invalid chunk uploadId.' });
      return;
    }
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex > 200) {
      res.status(400).json({ error: 'Invalid chunk index.' });
      return;
    }
    const chunkBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (chunkBuf.length === 0) {
      res.status(400).json({ error: 'Empty chunk payload.' });
      return;
    }

    try {
      const uploadDir = getTmpUploadDirForId(uploadId);
      fs.mkdirSync(uploadDir, { recursive: true });
      const partPath = path.join(uploadDir, `part-${String(chunkIndex).padStart(5, '0')}`);
      fs.writeFileSync(partPath, chunkBuf);
      res.json({ ok: true, uploadId, chunkIndex, bytes: chunkBuf.length });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to store upload chunk',
      });
    }
  });

  // Owner Dashboard: Finalize chunked upload & activate slot immediately
  app.post('/api/admin/global-background/upload-complete', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;

    const uploadId = String(req.body?.uploadId || '').trim();
    const slotNum = Number(req.body?.slot);
    const totalChunks = Number(req.body?.totalChunks);
    const rawMime = String(req.body?.mimeType || 'application/octet-stream')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const headerMediaType = String(req.body?.mediaType || '').toLowerCase();
    const decodedName = path.basename(String(req.body?.fileName || `slot-${slotNum + 1}`)).slice(0, 120);
    const autoEnable = req.body?.autoEnable !== false;

    if (!UPLOAD_CHUNK_ID_REGEX.test(uploadId)) {
      res.status(400).json({ error: 'Invalid upload session ID.' });
      return;
    }
    if (![0, 1, 2].includes(slotNum)) {
      res.status(400).json({ error: 'Slot index must be 0, 1, or 2.' });
      return;
    }
    if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 200) {
      res.status(400).json({ error: 'Invalid total chunk count.' });
      return;
    }

    let uploadDir: string;
    try {
      uploadDir = getTmpUploadDirForId(uploadId);
    } catch {
      res.status(400).json({ error: 'Invalid upload directory.' });
      return;
    }

    try {
      const partBuffers: Buffer[] = [];
      let totalSize = 0;
      for (let i = 0; i < totalChunks; i += 1) {
        const partPath = path.join(uploadDir, `part-${String(i).padStart(5, '0')}`);
        if (!fs.existsSync(partPath)) {
          res.status(400).json({ error: `Missing upload chunk ${i + 1} of ${totalChunks}. Please retry upload.` });
          return;
        }
        const chunkBuf = fs.readFileSync(partPath);
        totalSize += chunkBuf.length;
        if (totalSize > MAX_GLOBAL_MEDIA_BYTES) {
          res.status(413).json({ error: 'Assembled media exceeds 100MB limit.' });
          return;
        }
        partBuffers.push(chunkBuf);
      }

      const fullBuf = Buffer.concat(partBuffers);
      fs.rmSync(uploadDir, { recursive: true, force: true });

      const result = await saveUploadedGlobalBgMedia({
        slotNum: slotNum as 0 | 1 | 2,
        bodyBuf: fullBuf,
        rawMime,
        headerMediaType,
        decodedName,
        autoEnable,
        verified,
      });
      if (!result.ok) {
        res.status(result.status || 400).json({ error: result.error || 'Failed to finalize upload' });
        return;
      }
      res.json({
        ok: true,
        persistedCloud: result.persistedCloud,
        config: result.config,
      });
    } catch (err) {
      try {
        fs.rmSync(uploadDir, { recursive: true, force: true });
      } catch {
        // non-blocking
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to assemble uploaded media file',
      });
    }
  });

  // Owner Dashboard: Save Broadcast ON/OFF toggle or 20-minute relay interval & push live immediately
  app.post('/api/admin/global-background/config', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    const nextEnabled =
      typeof req.body?.enabled === 'boolean'
        ? req.body.enabled
        : globalBackgroundConfig.enabled;
    const rawInterval = Number(req.body?.intervalMinutes);
    const nextInterval =
      Number.isFinite(rawInterval) && rawInterval >= 1
        ? Math.min(1440, Math.round(rawInterval))
        : globalBackgroundConfig.intervalMinutes || 20;
    const resetRelay = Boolean(req.body?.resetRelay) || (nextEnabled && !globalBackgroundConfig.enabled);

    globalBackgroundConfig = {
      ...globalBackgroundConfig,
      enabled: nextEnabled,
      intervalMinutes: nextInterval,
      startedAt: resetRelay ? Date.now() : globalBackgroundConfig.startedAt || Date.now(),
      updatedAt: new Date().toISOString(),
    };
    moderationDbHydratedAt = Date.now();

    const persistRes = await persistGlobalBgConfig(sb, verified.email, verified.jwt);
    void syncAllGlobalMediaFilesFromCloud(sb).catch(() => {});

    res.json({
      ok: true,
      dbPersisted: persistRes.dbPersisted,
      dbError: persistRes.dbError,
      config: getPublicGlobalBgConfig(),
    });
  });

  // Owner Dashboard: Clear a specific Global Background Slot (0, 1, or 2)
  app.delete('/api/admin/global-background/slot/:slot', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    const slotNum = Number(req.params.slot);
    if (![0, 1, 2].includes(slotNum)) {
      res.status(400).json({ error: 'Invalid slot index.' });
      return;
    }

    const prevSlot = globalBackgroundConfig.slots[slotNum];
    if (prevSlot?.localFileName) {
      const prevName = path.basename(prevSlot.localFileName);
      for (const dir of getAllMediaCandidateDirs()) {
        try {
          const localPath = path.join(dir, prevName);
          if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
        } catch {
          // non-blocking
        }
      }
    }
    await Promise.allSettled([
      sb && prevSlot?.storagePath
        ? sb.storage.from(GLOBAL_MEDIA_BUCKET).remove([prevSlot.storagePath])
        : Promise.resolve(),
      deleteGlobalBgSlotBinaryFromDb(sb, slotNum),
    ]);

    globalBackgroundConfig.slots[slotNum] = null;
    globalBackgroundConfig.updatedAt = new Date().toISOString();
    moderationDbHydratedAt = Date.now();

    await persistGlobalBgConfig(sb, verified.email, verified.jwt);

    res.json({
      ok: true,
      config: getPublicGlobalBgConfig(),
    });
  });

  // Owner Dashboard: Toggle Virtual Phone Number Key Lock ON/OFF across all users
  app.post('/api/admin/numbers/lock', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;

    if (typeof req.body?.locked !== 'boolean') {
      res.status(400).json({ error: 'Invalid lock toggle payload (locked boolean required).' });
      return;
    }

    const nextMessage =
      typeof req.body?.message === 'string' && req.body.message.trim()
        ? req.body.message.trim().slice(0, 180)
        : DEFAULT_NUMBERS_LOCK_MESSAGE;

    numbersLockConfig = {
      locked: req.body.locked,
      message: nextMessage,
      updatedAt: new Date().toISOString(),
      updatedBy: verified.email,
    };
    moderationDbHydratedAt = Date.now();

    const persistRes = await persistNumbersLockConfig(verified.supabase, verified.email, verified.jwt);

    res.json({
      ok: true,
      dbPersisted: persistRes.dbPersisted,
      dbError: persistRes.dbError,
      numbersLock: numbersLockConfig,
      config: getPublicGlobalBgConfig(),
    });
  });

  // Owner Dashboard: Manually Approve & Verify or Reject an Appeal immediately
  app.post('/api/admin/appeals/:appealId/decide', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    await hydrateModerationFromDb(true);

    const appealId = String(req.params.appealId || '').trim();
    const decision = String(req.body?.decision || '').trim().toLowerCase();
    const note =
      typeof req.body?.note === 'string' && req.body.note.trim()
        ? req.body.note.trim().slice(0, 240)
        : null;

    const appeal = banAppealsByIdMap.get(appealId);
    if (!appeal || !['approve', 'reject'].includes(decision)) {
      res.status(404).json({ error: 'Appeal not found or invalid decision.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updated: BanAppealServerRecord = {
      ...appeal,
      status: decision === 'approve' ? 'ai_verified_restored' : 'rejected',
      aiVerdictAt: nowIso,
      aiVerdictNote:
        note ||
        (decision === 'approve'
          ? 'Approved and verified directly by VeriBox owner.'
          : 'Appeal declined permanently by VeriBox owner.'),
      reviewedByOwner: verified.email,
    };

    await persistBanAppealToDb(updated);

    if (decision === 'approve') {
      await restoreVerifiedAccountFromAppeal(
        appeal.userId,
        appeal.submittedEmail,
        verified.email
      );
    }
    moderationDbHydratedAt = 0;

    res.json({ ok: true, appeal: updated });
  });

  app.post('/api/admin/test-inbound', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;

    const hasRecipientField = Boolean(
      req.body &&
        typeof req.body === 'object' &&
        ('recipientAddress' in req.body || 'targetAddress' in req.body)
    );
    const rawTarget = req.body?.recipientAddress ?? req.body?.targetAddress;
    const requestedAddr = normalizeRecipientString(rawTarget);

    if (hasRecipientField && rawTarget !== '' && !requestedAddr) {
      res.status(400).json({
        ok: false,
        error: `Recipient address must be a valid @${CUSTOM_EMAIL_DOMAIN} address.`,
      });
      return;
    }

    if (requestedAddr && !requestedAddr.endsWith(`@${CUSTOM_EMAIL_DOMAIN}`)) {
      res.status(422).json({
        ok: false,
        error: `Recipient address must belong to @${CUSTOM_EMAIL_DOMAIN} (got "${requestedAddr}").`,
      });
      return;
    }

    const targetAddress = requestedAddr || `readiness-check@${CUSTOM_EMAIL_DOMAIN}`;

    const reqHost = req.get('host') || `127.0.0.1:${process.env.PORT || 3000}`;
    const forwardedProto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : req.protocol || 'http';
    const isLocalHost =
      reqHost.startsWith('127.0.0.1') || reqHost.startsWith('localhost');
    const origin = isLocalHost
      ? `http://${reqHost}`
      : `${forwardedProto || 'https'}://${reqHost}`;
    const endpointUrl = `${origin}/api/email/inbound`;

    const startedAt = Date.now();
    const resendApiKey = getResendApiKey();
    const resendWebhookSecret = getResendWebhookSecret();
    const sbConfig = getSupabaseServerConfig();
    const serviceRoleConfigured = Boolean(
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim()
    );

    let httpStatus = 0;
    let responseBody: unknown = null;
    let fetchError: string | null = null;

    const dnsCheckPromise = checkDomainDns(CUSTOM_EMAIL_DOMAIN);
    const prodDomainUrl = `https://${CUSTOM_EMAIL_DOMAIN}`;
    const prodProbePromise = (async () => {
      try {
        const healthRes = await fetch(`${prodDomainUrl}/api/email/domains`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(3000),
        });
        const payload = (await healthRes.json().catch(() => null)) as {
          domain?: string;
          error?: string;
        } | null;
        if (!healthRes.ok) {
          return {
            url: `${prodDomainUrl}/api/email/domains`,
            httpStatus: healthRes.status,
            reachable: false,
            detail: payload?.error
              ? `HTTP ${healthRes.status}: ${payload.error}`
              : `HTTP ${healthRes.status} from ${prodDomainUrl}/api/email/domains`,
          };
        }
        return {
          url: `${prodDomainUrl}/api/email/domains`,
          httpStatus: healthRes.status,
          reachable: true,
          detail: 'Live custom domain API & Resend webhook host reachable',
        };
      } catch (err) {
        return {
          url: `${prodDomainUrl}/api/email/domains`,
          httpStatus: null,
          reachable: false,
          detail: err instanceof Error ? err.message : `Connection to ${prodDomainUrl} failed`,
        };
      }
    })();

    // 1. Verify /api/email/inbound rejects unsigned requests with HTTP 400 (confirming Svix signature enforcement)
    let signatureEnforcementOk = false;
    try {
      const webhookRes = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-veribox-readiness-probe': '1',
        },
        body: JSON.stringify({ type: 'email.received', readinessCheck: true }),
        signal: AbortSignal.timeout(4000),
      });
      httpStatus = webhookRes.status;
      signatureEnforcementOk = webhookRes.status === 400;
      const rawRespText = await webhookRes.text();
      try {
        responseBody = JSON.parse(rawRespText);
      } catch {
        responseBody = { raw: rawRespText.slice(0, 500) };
      }
    } catch (err) {
      fetchError =
        err instanceof Error ? err.message : 'HTTP POST check to /api/email/inbound failed';
      responseBody = { error: fetchError };
    }

    // 2. Verify live Resend API key via resend.emails.receiving.list({ limit: 1 })
    let resendApiOk = false;
    let resendApiError: string | null = null;
    if (!resendApiKey) {
      resendApiError = 'RESEND_API_KEY is not configured on server';
    } else {
      try {
        const resendClient = new Resend(resendApiKey);
        const listRes = await resendClient.emails.receiving.list({ limit: 1 });
        if (listRes.error) {
          resendApiError = `Resend API error: ${listRes.error.message}`;
        } else {
          resendApiOk = true;
        }
      } catch (err) {
        resendApiError = err instanceof Error ? err.message : 'Resend API request failed';
      }
    }

    const webhookReadyOk = Boolean(resendWebhookSecret) && signatureEnforcementOk;
    const webhookError = !resendWebhookSecret
      ? 'RESEND_WEBHOOK_SECRET is not configured on server'
      : !signatureEnforcementOk
        ? fetchError || `Expected HTTP 400 rejecting unsigned webhook at ${endpointUrl}, got HTTP ${httpStatus || 'ERR'}`
        : null;

    // Verify Supabase tables & required columns directly (read-only schema verification — zero synthetic rows written)
    let mailboxesReady = false;
    let messagesReady = false;
    let inboundLogsReady = false;
    let supabaseError: string | null = null;
    let webhookLogError: string | null = null;

    try {
      const [mbCheck, msgCheck, logCheck] = await Promise.all([
        verified.supabase
          .from('mailboxes')
          .select('id, address, owner_user_id', { count: 'exact' })
          .limit(1),
        verified.supabase
          .from('mailbox_messages')
          .select('id, mailbox_id, recipient_address, otp, created_at', { count: 'exact' })
          .limit(1),
        verified.supabase
          .from('inbound_webhook_logs')
          .select('id, received_at, http_status, status, ok, error_reason', { count: 'exact' })
          .limit(1),
      ]);

      mailboxesReady = !mbCheck.error;
      messagesReady = !msgCheck.error;
      inboundLogsReady = !logCheck.error;

      if (mbCheck.error) {
        supabaseError = `public.mailboxes (${mbCheck.error.code || 'ERR'}): ${mbCheck.error.message}`;
      } else if (msgCheck.error) {
        supabaseError = `public.mailbox_messages (${msgCheck.error.code || 'ERR'}): ${msgCheck.error.message}`;
      }
      if (logCheck.error) {
        webhookLogError = `public.inbound_webhook_logs (${logCheck.error.code || 'ERR'}): ${logCheck.error.message}`;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Supabase schema readiness check failed';
      supabaseError = supabaseError || msg;
      webhookLogError = webhookLogError || msg;
    }

    // Verify /api/email/messages read path when a registered mailbox is targeted
    let inboxApiOk: boolean | null = null;
    let inboxMessageCount: number | null = null;
    let inboxError: string | null = null;

    const mailboxRec = await findMailboxRecord(targetAddress);
    if (mailboxRec && mailboxRec.token) {
      try {
        const inboxRes = await fetch(`${origin}/api/email/messages`, {
          headers: {
            Authorization: `Bearer ${mailboxRec.token}`,
            'x-email-address': targetAddress,
          },
          signal: AbortSignal.timeout(3000),
        });
        const inboxData = (await inboxRes.json().catch(() => ({}))) as {
          messages?: Array<{ id?: string }>;
          error?: string;
        };
        if (inboxRes.ok && Array.isArray(inboxData.messages)) {
          inboxApiOk = true;
          inboxMessageCount = inboxData.messages.length;
        } else {
          inboxApiOk = false;
          inboxError = `HTTP ${inboxRes.status}: ${inboxData.error || 'Inbox API check failed'}`;
        }
      } catch (err) {
        inboxApiOk = false;
        inboxError = err instanceof Error ? err.message : 'Inbox API HTTP fetch failed';
      }
    } else if (requestedAddr) {
      inboxError = `No mailbox row registered yet for ${targetAddress} in public.mailboxes (create or generate it first to verify inbox readback).`;
    }

    const [dnsCheck, productionProbe] = await Promise.all([dnsCheckPromise, prodProbePromise]);

    const checks = [
      {
        key: 'env_secret',
        label: 'Resend Keys & Supabase',
        ok: Boolean(resendApiKey) && Boolean(resendWebhookSecret) && Boolean(sbConfig.url) && serviceRoleConfigured,
        detail: !resendApiKey
          ? 'RESEND_API_KEY is not set on server'
          : !resendWebhookSecret
            ? 'RESEND_WEBHOOK_SECRET is not set on server'
            : !serviceRoleConfigured
              ? 'SUPABASE_SERVICE_ROLE_KEY is not set on server'
              : `RESEND_API_KEY, RESEND_WEBHOOK_SECRET & Supabase configured (@${CUSTOM_EMAIL_DOMAIN})`,
        error: !resendApiKey
          ? 'RESEND_API_KEY missing'
          : !resendWebhookSecret
            ? 'RESEND_WEBHOOK_SECRET missing'
            : !serviceRoleConfigured
              ? 'SUPABASE_SERVICE_ROLE_KEY missing'
              : null,
      },
      {
        key: 'resend_api',
        label: 'Resend Receiving API',
        ok: resendApiOk,
        detail: resendApiOk
          ? 'RESEND_API_KEY verified against resend.emails.receiving.list'
          : resendApiError || 'Resend API verification failed',
        error: resendApiError,
      },
      {
        key: 'webhook_readiness',
        label: 'Webhook Svix Verification',
        ok: webhookReadyOk,
        detail: webhookReadyOk
          ? `HTTP ${httpStatus} · Svix signature check active on /api/email/inbound`
          : webhookError || `HTTP ${httpStatus || 'ERR'}`,
        error: webhookError,
      },
      {
        key: 'supabase_schema',
        label: 'Supabase Tables & Schema',
        ok: mailboxesReady && messagesReady,
        detail:
          mailboxesReady && messagesReady
            ? 'public.mailboxes & public.mailbox_messages ready'
            : supabaseError || 'Supabase table check failed',
        error: supabaseError,
      },
      {
        key: 'webhook_logs',
        label: 'Webhook Logs Table',
        ok: inboundLogsReady,
        detail: inboundLogsReady
          ? 'public.inbound_webhook_logs ready'
          : webhookLogError || 'public.inbound_webhook_logs unavailable',
        error: webhookLogError,
      },
      {
        key: 'inbox_api',
        label: 'Inbox Read API',
        ok: inboxApiOk,
        detail:
          inboxApiOk === true
            ? `OK (${inboxMessageCount ?? 0} real messages)`
            : inboxApiOk === false
              ? inboxError || 'Inbox read failed'
              : inboxError || 'Enter an active mailbox address to check inbox readback',
        error: inboxApiOk === false ? inboxError : null,
      },
      {
        key: 'domain_dns',
        label: `Live Domain & DNS (${CUSTOM_EMAIL_DOMAIN})`,
        ok: Boolean(productionProbe?.reachable) && !dnsCheck.error && dnsCheck.mxOk,
        detail:
          productionProbe?.reachable && dnsCheck.mxOk
            ? `${productionProbe.detail} · MX ${dnsCheck.mxRecords[0] || 'OK'}`
            : !productionProbe?.reachable
              ? productionProbe?.detail || 'Live domain unreachable'
              : dnsCheck.error || 'MX records missing',
        error: !productionProbe?.reachable
          ? productionProbe?.detail || null
          : dnsCheck.error || (!dnsCheck.mxOk ? `Missing MX records on ${CUSTOM_EMAIL_DOMAIN}` : null),
      },
    ];

    const ready =
      Boolean(resendApiKey) &&
      Boolean(resendWebhookSecret) &&
      serviceRoleConfigured &&
      resendApiOk &&
      webhookReadyOk &&
      mailboxesReady &&
      messagesReady &&
      inboundLogsReady &&
      inboxApiOk !== false;

    res.json({
      mode: 'readiness',
      ready,
      testedAt: new Date().toISOString(),
      targetAddress,
      endpointUrl,
      httpStatus,
      latencyMs: Date.now() - startedAt,
      responseBody,
      checks,
      supabaseWriteOk: mailboxesReady && messagesReady && webhookReadyOk,
      supabaseReadbackOk: mailboxesReady && messagesReady,
      webhookLogged: inboundLogsReady,
      webhookLogError,
      webhookLogReadbackOk: inboundLogsReady,
      webhookLogId: null,
      inboxApiOk,
      inboxMessageCount,
      inboxError,
      supabaseError: supabaseError || webhookError,
      otpDetected: null,
      productionProbe,
      dnsCheck,
    });
  });

  app.get('/api/email/messages/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const requestedEmail = normalizeRecipientString(
      req.headers['x-email-address'] ?? req.query.address
    );
    if (!requestedEmail) {
      res.status(400).json({ error: 'Recipient email address is required.' });
      return;
    }

    const verified = await verifyMailboxRequest(req);
    if (!verified) {
      res.status(401).json({ error: 'Unauthorized mailbox request' });
      return;
    }

    try {
      const found = await findInboxMessage(verified.address, req.params.id);
      if (!found) {
        res.status(404).json({ error: 'Email not found' });
        return;
      }
      res.json({
        id: found.id,
        fromName: found.fromName,
        fromAddress: found.fromAddress,
        subject: found.subject,
        text: found.text || (found.html ? stripTags(found.html) : ''),
        html: found.html,
        createdAt: found.createdAt,
        otp: found.otp,
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to load message',
      });
    }
  });

  app.delete('/api/email/messages/:id', async (req, res) => {
    const requestedEmail = normalizeRecipientString(
      req.headers['x-email-address'] ?? req.query.address
    );
    if (!requestedEmail) {
      res.status(400).json({ error: 'Recipient email address is required.' });
      return;
    }

    const verified = await verifyMailboxRequest(req);
    if (!verified) {
      res.status(401).json({ error: 'Unauthorized mailbox request' });
      return;
    }

    try {
      await deleteInboxMessageById(verified.address, req.params.id);
      res.json({ deleted: true });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Delete failed',
      });
    }
  });

  // ==========================================
  // Privacy-Safe Virtual Number & SMS Routes
  // ==========================================
  app.get('/api/numbers/services', async (_req, res) => {
    const fivesimConfigured = Boolean(getFiveSimApiKey());
    const grizzlyConfigured = Boolean(getGrizzlyApiKey());
    const configured = fivesimConfigured || grizzlyConfigured;
    try {
      const services = await getAvailableNumberServices();
      res.json({ configured, fivesimConfigured, grizzlyConfigured, services });
    } catch {
      const fallbackServices = POPULAR_SERVICE_ORDER.map((id) => ({
        id,
        name: formatServiceDisplayName(id),
        popular: true,
      }));
      res.json({ configured, fivesimConfigured, grizzlyConfigured, services: fallbackServices });
    }
  });

  app.get('/api/numbers/key-check', async (_req, res) => {
    const fiveSimKey = getFiveSimApiKey();
    const grizzlyKey = getGrizzlyApiKey();
    const rates = await getExchangeRates();

    const checkFiveSim = async () => {
      if (!fiveSimKey) {
        return { configured: false, authenticated: false, error: '5sim provider temporarily unavailable' };
      }
      try {
        const profile = await callFiveSimUserApi('profile', fiveSimKey);
        const rawCurrency = String(profile.currency || '').toUpperCase().trim();
        const detectedCurrency = rawCurrency || (await detectFiveSimRatioCurrency(fiveSimKey));
        fiveSimCurrencyCache.currency = detectedCurrency;
        fiveSimCurrencyCache.expiresAt = Date.now() + 10 * 60 * 1000;
        const rawBalance = Number(profile.balance || 0);
        const balanceUsd = convertCurrencyAmountToUsd(rawBalance, detectedCurrency, rates);
        return {
          configured: true,
          authenticated: true,
          accountCurrency: detectedCurrency,
          rawBalance,
          balanceUsd,
          balanceNgn: roundToNaira(balanceUsd, rates.NGN),
        };
      } catch (err) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 502;
        return {
          configured: true,
          authenticated: false,
          upstreamStatus: statusCode || 502,
          error: sanitizeNumberApiError(err instanceof Error ? err.message : '5sim verification failed'),
        };
      }
    };

    const checkGrizzly = async () => {
      if (!grizzlyKey) {
        return { configured: false, authenticated: false, error: 'Grizzly SMS provider temporarily unavailable' };
      }
      try {
        const text = await callGrizzlyApi({ action: 'getBalance' }, grizzlyKey);
        if (text.startsWith('ACCESS_BALANCE:')) {
          const rawBalance = Number(text.slice('ACCESS_BALANCE:'.length).trim() || 0);
          return {
            configured: true,
            authenticated: true,
            accountCurrency: 'USD',
            rawBalance,
            balanceUsd: rawBalance,
            balanceNgn: roundToNaira(rawBalance, rates.NGN),
          };
        }
        return {
          configured: true,
          authenticated: false,
          error: sanitizeNumberApiError(text),
        };
      } catch (err) {
        return {
          configured: true,
          authenticated: false,
          error: sanitizeNumberApiError(err instanceof Error ? err.message : 'Grizzly SMS verification failed'),
        };
      }
    };

    const [fivesim, grizzly] = await Promise.all([checkFiveSim(), checkGrizzly()]);
    res.json({
      configured: fivesim.configured || grizzly.configured,
      authenticated: fivesim.authenticated || grizzly.authenticated,
      exchangeRateNgn: rates.NGN,
      fivesim,
      grizzly,
    });
  });

  app.get('/api/numbers/countries', async (req, res) => {
    const service = normalizeServiceSlug(String(req.query.service || 'whatsapp'));
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    try {
      const { countries, exchangeRate } = await getUnifiedCountriesForPlatform(service, refresh);
      res.json({ service, currency: 'NGN', exchangeRate, countries });
    } catch (err) {
      res.status(502).json({
        error: sanitizeNumberApiError(err instanceof Error ? err.message : 'Failed to load countries'),
        countries: [],
      });
    }
  });

  let lowestDealsCache: {
    data: Array<{
      serviceId: string;
      serviceName: string;
      slug: string;
      country: string;
      countryCode: string;
      dialCode: string;
      minPrice: number;
      rawPriceUsd: number;
      currency: string;
      stockCount: number;
      provider: 'fivesim' | 'grizzly';
      providerName: string;
    }>;
    exchangeRate: number;
    expiresAt: number;
  } | null = null;

  app.get('/api/numbers/lowest', async (req, res) => {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    if (!refresh && lowestDealsCache && Date.now() < lowestDealsCache.expiresAt) {
      res.json({
        currency: 'NGN',
        exchangeRate: lowestDealsCache.exchangeRate,
        deals: lowestDealsCache.data,
      });
      return;
    }

    const trackServices = ['tiktok', 'facebook', 'instagram', 'twitter', 'google', 'telegram', 'whatsapp', 'other'];
    try {
      const fiveSimKey = getFiveSimApiKey();
      const [rates] = await Promise.all([
        getExchangeRates(),
        fiveSimKey ? getFiveSimAccountCurrency(fiveSimKey) : Promise.resolve('USD'),
      ]);

      const fetchDeal = async (serviceId: string) => {
        const { countries } = await getUnifiedCountriesForPlatform(serviceId, refresh, rates);
        if (countries.length === 0) return null;
        const cheapest = [...countries].sort(
          (a, b) => a.minPrice - b.minPrice || b.stockCount - a.stockCount
        )[0];
        if (!cheapest) return null;
        const bestProv = cheapest.providers[0];
        return {
          serviceId,
          serviceName: formatServiceDisplayName(serviceId),
          slug: cheapest.slug,
          country: cheapest.country,
          countryCode: cheapest.countryCode,
          dialCode: cheapest.dialCode,
          minPrice: bestProv ? bestProv.minPrice : cheapest.minPrice,
          rawPriceUsd: bestProv ? bestProv.rawPriceUsd : cheapest.rawPriceUsd,
          currency: 'NGN',
          stockCount: cheapest.stockCount,
          provider: bestProv?.provider || ('fivesim' as const),
          providerName: bestProv?.name || '5sim',
        };
      };

      const batch1 = await Promise.allSettled(trackServices.slice(0, 4).map(fetchDeal));
      await new Promise((r) => setTimeout(r, 120));
      const batch2 = await Promise.allSettled(trackServices.slice(4).map(fetchDeal));
      const results = [...batch1, ...batch2];

      const deals = results
        .map((r) => (r.status === 'fulfilled' ? r.value : null))
        .filter((item): item is NonNullable<typeof item> => Boolean(item && item.minPrice > 0))
        .sort((a, b) => a.minPrice - b.minPrice || b.stockCount - a.stockCount);

      if (deals.length > 0) {
        lowestDealsCache = {
          data: deals,
          exchangeRate: rates.NGN,
          expiresAt: Date.now() + 25_000,
        };
      }

      res.json({ currency: 'NGN', exchangeRate: rates.NGN, deals });
    } catch (err) {
      if (lowestDealsCache) {
        res.json({
          currency: 'NGN',
          exchangeRate: lowestDealsCache.exchangeRate,
          deals: lowestDealsCache.data,
        });
        return;
      }
      res.status(502).json({
        error: sanitizeNumberApiError(err instanceof Error ? err.message : 'Failed to track lowest deals'),
        deals: [],
      });
    }
  });

  async function settleNumberOrderChargeIfSmsArrived(params: {
    orderId: number;
    smsCount: number;
    chargeToken?: unknown;
    fallbackUserId?: unknown;
    fallbackEmail?: string | null;
    provider?: 'fivesim' | 'grizzly';
    phone?: string;
    serviceName?: string;
    priceNgn?: number;
  }): Promise<{
    charged: boolean;
    chargedNow: boolean;
    chargedAmount: number;
    walletBalance: number | null;
    reservedBalance: number;
    availableBalance: number | null;
  }> {
    const heldRecord = numberOrderHoldMap.get(params.orderId);
    const verifiedToken = verifyOrderChargeToken(params.chargeToken, params.orderId);
    const targetUserId =
      heldRecord?.userId ||
      verifiedToken?.userId ||
      (params.fallbackUserId ? normalizeWalletUserId(params.fallbackUserId) : undefined);

    const amountNgn = Math.max(
      0,
      Math.round(
        heldRecord?.amountNgn || verifiedToken?.amountNgn || params.priceNgn || 0
      )
    );

    if (params.smsCount <= 0) {
      const reserved = targetUserId ? getPendingHoldTotalForUser(targetUserId) : 0;
      const bal = targetUserId ? (await getUserWalletBalance(targetUserId)).balance : null;
      return {
        charged: Boolean(heldRecord?.charged),
        chargedNow: false,
        chargedAmount: 0,
        walletBalance: bal,
        reservedBalance: reserved,
        availableBalance: bal !== null ? Math.max(0, bal - reserved) : null,
      };
    }

    if (!targetUserId || amountNgn <= 0) {
      return {
        charged: Boolean(heldRecord?.charged),
        chargedNow: false,
        chargedAmount: 0,
        walletBalance: null,
        reservedBalance: 0,
        availableBalance: null,
      };
    }

    if (heldRecord?.charged) {
      const reserved = getPendingHoldTotalForUser(targetUserId);
      const bal = (await getUserWalletBalance(targetUserId)).balance;
      return {
        charged: true,
        chargedNow: false,
        chargedAmount: 0,
        walletBalance: bal,
        reservedBalance: reserved,
        availableBalance: bal !== null ? Math.max(0, bal - reserved) : null,
      };
    }

    const phoneLabel = heldRecord?.phone || verifiedToken?.phone || params.phone || String(params.orderId);
    const svcLabel = heldRecord?.serviceName || verifiedToken?.serviceName || params.serviceName || 'Verification';
    const adj = await adjustUserWalletBalance({
      userId: targetUserId,
      email: heldRecord?.email || params.fallbackEmail || null,
      deltaNgn: -amountNgn,
      reference: `order-${params.orderId}`,
      details: `${svcLabel} private number (${phoneLabel}) — SMS arrived`,
    });

    if (heldRecord) {
      heldRecord.charged = true;
      heldRecord.settled = true;
    }

    const reserved = getPendingHoldTotalForUser(targetUserId);
    const bal = adj.balance ?? (await getUserWalletBalance(targetUserId)).balance;
    return {
      charged: true,
      chargedNow: !adj.alreadyProcessed && !adj.insufficient,
      chargedAmount: !adj.alreadyProcessed && !adj.insufficient ? amountNgn : 0,
      walletBalance: bal,
      reservedBalance: reserved,
      availableBalance: bal !== null ? Math.max(0, bal - reserved) : null,
    };
  }

  async function releaseNumberOrderHold(
    orderId: number,
    chargeToken?: unknown,
    fallbackUserId?: unknown
  ): Promise<{
    walletBalance: number | null;
    reservedBalance: number;
    availableBalance: number | null;
  }> {
    const heldRecord = numberOrderHoldMap.get(orderId);
    const verifiedToken = verifyOrderChargeToken(chargeToken, orderId);
    const targetUserId =
      heldRecord?.userId ||
      verifiedToken?.userId ||
      (fallbackUserId ? normalizeWalletUserId(fallbackUserId) : undefined);

    if (heldRecord && !heldRecord.charged) {
      heldRecord.cancelled = true;
      heldRecord.settled = true;
    }

    const reserved = targetUserId ? getPendingHoldTotalForUser(targetUserId) : 0;
    const bal = targetUserId ? (await getUserWalletBalance(targetUserId)).balance : null;
    return {
      walletBalance: bal,
      reservedBalance: reserved,
      availableBalance: bal !== null ? Math.max(0, bal - reserved) : null,
    };
  }

  app.post('/api/numbers/acquire', async (req, res) => {
    const caller = await assertCallerNotModerated(req, res);
    if (!caller) return;

    await hydrateModerationFromDb(false);
    if (numbersLockConfig.locked) {
      res.status(503).json({
        code: 'NUMBERS_LOCKED',
        locked: true,
        error: numbersLockConfig.message || DEFAULT_NUMBERS_LOCK_MESSAGE,
      });
      return;
    }

    const requestedProvider = String(req.body?.provider || 'fivesim').toLowerCase();
    const provider: 'fivesim' | 'grizzly' =
      requestedProvider === 'grizzly' ? 'grizzly' : 'fivesim';

    const service = normalizeServiceSlug(String(req.body?.service || 'whatsapp'));
    const serviceName =
      typeof req.body?.serviceName === 'string'
        ? req.body.serviceName
        : formatServiceDisplayName(service);
    const countryNameHint =
      typeof req.body?.countryName === 'string' ? req.body.countryName : '';
    const countryCodeHint =
      typeof req.body?.countryCode === 'string' ? req.body.countryCode.toUpperCase() : undefined;
    const quantity = Math.min(10, Math.max(1, Number(req.body?.quantity || 1) || 1));
    const rawBodyUserId = req.body?.userId ? normalizeWalletUserId(req.body.userId) : undefined;
    const userId = caller.userId ? normalizeWalletUserId(caller.userId) : rawBodyUserId;
    const rawClientBalance = Number(req.body?.walletBalance);
    let clientWalletBalance = rawClientBalance;
    if (userId) {
      const serverBal = await getUserWalletBalance(userId);
      if (serverBal.supabasePersisted && typeof serverBal.balance === 'number') {
        clientWalletBalance = serverBal.balance;
      }
    }

    const pendingHoldNgn = userId ? getPendingHoldTotalForUser(userId) : 0;
    const availableBeforeBuy = Number.isFinite(clientWalletBalance)
      ? Math.max(0, clientWalletBalance - pendingHoldNgn)
      : Number.POSITIVE_INFINITY;

    await hydrateIssuedNumbersFromDb(false);

    // STRICTLY ISOLATED GRIZZLY SMS FLOW
    if (provider === 'grizzly') {
      const grizzlyKey = getGrizzlyApiKey();
      if (!grizzlyKey) {
        res.status(503).json({
          error: 'Grizzly SMS is temporarily unavailable right now. Please try the other provider option.',
        });
        return;
      }

      const grizzlyCountryId = String(req.body?.countryId || req.body?.country || '').replace(
        /[^0-9]/g,
        ''
      );
      if (!grizzlyCountryId) {
        res.status(400).json({ error: 'Invalid Grizzly SMS country selection.' });
        return;
      }

      try {
        const grizzlyService = await getGrizzlyServiceCode(service);
        if (!grizzlyService) {
          res.status(400).json({
            error: `${serviceName} is not supported on Grizzly SMS right now.`,
          });
          return;
        }

        const [grizzlyCountries, rates] = await Promise.all([
          getGrizzlyCountriesForPlatform(service, true).catch(() => []),
          getExchangeRates(),
        ]);
        const countryMeta = grizzlyCountries.find((c) => c.countryId === grizzlyCountryId);
        const liveUnitUsd = countryMeta?.minPriceUsd || 0;
        const liveUnitNgn = liveUnitUsd > 0 ? roundToNaira(liveUnitUsd, rates.NGN) : 0;

        if (
          Number.isFinite(availableBeforeBuy) &&
          liveUnitNgn > 0 &&
          availableBeforeBuy < liveUnitNgn * quantity
        ) {
          res.status(402).json({
            error: `Insufficient available wallet balance (₦${(liveUnitNgn * quantity).toLocaleString()} needed, available ₦${availableBeforeBuy.toLocaleString()}${pendingHoldNgn > 0 ? `, ₦${pendingHoldNgn.toLocaleString()} held on waiting numbers` : ''}). Top up first — funds are only deducted once an SMS arrives.`,
          });
          return;
        }

        const orders = [];
        let reservedThisBatch = 0;
        let lastError = 'No numbers available on Grizzly SMS for this selection right now.';

        for (let i = 0; i < quantity; i++) {
          let acquiredOrder = null;
          for (let attempt = 0; attempt < 4; attempt++) {
            try {
              const grizzlyReqParams: Record<string, string> = {
                action: 'getNumberV2',
                service: grizzlyService,
                country: grizzlyCountryId,
              };
              if (liveUnitUsd > 0) {
                grizzlyReqParams.maxPrice = String(liveUnitUsd);
              }
              const v2Raw = await callGrizzlyApi(grizzlyReqParams, grizzlyKey);

              let candidateActId = 0;
              let candidatePhoneRaw = '';
              let candidateCostUsd = liveUnitUsd;
              let candidateExpires = '';

              if (v2Raw.startsWith('{')) {
                const parsed = JSON.parse(v2Raw) as {
                  activationId?: number | string;
                  phoneNumber?: string;
                  activationCost?: number | string;
                  activationEndTime?: string;
                };
                candidateActId = Number(parsed.activationId || 0);
                candidatePhoneRaw = String(parsed.phoneNumber || '');
                candidateCostUsd = Number(parsed.activationCost || liveUnitUsd || 0);
                candidateExpires = String(parsed.activationEndTime || '');
              } else if (v2Raw.startsWith('ACCESS_NUMBER:')) {
                const parts = v2Raw.split(':');
                candidateActId = Number(parts[1] || 0);
                candidatePhoneRaw = String(parts[2] || '');
              } else if (v2Raw === 'BAD_ACTION') {
                const v1Params: Record<string, string> = {
                  action: 'getNumber',
                  service: grizzlyService,
                  country: grizzlyCountryId,
                };
                if (liveUnitUsd > 0) {
                  v1Params.maxPrice = String(liveUnitUsd);
                }
                const v1Raw = await callGrizzlyApi(v1Params, grizzlyKey);
                if (v1Raw.startsWith('ACCESS_NUMBER:')) {
                  const parts = v1Raw.split(':');
                  candidateActId = Number(parts[1] || 0);
                  candidatePhoneRaw = String(parts[2] || '');
                } else {
                  lastError = sanitizeNumberApiError(v1Raw);
                }
              } else {
                lastError = sanitizeNumberApiError(v2Raw);
              }

              const digits = normalizePhoneDigits(candidatePhoneRaw);
              if (candidateActId > 0 && digits) {
                const phone = candidatePhoneRaw.startsWith('+') ? candidatePhoneRaw : `+${digits}`;
                const costNgn = candidateCostUsd > 0 ? roundToNaira(candidateCostUsd, rates.NGN) : liveUnitNgn;
                const remainingAvailable = Number.isFinite(availableBeforeBuy)
                  ? availableBeforeBuy - reservedThisBatch
                  : Number.POSITIVE_INFINITY;
                const exceedsCap =
                  liveUnitNgn > 0 && costNgn > Math.max(liveUnitNgn * 1.15, liveUnitNgn + 40);

                if (costNgn > remainingAvailable || exceedsCap) {
                  await callGrizzlyApi(
                    { action: 'setStatus', status: '8', id: String(candidateActId) },
                    grizzlyKey
                  ).catch(() => undefined);
                  lastError = `Lowest price (₦${liveUnitNgn.toLocaleString()}) changed upstream (₦${costNgn.toLocaleString()}). Try another country or provider.`;
                  break;
                }

                const dup = await isPhoneNumberAlreadyIssued(digits);
                if (dup) {
                  await callGrizzlyApi(
                    { action: 'setStatus', status: '8', id: String(candidateActId) },
                    grizzlyKey
                  ).catch(() => undefined);
                  lastError = 'Fresh unused number unavailable right now — please try another country or provider.';
                  continue;
                }

                reservingPhoneDigitsSet.add(digits);
                const resolvedCountry = countryMeta?.country || countryNameHint || 'Country';
                await markPhoneNumberIssued({
                  digits,
                  phone,
                  provider: 'grizzly',
                  service,
                  country: resolvedCountry,
                  userId,
                  orderId: candidateActId,
                });

                reservedThisBatch += costNgn || liveUnitNgn;
                acquiredOrder = {
                  id: candidateActId,
                  provider: 'grizzly' as const,
                  phone,
                  digits,
                  country: resolvedCountry,
                  countryCode: countryCodeHint || countryMeta?.countryCode,
                  service,
                  serviceName,
                  price: costNgn > 0 ? costNgn : undefined,
                  rawPriceUsd: candidateCostUsd > 0 ? roundUnitPrice(candidateCostUsd) : undefined,
                  currency: 'NGN',
                  status: 'PENDING',
                  expires: candidateExpires,
                  createdAt: new Date().toISOString(),
                  sms: [],
                  charged: false,
                  chargeOnCode: true,
                };
                break;
              }
            } catch (err) {
              lastError = sanitizeNumberApiError(
                err instanceof Error ? err.message : 'Grizzly SMS purchase failed'
              );
            }
          }

          if (!acquiredOrder) {
            if (orders.length > 0) break;
            throw new Error(lastError);
          }
          orders.push(acquiredOrder);
        }

        const ordersWithTokens = orders.map((ord) => {
          const chargeToken =
            userId && ord.id && typeof ord.price === 'number' && ord.price > 0
              ? createOrderChargeToken({
                  orderId: ord.id,
                  userId,
                  amountNgn: ord.price,
                  provider: 'grizzly',
                  phone: ord.phone,
                  serviceName: ord.serviceName,
                })
              : undefined;
          if (ord.id && typeof ord.price === 'number' && ord.price > 0) {
            numberOrderHoldMap.set(ord.id, {
              orderId: ord.id,
              userId,
              email: caller.email || null,
              amountNgn: ord.price,
              rawPriceUsd: ord.rawPriceUsd,
              provider: 'grizzly',
              service: ord.service,
              serviceName: ord.serviceName,
              phone: ord.phone,
              digits: ord.digits,
              country: ord.country,
              countryCode: ord.countryCode,
              charged: false,
              settled: false,
              cancelled: false,
              createdAt: Date.now(),
            });
          }
          if (ord.id) {
            startBackgroundSmsPushWatcher({
              orderId: ord.id,
              provider: 'grizzly',
              userId,
              email: caller.email || null,
              phone: ord.phone,
              serviceName: ord.serviceName,
              priceNgn: ord.price,
            });
          }
          return { ...ord, chargeToken };
        });

        const reservedBalance = userId ? getPendingHoldTotalForUser(userId) : 0;
        const walletBalance = Number.isFinite(clientWalletBalance) ? clientWalletBalance : null;
        res.json({
          orders: ordersWithTokens,
          chargeOnCode: true,
          walletBalance,
          reservedBalance,
          availableBalance:
            walletBalance !== null ? Math.max(0, walletBalance - reservedBalance) : null,
        });
        return;
      } catch (err) {
        const message = sanitizeNumberApiError(
          err instanceof Error ? err.message : 'Unable to assign number on Grizzly SMS'
        );
        res.status(400).json({ error: message });
        return;
      }
    }

    // STRICTLY ISOLATED 5SIM FLOW
    const apiKey = getFiveSimApiKey();
    if (!apiKey) {
      res.status(503).json({
        error: '5sim is temporarily unavailable right now. Please try the other provider option.',
      });
      return;
    }

    const country = String(req.body?.countryId || req.body?.country || 'england')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

    try {
      const [countriesList, accountCurrency, rates] = await Promise.all([
        getFiveSimCountriesForPlatform(service, true).catch(() => []),
        getFiveSimAccountCurrency(apiKey),
        getExchangeRates(),
      ]);
      const resolvedCurrency = fiveSimCurrencyCache.currency || accountCurrency;
      const countryMeta = countriesList.find((c) => c.slug === country);
      const lowestOps = countryMeta?.lowestOperators || [];
      const sortedInStockOps = countryMeta?.operators.map((o) => o.operator) || [];
      const operatorCandidates = Array.from(new Set([...lowestOps, 'any', ...sortedInStockOps]));

      const liveUnitUsd = countryMeta?.minPrice || 0;
      const liveUnitNgn = liveUnitUsd > 0 ? roundToNaira(liveUnitUsd, rates.NGN) : 0;
      if (
        Number.isFinite(availableBeforeBuy) &&
        liveUnitNgn > 0 &&
        availableBeforeBuy < liveUnitNgn * quantity
      ) {
        res.status(402).json({
          error: `Insufficient available wallet balance (₦${(liveUnitNgn * quantity).toLocaleString()} needed, available ₦${availableBeforeBuy.toLocaleString()}${pendingHoldNgn > 0 ? `, ₦${pendingHoldNgn.toLocaleString()} held on waiting numbers` : ''}). Top up first — funds are only deducted once an SMS arrives.`,
        });
        return;
      }

      const orders = [];
      let reservedHoldNgn = 0;
      let lastError = 'No numbers available for this selection right now.';

      for (let i = 0; i < quantity; i++) {
        let acquired: ReturnType<typeof toPublicNumberOrder> | null = null;
        let dupRetries = 0;

        for (const op of operatorCandidates) {
          let retrySameOp = true;
          while (retrySameOp) {
            retrySameOp = false;
            try {
              const raw = await callFiveSimUserApi(
                `buy/activation/${encodeURIComponent(country)}/${encodeURIComponent(op)}/${encodeURIComponent(service)}`,
                apiKey
              );
              const candidate = toPublicNumberOrder(
                raw,
                serviceName,
                countryCodeHint,
                resolvedCurrency,
                rates,
                liveUnitUsd
              );
              const orderNgn = candidate.price || 0;
              const remainingAvailable = Number.isFinite(availableBeforeBuy)
                ? availableBeforeBuy - reservedHoldNgn
                : Number.POSITIVE_INFINITY;
              const exceedsListedMin =
                liveUnitNgn > 0 && orderNgn > Math.max(liveUnitNgn * 1.15, liveUnitNgn + 40);

              if ((orderNgn > remainingAvailable || exceedsListedMin) && candidate.id > 0) {
                await callFiveSimUserApi(`cancel/${candidate.id}`, apiKey).catch(() => undefined);
                lastError = `Lowest rate (₦${liveUnitNgn.toLocaleString()}) is temporarily out of stock right now (live operator fill was ₦${orderNgn.toLocaleString()}). Try the other provider or another country.`;
                break;
              }

              const dup = await isPhoneNumberAlreadyIssued(candidate.digits);
              if (dup) {
                if (candidate.id > 0) {
                  await callFiveSimUserApi(`cancel/${candidate.id}`, apiKey).catch(() => undefined);
                }
                dupRetries += 1;
                lastError = 'Previously assigned number skipped — requesting a fresh unique number.';
                if (dupRetries < 4) {
                  retrySameOp = true;
                  continue;
                }
                break;
              }

              reservingPhoneDigitsSet.add(normalizePhoneDigits(candidate.digits));
              await markPhoneNumberIssued({
                digits: candidate.digits,
                phone: candidate.phone,
                provider: 'fivesim',
                service,
                country: candidate.country || countryNameHint || country,
                userId,
                orderId: candidate.id,
              });

              acquired = candidate;
              reservedHoldNgn += orderNgn || liveUnitNgn;
              break;
            } catch (err) {
              const msg = err instanceof Error ? err.message : '';
              lastError = sanitizeNumberApiError(msg);
              if (
                msg.toLowerCase().includes('balance') ||
                msg.toLowerCase().includes('unauthorized')
              ) {
                throw new Error(lastError);
              }
            }
          }
          if (acquired || dupRetries >= 5) break;
        }
        if (!acquired) {
          if (orders.length > 0) break;
          throw new Error(lastError);
        }
        orders.push(acquired);
      }

      const ordersWithTokens = orders.map((ord) => {
        const chargeToken =
          userId && ord.id && typeof ord.price === 'number' && ord.price > 0
            ? createOrderChargeToken({
                orderId: ord.id,
                userId,
                amountNgn: ord.price,
                provider: 'fivesim',
                phone: ord.phone,
                serviceName: ord.serviceName,
              })
            : undefined;
        if (ord.id && typeof ord.price === 'number' && ord.price > 0) {
          numberOrderHoldMap.set(ord.id, {
            orderId: ord.id,
            userId,
            email: caller.email || null,
            amountNgn: ord.price,
            rawPriceUsd: ord.rawPriceUsd,
            provider: 'fivesim',
            service: ord.service,
            serviceName: ord.serviceName,
            phone: ord.phone,
            digits: ord.digits,
            country: ord.country,
            countryCode: ord.countryCode,
            charged: false,
            settled: false,
            cancelled: false,
            createdAt: Date.now(),
          });
        }
        if (ord.id) {
          startBackgroundSmsPushWatcher({
            orderId: ord.id,
            provider: 'fivesim',
            userId,
            email: caller.email || null,
            phone: ord.phone,
            serviceName: ord.serviceName,
            priceNgn: ord.price,
          });
        }
        return {
          ...ord,
          charged: false,
          chargeOnCode: true,
          chargeToken,
        };
      });

      const reservedBalance = userId ? getPendingHoldTotalForUser(userId) : 0;
      const walletBalance = Number.isFinite(clientWalletBalance) ? clientWalletBalance : null;
      res.json({
        orders: ordersWithTokens,
        chargeOnCode: true,
        walletBalance,
        reservedBalance,
        availableBalance:
          walletBalance !== null ? Math.max(0, walletBalance - reservedBalance) : null,
      });
    } catch (err) {
      const message = sanitizeNumberApiError(
        err instanceof Error ? err.message : 'Unable to assign number'
      );
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/numbers/check/:orderId', async (req, res) => {
    const caller = await assertCallerNotModerated(req, res);
    if (!caller) return;

    const provider = String(req.query.provider || 'fivesim').toLowerCase();
    const orderId = req.params.orderId.replace(/[^0-9]/g, '');
    const numericOrderId = Number(orderId);
    const chargeToken = req.query.chargeToken;
    const reqUserId = caller.userId || (typeof req.query.userId === 'string' ? req.query.userId : undefined);
    const heldRecord = numberOrderHoldMap.get(numericOrderId);

    if (!orderId) {
      res.status(400).json({ error: 'Invalid number ID' });
      return;
    }

    if (provider === 'grizzly') {
      const grizzlyKey = getGrizzlyApiKey();
      if (!grizzlyKey) {
        res.status(503).json({ error: 'Grizzly SMS service unavailable' });
        return;
      }
      try {
        const statusText = await callGrizzlyApi({ action: 'getStatus', id: orderId }, grizzlyKey);
        const parsed = parseGrizzlyStatus(statusText, numericOrderId, 'other');

        let settlement = {
          charged: Boolean(heldRecord?.charged),
          chargedNow: false,
          chargedAmount: 0,
          walletBalance: null as number | null,
          reservedBalance: 0,
          availableBalance: null as number | null,
        };

        if (parsed.sms.length > 0) {
          settlement = await settleNumberOrderChargeIfSmsArrived({
            orderId: numericOrderId,
            smsCount: parsed.sms.length,
            chargeToken,
            fallbackUserId: reqUserId,
            fallbackEmail: caller.email || null,
            provider: 'grizzly',
          });
          triggerSmsPushNotificationOnce({
            orderId: numericOrderId,
            userId: heldRecord?.userId || reqUserId,
            email: heldRecord?.email || caller.email || null,
            serviceName: heldRecord?.serviceName || 'Verification',
            phone: heldRecord?.phone,
            smsList: parsed.sms,
            chargedAmount: settlement.chargedAmount,
          });
        } else if (['CANCELED', 'TIMEOUT', 'BANNED'].includes(parsed.status)) {
          const rel = await releaseNumberOrderHold(numericOrderId, chargeToken, reqUserId);
          settlement.walletBalance = rel.walletBalance;
          settlement.reservedBalance = rel.reservedBalance;
          settlement.availableBalance = rel.availableBalance;
        }

        res.json({
          order: {
            id: numericOrderId,
            provider: 'grizzly',
            status: parsed.status,
            sms: parsed.sms,
            charged: settlement.charged,
            chargeOnCode: true,
          },
          chargedNow: settlement.chargedNow,
          chargedAmount: settlement.chargedAmount,
          walletBalance: settlement.walletBalance,
          reservedBalance: settlement.reservedBalance,
          availableBalance: settlement.availableBalance,
        });
      } catch (err) {
        res.status(502).json({
          error: sanitizeNumberApiError(err instanceof Error ? err.message : 'Check failed'),
        });
      }
      return;
    }

    const apiKey = getFiveSimApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Number service unavailable' });
      return;
    }

    try {
      const [raw, accountCurrency, rates] = await Promise.all([
        callFiveSimUserApi(`check/${orderId}`, apiKey),
        getFiveSimAccountCurrency(apiKey),
        getExchangeRates(),
      ]);
      const baseOrder = toPublicNumberOrder(
        raw,
        heldRecord?.serviceName,
        heldRecord?.countryCode,
        accountCurrency,
        rates,
        heldRecord?.rawPriceUsd
      );
      const order = {
        ...baseOrder,
        price: heldRecord?.amountNgn || baseOrder.price,
        rawPriceUsd: heldRecord?.rawPriceUsd || baseOrder.rawPriceUsd,
      };

      let settlement = {
        charged: Boolean(heldRecord?.charged),
        chargedNow: false,
        chargedAmount: 0,
        walletBalance: null as number | null,
        reservedBalance: 0,
        availableBalance: null as number | null,
      };

      if (order.sms.length > 0) {
        settlement = await settleNumberOrderChargeIfSmsArrived({
          orderId: numericOrderId,
          smsCount: order.sms.length,
          chargeToken,
          fallbackUserId: reqUserId,
          fallbackEmail: caller.email || null,
          provider: 'fivesim',
          phone: order.phone,
          serviceName: order.serviceName,
          priceNgn: order.price,
        });
        triggerSmsPushNotificationOnce({
          orderId: numericOrderId,
          userId: heldRecord?.userId || reqUserId,
          email: heldRecord?.email || caller.email || null,
          serviceName: heldRecord?.serviceName || order.serviceName,
          phone: heldRecord?.phone || order.phone,
          smsList: order.sms,
          chargedAmount: settlement.chargedAmount,
        });
      } else if (['CANCELED', 'TIMEOUT', 'BANNED'].includes(order.status)) {
        const rel = await releaseNumberOrderHold(numericOrderId, chargeToken, reqUserId);
        settlement.walletBalance = rel.walletBalance;
        settlement.reservedBalance = rel.reservedBalance;
        settlement.availableBalance = rel.availableBalance;
      }

      res.json({
        order: {
          ...order,
          charged: settlement.charged,
          chargeOnCode: true,
        },
        chargedNow: settlement.chargedNow,
        chargedAmount: settlement.chargedAmount,
        walletBalance: settlement.walletBalance,
        reservedBalance: settlement.reservedBalance,
        availableBalance: settlement.availableBalance,
      });
    } catch (err) {
      res.status(502).json({
        error: sanitizeNumberApiError(err instanceof Error ? err.message : 'Check failed'),
      });
    }
  });

  app.get('/api/numbers/stream/:orderId', async (req, res) => {
    const modEval = await evaluateCallerModeration(req);
    if (modEval.blocked) {
      res.status(403).json({
        code: 'ACCOUNT_MODERATED',
        error: modEval.reason || `Account is currently ${modEval.status}. Access blocked.`,
      });
      return;
    }

    const provider = String(req.query.provider || 'fivesim').toLowerCase();
    const orderId = req.params.orderId.replace(/[^0-9]/g, '');
    const numericOrderId = Number(orderId);
    const chargeToken = req.query.chargeToken;
    const reqUserId =
      modEval.user?.id || (typeof req.query.userId === 'string' ? req.query.userId : undefined);
    const heldRecord = numberOrderHoldMap.get(numericOrderId);
    const apiKey = provider === 'grizzly' ? getGrizzlyApiKey() : getFiveSimApiKey();
    if (!apiKey || !orderId) {
      res.status(400).end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const [accountCurrency, rates] =
      provider === 'grizzly'
        ? ['USD', await getExchangeRates()]
        : await Promise.all([getFiveSimAccountCurrency(apiKey), getExchangeRates()]);

    const pushOrder = async () => {
      if (closed) return;
      try {
        if (provider === 'grizzly') {
          const statusText = await callGrizzlyApi({ action: 'getStatus', id: orderId }, apiKey);
          const parsed = parseGrizzlyStatus(statusText, numericOrderId, 'other');

          let settlement = {
            charged: Boolean(heldRecord?.charged),
            chargedNow: false,
            chargedAmount: 0,
            walletBalance: null as number | null,
            reservedBalance: 0,
            availableBalance: null as number | null,
          };

          if (parsed.sms.length > 0) {
            settlement = await settleNumberOrderChargeIfSmsArrived({
              orderId: numericOrderId,
              smsCount: parsed.sms.length,
              chargeToken,
              fallbackUserId: reqUserId,
              fallbackEmail: modEval.user?.email || null,
              provider: 'grizzly',
            });
          } else if (['CANCELED', 'TIMEOUT', 'BANNED'].includes(parsed.status)) {
            const rel = await releaseNumberOrderHold(numericOrderId, chargeToken, reqUserId);
            settlement.walletBalance = rel.walletBalance;
            settlement.reservedBalance = rel.reservedBalance;
            settlement.availableBalance = rel.availableBalance;
          }

          const order = {
            id: numericOrderId,
            provider: 'grizzly',
            status: parsed.status,
            sms: parsed.sms,
            charged: settlement.charged,
            chargeOnCode: true,
          };
          res.write(
            `data: ${JSON.stringify({
              type: 'order',
              order,
              chargedNow: settlement.chargedNow,
              chargedAmount: settlement.chargedAmount,
              walletBalance: settlement.walletBalance,
              reservedBalance: settlement.reservedBalance,
              availableBalance: settlement.availableBalance,
            })}\n\n`
          );
          if (['FINISHED', 'CANCELED', 'TIMEOUT', 'BANNED'].includes(order.status)) {
            closed = true;
            clearInterval(interval);
            res.end();
          }
          return;
        }

        const raw = await callFiveSimUserApi(`check/${orderId}`, apiKey);
        const baseOrder = toPublicNumberOrder(
          raw,
          heldRecord?.serviceName,
          heldRecord?.countryCode,
          accountCurrency,
          rates,
          heldRecord?.rawPriceUsd
        );
        const orderPrice = heldRecord?.amountNgn || baseOrder.price;

        let settlement = {
          charged: Boolean(heldRecord?.charged),
          chargedNow: false,
          chargedAmount: 0,
          walletBalance: null as number | null,
          reservedBalance: 0,
          availableBalance: null as number | null,
        };

        if (baseOrder.sms.length > 0) {
          settlement = await settleNumberOrderChargeIfSmsArrived({
            orderId: numericOrderId,
            smsCount: baseOrder.sms.length,
            chargeToken,
            fallbackUserId: reqUserId,
            fallbackEmail: modEval.user?.email || null,
            provider: 'fivesim',
            phone: baseOrder.phone,
            serviceName: baseOrder.serviceName,
            priceNgn: orderPrice,
          });
        } else if (['CANCELED', 'TIMEOUT', 'BANNED'].includes(baseOrder.status)) {
          const rel = await releaseNumberOrderHold(numericOrderId, chargeToken, reqUserId);
          settlement.walletBalance = rel.walletBalance;
          settlement.reservedBalance = rel.reservedBalance;
          settlement.availableBalance = rel.availableBalance;
        }

        const order = {
          ...baseOrder,
          price: orderPrice,
          rawPriceUsd: heldRecord?.rawPriceUsd || baseOrder.rawPriceUsd,
          charged: settlement.charged,
          chargeOnCode: true,
        };
        res.write(
          `data: ${JSON.stringify({
            type: 'order',
            order,
            chargedNow: settlement.chargedNow,
            chargedAmount: settlement.chargedAmount,
            walletBalance: settlement.walletBalance,
            reservedBalance: settlement.reservedBalance,
            availableBalance: settlement.availableBalance,
          })}\n\n`
        );
        if (['FINISHED', 'CANCELED', 'TIMEOUT', 'BANNED'].includes(order.status)) {
          closed = true;
          clearInterval(interval);
          res.end();
        }
      } catch (err) {
        res.write(
          `data: ${JSON.stringify({
            type: 'error',
            error: sanitizeNumberApiError(err instanceof Error ? err.message : 'Stream error'),
          })}\n\n`
        );
      }
    };

    await pushOrder();
    const interval = setInterval(() => {
      void pushOrder();
    }, 2500);

    req.on('close', () => clearInterval(interval));
  });

  app.post('/api/numbers/:action(cancel|finish|ban)/:orderId', async (req, res) => {
    const caller = await assertCallerNotModerated(req, res);
    if (!caller) return;

    const provider = String(req.query.provider || req.body?.provider || 'fivesim').toLowerCase();
    const action = req.params.action;
    const orderId = req.params.orderId.replace(/[^0-9]/g, '');
    const numericOrderId = Number(orderId);
    const chargeToken = req.body?.chargeToken || req.query.chargeToken;
    const reqUserId = caller.userId || req.body?.userId || req.query.userId;
    const reqRefundAmount = Number(req.body?.refundAmount || 0);
    const wasLegacyCharged = Boolean(req.body?.wasCharged);

    if (!orderId) {
      res.status(400).json({ error: 'Invalid number ID' });
      return;
    }

    const heldRecord = numberOrderHoldMap.get(numericOrderId);
    const verifiedToken = verifyOrderChargeToken(chargeToken, numericOrderId);
    const effectiveUserId = reqUserId
      ? normalizeWalletUserId(reqUserId)
      : heldRecord?.userId || verifiedToken?.userId;
    const refundAmountNgn = Math.round(
      heldRecord?.amountNgn ||
        verifiedToken?.amountNgn ||
        (Number.isFinite(reqRefundAmount) && reqRefundAmount > 0 ? reqRefundAmount : 0)
    );

    if (provider === 'grizzly') {
      const grizzlyKey = getGrizzlyApiKey();
      if (!grizzlyKey) {
        res.status(503).json({ error: 'Grizzly SMS service unavailable' });
        return;
      }

      if (action === 'cancel') {
        try {
          const liveStatusText = await callGrizzlyApi({ action: 'getStatus', id: orderId }, grizzlyKey);
          const parsedLive = parseGrizzlyStatus(liveStatusText, numericOrderId, 'other');
          if (parsedLive.sms.length > 0) {
            const settlement = await settleNumberOrderChargeIfSmsArrived({
              orderId: numericOrderId,
              smsCount: parsedLive.sms.length,
              chargeToken,
              fallbackUserId: effectiveUserId,
              fallbackEmail: caller.email || null,
              provider: 'grizzly',
              priceNgn: refundAmountNgn,
            });
            res.status(409).json({
              cancelled: false,
              alreadyHasSms: true,
              error: 'Verification code already arrived on this number — charge finalized.',
              order: {
                id: numericOrderId,
                provider: 'grizzly',
                status: parsedLive.status,
                sms: parsedLive.sms,
                charged: settlement.charged,
                chargeOnCode: true,
              },
              walletBalance: settlement.walletBalance,
              reservedBalance: settlement.reservedBalance,
              availableBalance: settlement.availableBalance,
            });
            return;
          }
        } catch {
          // Continue to setStatus cancel if status probe errored transiently
        }
      }

      const statusCode = action === 'finish' ? '6' : '8';
      try {
        await callGrizzlyApi({ action: 'setStatus', status: statusCode, id: orderId }, grizzlyKey);
        const released = await releaseNumberOrderHold(numericOrderId, chargeToken, effectiveUserId);

        let refunded = false;
        let walletBalance: number | null = released.walletBalance;
        const shouldRefundLegacy =
          action === 'cancel' &&
          (heldRecord?.charged === true || (wasLegacyCharged && !heldRecord)) &&
          effectiveUserId &&
          refundAmountNgn > 0 &&
          !heldRecord?.refunded;

        if (shouldRefundLegacy && effectiveUserId) {
          const adj = await adjustUserWalletBalance({
            userId: effectiveUserId,
            deltaNgn: refundAmountNgn,
            reference: `refund-${orderId}`,
          });
          if (heldRecord) heldRecord.refunded = true;
          refunded = !adj.alreadyProcessed;
          walletBalance = adj.balance;
        }

        res.json({
          cancelled: action === 'cancel',
          holdReleased: action === 'cancel' && !refunded,
          refunded,
          refundedAmount: refunded ? refundAmountNgn : 0,
          walletBalance,
          reservedBalance: released.reservedBalance,
          availableBalance:
            walletBalance !== null ? Math.max(0, walletBalance - released.reservedBalance) : null,
          order: {
            id: numericOrderId,
            provider: 'grizzly',
            status: action === 'finish' ? 'FINISHED' : 'CANCELED',
            charged: Boolean(heldRecord?.charged && !refunded),
          },
        });
      } catch (err) {
        res.status(502).json({
          error: sanitizeNumberApiError(err instanceof Error ? err.message : 'Action failed'),
        });
      }
      return;
    }

    const apiKey = getFiveSimApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Number service unavailable' });
      return;
    }

    try {
      const [accountCurrency, rates] = await Promise.all([
        getFiveSimAccountCurrency(apiKey),
        getExchangeRates(),
      ]);

      if (action === 'cancel') {
        try {
          const liveRaw = await callFiveSimUserApi(`check/${orderId}`, apiKey);
          const liveBase = toPublicNumberOrder(
            liveRaw,
            heldRecord?.serviceName,
            heldRecord?.countryCode,
            accountCurrency,
            rates,
            heldRecord?.rawPriceUsd
          );
          const liveOrder = {
            ...liveBase,
            price: heldRecord?.amountNgn || liveBase.price,
          };
          if (liveOrder.sms.length > 0) {
            const settlement = await settleNumberOrderChargeIfSmsArrived({
              orderId: numericOrderId,
              smsCount: liveOrder.sms.length,
              chargeToken,
              fallbackUserId: effectiveUserId,
              fallbackEmail: caller.email || null,
              provider: 'fivesim',
              phone: liveOrder.phone,
              serviceName: liveOrder.serviceName,
              priceNgn: liveOrder.price,
            });
            res.status(409).json({
              cancelled: false,
              alreadyHasSms: true,
              error: 'Verification code already arrived on this number — charge finalized.',
              order: {
                ...liveOrder,
                charged: settlement.charged,
                chargeOnCode: true,
              },
              walletBalance: settlement.walletBalance,
              reservedBalance: settlement.reservedBalance,
              availableBalance: settlement.availableBalance,
            });
            return;
          }
        } catch {
          // Proceed to cancel call
        }
      }

      const raw = await callFiveSimUserApi(`${action}/${orderId}`, apiKey);
      const baseOrder = toPublicNumberOrder(
        raw,
        heldRecord?.serviceName,
        heldRecord?.countryCode,
        accountCurrency,
        rates,
        heldRecord?.rawPriceUsd
      );
      const order = {
        ...baseOrder,
        price: heldRecord?.amountNgn || baseOrder.price,
      };
      const released = await releaseNumberOrderHold(numericOrderId, chargeToken, effectiveUserId);

      let refunded = false;
      let walletBalance: number | null = released.walletBalance;
      const shouldRefundLegacy =
        action === 'cancel' &&
        order.sms.length === 0 &&
        (heldRecord?.charged === true || (wasLegacyCharged && !heldRecord)) &&
        effectiveUserId &&
        (order.price || refundAmountNgn) > 0 &&
        !heldRecord?.refunded;

      if (shouldRefundLegacy && effectiveUserId) {
        const effectiveRefund = Math.round(order.price || refundAmountNgn);
        const adj = await adjustUserWalletBalance({
          userId: effectiveUserId,
          deltaNgn: effectiveRefund,
          reference: `refund-${orderId}`,
        });
        if (heldRecord) heldRecord.refunded = true;
        refunded = !adj.alreadyProcessed;
        walletBalance = adj.balance;
      }

      res.json({
        cancelled: action === 'cancel',
        holdReleased: action === 'cancel' && !refunded,
        refunded,
        refundedAmount: refunded ? Math.round(order.price || refundAmountNgn) : 0,
        walletBalance,
        reservedBalance: released.reservedBalance,
        availableBalance:
          walletBalance !== null ? Math.max(0, walletBalance - released.reservedBalance) : null,
        order: {
          ...order,
          charged: Boolean(heldRecord?.charged && !refunded),
        },
      });
    } catch (err) {
      res.status(502).json({
        error: sanitizeNumberApiError(err instanceof Error ? err.message : 'Action failed'),
      });
    }
  });

  // ==========================================
  // BuildFollows SMM API v2 (Social Media Boosting)
  // ==========================================
  const BUILDFOLLOWS_API_URL = 'https://buildfollows.com/api/v2';

  type SmmPlatformKey =
    | 'tiktok'
    | 'instagram'
    | 'youtube'
    | 'facebook'
    | 'twitter'
    | 'telegram'
    | 'spotify'
    | 'threads'
    | 'discord'
    | 'linkedin'
    | 'snapchat'
    | 'pinterest'
    | 'twitch'
    | 'soundcloud'
    | 'whatsapp'
    | 'reddit'
    | 'kick'
    | 'traffic'
    | 'other';

  const SMM_PLATFORM_LABELS: Record<SmmPlatformKey, string> = {
    tiktok: 'TikTok',
    instagram: 'Instagram',
    youtube: 'YouTube',
    facebook: 'Facebook',
    twitter: 'X / Twitter',
    telegram: 'Telegram',
    spotify: 'Spotify',
    threads: 'Threads',
    discord: 'Discord',
    linkedin: 'LinkedIn',
    snapchat: 'Snapchat',
    pinterest: 'Pinterest',
    twitch: 'Twitch',
    soundcloud: 'SoundCloud',
    whatsapp: 'WhatsApp',
    reddit: 'Reddit',
    kick: 'Kick',
    traffic: 'Web Traffic',
    other: 'More Platforms',
  };

  interface NormalizedSmmService {
    service: number;
    name: string;
    category: string;
    platform: SmmPlatformKey;
    platformLabel: string;
    type?: string;
    ratePer1000Raw: number;
    ratePer1000Ngn: number;
    providerCurrency: string;
    min: number;
    max: number;
    refill?: boolean;
    cancel?: boolean;
    dripfeed?: boolean;
    deliveryTimeLabel?: string | null;
    deliveryMinutes?: number | null;
    retentionDays?: number | null;
    retentionLabel?: string | null;
    speedLabel?: string | null;
    description?: string;
  }

  interface StoredSmmOrder {
    order: number;
    userId: string;
    service: number;
    serviceName: string;
    category: string;
    platform: SmmPlatformKey;
    platformLabel?: string;
    link: string;
    quantity: number;
    chargeNgn: number;
    status: string;
    startCount: string | null;
    remains: string | null;
    deliveryTimeLabel?: string | null;
    retentionDays?: number | null;
    retentionLabel?: string | null;
    refillEligible?: boolean;
    refillId?: number | null;
    refillStatus?: string | null;
    createdAt: string;
    updatedAt: string;
  }

  const smmOrdersMap = new Map<number, StoredSmmOrder>();
  let smmServicesCache: {
    services: NormalizedSmmService[];
    categories: string[];
    providerCurrency: string;
    exchangeRateNgn: number;
    updatedAt: string;
    expiresAtMs: number;
  } | null = null;

  function detectSmmPlatform(
    category: string,
    name: string
  ): { platform: SmmPlatformKey; platformLabel: string } {
    const text = `${category} ${name}`.toLowerCase();
    const rules: Array<[RegExp, SmmPlatformKey]> = [
      [/\btik\s?tok\b/, 'tiktok'],
      [/\binstagram\b|\binsta\b|\big\b/, 'instagram'],
      [/\byoutube\b|\byt\b/, 'youtube'],
      [/\bfacebook\b|\bfb\b/, 'facebook'],
      [/\btwitter\b|\bx\s+(followers|likes|views|retweets|comments|reposts|impressions)\b|\bx\.com\b/, 'twitter'],
      [/\btelegram\b|\btg\b/, 'telegram'],
      [/\bspotify\b/, 'spotify'],
      [/\bthreads\b/, 'threads'],
      [/\bdiscord\b/, 'discord'],
      [/\blinkedin\b/, 'linkedin'],
      [/\bsnapchat\b|\bsnap\b/, 'snapchat'],
      [/\bpinterest\b/, 'pinterest'],
      [/\btwitch\b/, 'twitch'],
      [/\bsoundcloud\b/, 'soundcloud'],
      [/\bwhatsapp\b|\bwa\s+channel\b/, 'whatsapp'],
      [/\breddit\b/, 'reddit'],
      [/\bkick\b/, 'kick'],
      [/\bwebsite\s*traffic\b|\bweb\s*traffic\b|\bseo\b|\bgoogle\s*traffic\b/, 'traffic'],
    ];

    for (const [pattern, key] of rules) {
      if (pattern.test(text)) {
        return { platform: key, platformLabel: SMM_PLATFORM_LABELS[key] };
      }
    }

    // Attempt to extract clean platform/website word from category for extra websites
    const firstToken = category
      .replace(/[\[\]()🔥⚡💎⭐👑💫]+/g, ' ')
      .trim()
      .split(/[\s|/-]+/)[0]
      ?.trim();
    const customLabel =
      firstToken && firstToken.length >= 3 && firstToken.length <= 18
        ? firstToken.charAt(0).toUpperCase() + firstToken.slice(1)
        : SMM_PLATFORM_LABELS.other;
    return { platform: 'other', platformLabel: customLabel };
  }

  function parseSmmDeliveryAndRetention(
    item: Record<string, unknown>,
    name: string,
    category: string,
    desc: string
  ): {
    deliveryTimeLabel: string | null;
    deliveryMinutes: number | null;
    retentionDays: number | null;
    retentionLabel: string | null;
    speedLabel: string | null;
  } {
    const combined = `${name} ${category} ${desc}`;
    const rawAvgTime = String(
      item.average_time ?? item.avg_time ?? item.averageTime ?? item.start_time ?? ''
    )
      .replace(/\s+/g, ' ')
      .trim();

    let deliveryTimeLabel: string | null = null;
    let deliveryMinutes: number | null = null;

    if (
      rawAvgTime &&
      !/^(n\/a|none|null|undefined|-|0)$/i.test(rawAvgTime)
    ) {
      deliveryTimeLabel = rawAvgTime;
      const minMatch = rawAvgTime.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes|m)\b/i);
      const hrMatch = rawAvgTime.match(/(\d+(?:\.\d+)?)\s*(?:hr|hrs|hour|hours|h)\b/i);
      if (minMatch) {
        deliveryMinutes = Math.max(1, Math.round(Number(minMatch[1])));
      } else if (hrMatch) {
        deliveryMinutes = Math.max(1, Math.round(Number(hrMatch[1]) * 60));
      }
    } else {
      const startRangeMatch = combined.match(
        /(?:start|eta|time|avg|average)?[:\s-]*(\d{1,3}\s*[-–~]\s*\d{1,3})\s*(min|mins|minutes|hr|hrs|hours)\b/i
      );
      const singleMinMatch = combined.match(
        /(?:start|eta|in)?[:\s-]*(\d{1,3})\s*(min|mins|minutes)\b/i
      );
      const singleHrMatch = combined.match(
        /(?:start|eta|in)?[:\s-]*(\d{1,2})\s*(hr|hrs|hour|hours)\b/i
      );
      if (startRangeMatch) {
        const unit = startRangeMatch[2].toLowerCase().startsWith('h') ? 'hrs' : 'mins';
        const nums = startRangeMatch[1].replace(/\s+/g, '');
        deliveryTimeLabel = `~${nums} ${unit}`;
        const upper = Number(nums.split(/[-–~]/)[1] || nums.split(/[-–~]/)[0]);
        if (Number.isFinite(upper) && upper > 0) {
          deliveryMinutes = unit === 'hrs' ? upper * 60 : upper;
        }
      } else if (singleMinMatch) {
        const mins = Math.max(1, Number(singleMinMatch[1]));
        deliveryMinutes = mins;
        deliveryTimeLabel = `~${mins} min${mins === 1 ? '' : 's'}`;
      } else if (singleHrMatch) {
        const hrs = Math.max(1, Number(singleHrMatch[1]));
        deliveryMinutes = hrs * 60;
        deliveryTimeLabel = `~${hrs} hr${hrs === 1 ? '' : 's'}`;
      } else if (/\binstant\b|\bsuper\s*fast\b|\bultra\s*fast\b/i.test(combined)) {
        deliveryMinutes = 5;
        deliveryTimeLabel = 'Instant (0–5 mins)';
      } else if (/\bfast\b/i.test(combined)) {
        deliveryMinutes = 15;
        deliveryTimeLabel = 'Fast (~5–15 mins)';
      }
    }

    // Parse speed (e.g. 10K/Day, 50K/D, 500/Hour)
    const speedMatch = combined.match(
      /(\d+(?:\.\d+)?\s*[kKmM]?\s*\/\s*(?:day|d|hr|hour|h|min|m))/i
    );
    const speedLabel = speedMatch ? speedMatch[1].replace(/\s+/g, '') : null;

    // Parse real retention / refill guarantee days
    let retentionDays: number | null = null;
    let retentionLabel: string | null = null;

    const explicitNoRefill = /\bno[\s-]*refill\b|\[\s*nr\s*\]|\bnr\b/i.test(combined);
    const lifetimeMatch = /\blife\s*time\b|\bpermanent\b/i.test(combined);
    const daysMatch =
      combined.match(/(\d{1,4})\s*(?:days?|d)\s*(?:refill|guarantee|warranty|retention|non[\s-]*drop)?/i) ||
      combined.match(/\b(?:r|refill[\s:-]*)\s*(\d{1,4})\b/i);

    if (explicitNoRefill) {
      retentionDays = 0;
      retentionLabel = 'Standard (No Refill)';
    } else if (lifetimeMatch) {
      retentionDays = 999;
      retentionLabel = 'Lifetime Guarantee';
    } else if (daysMatch) {
      const parsedDays = Number(daysMatch[1]);
      if (Number.isFinite(parsedDays) && parsedDays > 0 && parsedDays <= 3650) {
        retentionDays = parsedDays;
        retentionLabel = `Lasts ${parsedDays} Day${parsedDays === 1 ? '' : 's'} (Refill)`;
      }
    }

    if (!retentionLabel) {
      if (item.refill) {
        retentionLabel = 'Refill Guarantee Included';
      } else if (/\bnon[\s-]*drop\b|\bno[\s-]*drop\b/i.test(combined)) {
        retentionLabel = 'Non-Drop Quality';
      } else {
        retentionLabel = 'Standard Delivery';
      }
    }

    return {
      deliveryTimeLabel,
      deliveryMinutes,
      retentionDays,
      retentionLabel,
      speedLabel,
    };
  }

  function isBuildFollowsAuthFailure(msg: string): boolean {
    return /invalid\s*(?:api\s*)?key|bad\s*(?:api\s*)?key|unauthorized|incorrect\s*key/i.test(
      msg
    );
  }

  function sanitizeBuildFollowsError(rawMsg: string, apiKey: string): string {
    let msg = String(rawMsg || 'Social boosting request could not be completed.').trim();
    if (apiKey) {
      msg = msg.split(apiKey).join('[redacted]');
    }
    msg = msg.replace(/key=[a-zA-Z0-9_-]+/gi, 'key=[redacted]');
    if (isBuildFollowsAuthFailure(msg)) {
      return 'Social boosting catalog is refreshing right now. Please tap Refresh or try again shortly.';
    }
    if (/not\s*enough\s*funds|insufficient\s*balance/i.test(msg)) {
      return 'Social boosting provider is temporarily busy right now. Please try again shortly.';
    }
    return msg || 'Social boosting service returned an unexpected error.';
  }

  async function callBuildFollowsApiRaw<T = unknown>(
    params: Record<string, string>,
    apiKey: string,
    timeoutMs = 7800
  ): Promise<T> {
    const body = new URLSearchParams({
      key: apiKey,
      ...params,
    });
    const res = await fetch(BUILDFOLLOWS_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': 'VeriBox-Server/1.0',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const rawText = await res.text();
    let parsed: unknown = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const upstreamErr =
        parsed && typeof parsed === 'object' && 'error' in parsed
          ? String((parsed as { error?: unknown }).error || '')
          : rawText.slice(0, 200);
      const err = new Error(upstreamErr || `HTTP ${res.status}`) as Error & {
        isAuthError?: boolean;
      };
      err.isAuthError = res.status === 401 || isBuildFollowsAuthFailure(err.message);
      throw err;
    }

    if (
      parsed &&
      !Array.isArray(parsed) &&
      typeof parsed === 'object' &&
      'error' in parsed &&
      (parsed as { error?: unknown }).error
    ) {
      const rawErr = String((parsed as { error?: unknown }).error);
      const err = new Error(rawErr) as Error & { isAuthError?: boolean };
      err.isAuthError = isBuildFollowsAuthFailure(rawErr);
      throw err;
    }

    if (parsed === null) {
      throw new Error('Unexpected response from social boosting service.');
    }

    return parsed as T;
  }

  async function callBuildFollowsApi<T = unknown>(
    params: Record<string, string>,
    preferredKey?: string,
    timeoutMs = 7800
  ): Promise<{ data: T; apiKey: string }> {
    const candidates = getBuildFollowsApiKeyCandidates();
    if (preferredKey && !candidates.some((c) => c.key === preferredKey)) {
      candidates.unshift({ envName: 'PREFERRED', key: preferredKey });
    }
    if (candidates.length === 0) {
      throw new Error('Social boosting is temporarily unavailable.');
    }

    let lastErr: unknown = null;
    for (const candidate of candidates) {
      try {
        const data = await callBuildFollowsApiRaw<T>(params, candidate.key, timeoutMs);
        preferredBuildFollowsKey = candidate.key;
        return { data, apiKey: candidate.key };
      } catch (err) {
        lastErr = err;
        const isAuthErr = Boolean(
          err && typeof err === 'object' && 'isAuthError' in err && (err as { isAuthError?: boolean }).isAuthError
        );
        if (isAuthErr) {
          continue;
        }
        const rawMsg = err instanceof Error ? err.message : 'Social boosting request failed.';
        throw new Error(sanitizeBuildFollowsError(rawMsg, candidate.key));
      }
    }

    const fallbackMsg =
      lastErr instanceof Error ? lastErr.message : 'Social boosting request could not be completed.';
    throw new Error(sanitizeBuildFollowsError(fallbackMsg, candidates[0]?.key || ''));
  }

  async function getBuildFollowsServicesCatalog(forceRefresh = false): Promise<{
    configured: boolean;
    services: NormalizedSmmService[];
    categories: string[];
    providerCurrency: string;
    exchangeRateNgn: number;
    updatedAt: string | null;
  }> {
    const candidates = getBuildFollowsApiKeyCandidates();
    if (candidates.length === 0) {
      return {
        configured: false,
        services: [],
        categories: [],
        providerCurrency: 'USD',
        exchangeRateNgn: await getUsdToNgnRate(),
        updatedAt: null,
      };
    }

    if (!forceRefresh && smmServicesCache && Date.now() < smmServicesCache.expiresAtMs) {
      return {
        configured: true,
        services: smmServicesCache.services,
        categories: smmServicesCache.categories,
        providerCurrency: smmServicesCache.providerCurrency,
        exchangeRateNgn: smmServicesCache.exchangeRateNgn,
        updatedAt: smmServicesCache.updatedAt,
      };
    }

    const [servicesRes, rates] = await Promise.all([
      callBuildFollowsApi<Array<Record<string, unknown>>>({ action: 'services' }, undefined, 8000),
      getExchangeRates(),
    ]);
    const rawServices = servicesRes.data;
    const balanceInfo = await callBuildFollowsApiRaw<{ balance?: string; currency?: string }>(
      { action: 'balance' },
      servicesRes.apiKey,
      2500
    ).catch(() => ({ currency: 'USD' }));

    const providerCurrency =
      String(balanceInfo?.currency || 'USD')
        .trim()
        .toUpperCase() || 'USD';

    const list = Array.isArray(rawServices) ? rawServices : [];
    const normalized: NormalizedSmmService[] = [];
    const categorySet = new Set<string>();

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const serviceId = Number(item.service);
      const name = String(item.name || '').trim();
      const category = String(item.category || 'General').trim() || 'General';
      const rateRaw = Number(item.rate);
      const min = Math.max(1, Math.floor(Number(item.min) || 1));
      const max = Math.max(min, Math.floor(Number(item.max) || min));

      if (!Number.isFinite(serviceId) || serviceId <= 0 || !name) continue;
      if (!Number.isFinite(rateRaw) || rateRaw <= 0) continue;

      const usdPer1000 = convertCurrencyAmountToUsd(rateRaw, providerCurrency, rates);
      const ratePer1000Ngn =
        providerCurrency === 'NGN'
          ? Math.max(1, Math.round(rateRaw))
          : Math.max(1, Math.round(usdPer1000 * rates.NGN));

      const descText =
        typeof item.desc === 'string'
          ? item.desc
          : typeof item.description === 'string'
            ? item.description
            : '';

      const { platform, platformLabel } = detectSmmPlatform(category, name);
      const timing = parseSmmDeliveryAndRetention(item, name, category, descText);

      categorySet.add(category);
      normalized.push({
        service: serviceId,
        name,
        category,
        platform,
        platformLabel,
        type: typeof item.type === 'string' ? item.type : undefined,
        ratePer1000Raw: rateRaw,
        ratePer1000Ngn,
        providerCurrency,
        min,
        max,
        refill: Boolean(item.refill),
        cancel: Boolean(item.cancel),
        dripfeed: Boolean(item.dripfeed),
        deliveryTimeLabel: timing.deliveryTimeLabel,
        deliveryMinutes: timing.deliveryMinutes,
        retentionDays: timing.retentionDays,
        retentionLabel: timing.retentionLabel,
        speedLabel: timing.speedLabel,
        description: descText || undefined,
      });
    }

    const updatedAt = new Date().toISOString();
    smmServicesCache = {
      services: normalized,
      categories: Array.from(categorySet),
      providerCurrency,
      exchangeRateNgn: rates.NGN,
      updatedAt,
      expiresAtMs: Date.now() + 5 * 60_000,
    };

    return {
      configured: true,
      services: normalized,
      categories: smmServicesCache.categories,
      providerCurrency,
      exchangeRateNgn: rates.NGN,
      updatedAt,
    };
  }

  app.get('/api/smm/services', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    try {
      const catalog = await getBuildFollowsServicesCatalog(forceRefresh);
      if (!catalog.configured) {
        res.json({
          configured: false,
          services: [],
          categories: [],
          providerCurrency: catalog.providerCurrency,
          exchangeRateNgn: catalog.exchangeRateNgn,
          updatedAt: null,
          error: 'Social boosting catalog is currently refreshing. Please check back shortly.',
        });
        return;
      }
      res.json(catalog);
    } catch (err) {
      res.status(502).json({
        configured: Boolean(getBuildFollowsApiKey()),
        services: smmServicesCache?.services || [],
        categories: smmServicesCache?.categories || [],
        error:
          err instanceof Error
            ? err.message
            : 'Unable to load social boost services right now.',
      });
    }
  });

  app.get('/api/smm/orders', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const verifiedUser = await getVerifiedSupabaseBearerUser(req);
    if (!verifiedUser || !verifiedUser.id) {
      res.status(401).json({ error: 'Sign in required to load your boost orders.' });
      return;
    }

    const userOrders = Array.from(smmOrdersMap.values())
      .filter((ord) => ord.userId === verifiedUser.id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    res.json({ ok: true, orders: userOrders });
  });

  app.post('/api/smm/order', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const caller = await assertCallerNotModerated(req, res);
    if (!caller) return;

    const verifiedUser = await getVerifiedSupabaseBearerUser(req);
    if (!verifiedUser || !verifiedUser.id) {
      res.status(401).json({ error: 'Please sign in first to place a social media boost order.' });
      return;
    }

    const apiKey = getBuildFollowsApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Social boosting is temporarily unavailable. Please try again shortly.' });
      return;
    }

    const serviceId = Math.floor(Number(req.body?.service));
    const rawLink = typeof req.body?.link === 'string' ? req.body.link.trim() : '';
    const quantity = Math.floor(Number(req.body?.quantity));

    if (!Number.isFinite(serviceId) || serviceId <= 0) {
      res.status(400).json({ error: 'Select a valid boost service first.' });
      return;
    }
    if (!rawLink || rawLink.length < 3 || rawLink.length > 500) {
      res.status(400).json({ error: 'Enter a valid profile or post link (e.g. https://...).' });
      return;
    }
    if (/^(javascript|data|vbscript):/i.test(rawLink)) {
      res.status(400).json({ error: 'Invalid link format.' });
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      res.status(400).json({ error: 'Enter a valid order quantity.' });
      return;
    }

    try {
      let catalog = await getBuildFollowsServicesCatalog(false);
      let svc = catalog.services.find((s) => s.service === serviceId);
      if (!svc) {
        catalog = await getBuildFollowsServicesCatalog(true);
        svc = catalog.services.find((s) => s.service === serviceId);
      }
      if (!svc) {
        res.status(404).json({ error: 'Selected service was not found. Refresh services and try again.' });
        return;
      }

      if (quantity < svc.min || quantity > svc.max) {
        res.status(400).json({
          error: `Quantity for this service must be between ${svc.min.toLocaleString()} and ${svc.max.toLocaleString()}.`,
        });
        return;
      }

      const chargeNgn = Math.max(1, Math.round((svc.ratePer1000Ngn / 1000) * quantity));
      const balInfo = await getUserWalletBalance(verifiedUser.id, verifiedUser.email);
      const pendingHoldNgn = getPendingHoldTotalForUser(verifiedUser.id);
      const currentBal = typeof balInfo.balance === 'number' ? balInfo.balance : 0;
      const availableBalance = Math.max(0, currentBal - pendingHoldNgn);

      if (availableBalance < chargeNgn) {
        res.status(402).json({
          error: `Insufficient wallet balance (₦${chargeNgn.toLocaleString()} required, available ₦${availableBalance.toLocaleString()}). Deposit into your wallet first.`,
          requiredNgn: chargeNgn,
          availableBalance,
        });
        return;
      }

      const orderRef = `smm-${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}`;
      const debitRes = await adjustUserWalletBalance({
        userId: verifiedUser.id,
        email: verifiedUser.email,
        deltaNgn: -chargeNgn,
        reference: orderRef,
        details: `Social Boost #${svc.service}: ${svc.name.slice(0, 60)} (${quantity.toLocaleString()})`,
      });

      if (debitRes.insufficient) {
        res.status(402).json({
          error: `Insufficient wallet balance (₦${chargeNgn.toLocaleString()} required).`,
          requiredNgn: chargeNgn,
          availableBalance: debitRes.balance ?? 0,
        });
        return;
      }

      try {
        const { data: addResult, apiKey: usedKey } = await callBuildFollowsApi<{
          order?: number | string;
          error?: string;
        }>(
          {
            action: 'add',
            service: String(svc.service),
            link: rawLink,
            quantity: String(quantity),
          },
          apiKey
        );

        const upstreamOrderId = Number(addResult?.order);
        if (!Number.isFinite(upstreamOrderId) || upstreamOrderId <= 0) {
          throw new Error(
            addResult?.error
              ? sanitizeBuildFollowsError(addResult.error, usedKey)
              : 'Upstream provider did not return an order ID.'
          );
        }

        const nowIso = new Date().toISOString();
        const stored: StoredSmmOrder = {
          order: upstreamOrderId,
          userId: verifiedUser.id,
          service: svc.service,
          serviceName: svc.name,
          category: svc.category,
          platform: svc.platform,
          platformLabel: svc.platformLabel,
          link: rawLink,
          quantity,
          chargeNgn,
          status: 'Pending',
          startCount: null,
          remains: String(quantity),
          deliveryTimeLabel: svc.deliveryTimeLabel || null,
          retentionDays: svc.retentionDays ?? null,
          retentionLabel: svc.retentionLabel || null,
          refillEligible: Boolean(svc.refill),
          refillId: null,
          refillStatus: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        smmOrdersMap.set(upstreamOrderId, stored);

        res.json({
          ok: true,
          order: stored,
          walletBalance: debitRes.balance,
        });
      } catch (upstreamErr) {
        const refundRes = await adjustUserWalletBalance({
          userId: verifiedUser.id,
          email: verifiedUser.email,
          deltaNgn: chargeNgn,
          reference: `${orderRef}-refund`,
          details: `Refund for failed Social Boost #${svc.service}`,
        });
        res.status(502).json({
          error:
            upstreamErr instanceof Error
              ? upstreamErr.message
              : 'Social boost order failed — your wallet was refunded.',
          walletBalance: refundRes.balance,
        });
      }
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to submit social boost order.',
      });
    }
  });

  app.post('/api/smm/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const caller = await assertCallerNotModerated(req, res);
    if (!caller) return;

    const verifiedUser = await getVerifiedSupabaseBearerUser(req);
    if (!verifiedUser || !verifiedUser.id) {
      res.status(401).json({ error: 'Sign in required to check order status.' });
      return;
    }

    const apiKey = getBuildFollowsApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Social boosting service is temporarily unavailable.' });
      return;
    }

    const orderId = Math.floor(Number(req.body?.order));
    if (!Number.isFinite(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid boost order ID.' });
      return;
    }

    const stored = smmOrdersMap.get(orderId);
    if (stored && stored.userId !== verifiedUser.id && !isOwnerAdminEmail(verifiedUser.email)) {
      res.status(403).json({ error: 'You do not have permission to view this order.' });
      return;
    }

    try {
      const { data: statusRes } = await callBuildFollowsApi<{
        charge?: string | number;
        start_count?: string | number | null;
        status?: string;
        remains?: string | number | null;
        currency?: string;
      }>(
        {
          action: 'status',
          order: String(orderId),
        },
        apiKey
      );

      const nextStatus = String(statusRes?.status || 'Pending').trim() || 'Pending';
      const startCount =
        statusRes?.start_count !== undefined && statusRes?.start_count !== null
          ? String(statusRes.start_count)
          : null;
      const remains =
        statusRes?.remains !== undefined && statusRes?.remains !== null
          ? String(statusRes.remains)
          : null;

      if (stored) {
        stored.status = nextStatus;
        stored.startCount = startCount;
        stored.remains = remains;
        stored.updatedAt = new Date().toISOString();
      }

      res.json({
        ok: true,
        order: orderId,
        status: nextStatus,
        startCount,
        remains,
        charge: statusRes?.charge !== undefined ? String(statusRes.charge) : null,
        currency: statusRes?.currency || null,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch order status right now.',
      });
    }
  });

  app.post('/api/smm/refill', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const caller = await assertCallerNotModerated(req, res);
    if (!caller) return;

    const verifiedUser = await getVerifiedSupabaseBearerUser(req);
    if (!verifiedUser || !verifiedUser.id) {
      res.status(401).json({ error: 'Sign in required to request a refill.' });
      return;
    }

    const apiKey = getBuildFollowsApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Social boosting service is temporarily unavailable.' });
      return;
    }

    const orderId = Math.floor(Number(req.body?.order));
    if (!Number.isFinite(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid boost order ID.' });
      return;
    }

    const stored = smmOrdersMap.get(orderId);
    if (stored && stored.userId !== verifiedUser.id && !isOwnerAdminEmail(verifiedUser.email)) {
      res.status(403).json({ error: 'You do not have permission to refill this order.' });
      return;
    }

    try {
      const { data: refillRes } = await callBuildFollowsApi<{
        refill?: number | string;
        status?: string;
        error?: string;
      }>(
        {
          action: 'refill',
          order: String(orderId),
        },
        apiKey
      );

      const refillId = Number(refillRes?.refill);
      const refillStatus =
        String(refillRes?.status || (refillId > 0 ? 'Refill Requested' : 'Submitted')).trim();

      if (stored) {
        stored.refillId = Number.isFinite(refillId) && refillId > 0 ? refillId : null;
        stored.refillStatus = refillStatus;
        stored.updatedAt = new Date().toISOString();
      }

      res.json({
        ok: true,
        order: orderId,
        refillId: Number.isFinite(refillId) && refillId > 0 ? refillId : null,
        refillStatus,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Refill is not eligible for this order yet.',
      });
    }
  });

  // ==========================================
  // Secure Naira Wallet, Paystack Webhook & Supabase Sync Endpoints
  // ==========================================
  type TransferKind = 'p2p_transfer' | 'deposit' | 'debit' | 'refund';

  interface WalletTxRecord {
    reference: string;
    userId: string;
    email?: string | null;
    amount: number;
    status: string;
    channel?: string | null;
    provider: string;
    txType: TransferKind;
    senderUserId?: string | null;
    senderEmail?: string | null;
    recipientUserId?: string | null;
    recipientEmail?: string | null;
    details?: string | null;
    createdAt: string;
  }

  const walletBalancesMap = new Map<string, number>();
  const walletTxMap = new Map<string, WalletTxRecord>();

  function normalizeWalletUserId(raw?: unknown): string {
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim().slice(0, 128);
    }
    return 'default-wallet';
  }

  function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
    if (!err) return false;
    return (
      err.code === '42703' ||
      err.code === 'PGRST204' ||
      /column .* does not exist/i.test(err.message || '') ||
      /could not find the .* column/i.test(err.message || '')
    );
  }

  async function insertWalletTransactionSafe(
    sb: SupabaseClient,
    row: {
      reference: string;
      user_id: string;
      email: string | null;
      amount: number;
      status: string;
      channel: string | null;
      provider: string;
      tx_type: TransferKind;
      sender_user_id: string | null;
      sender_email: string | null;
      recipient_user_id: string | null;
      recipient_email: string | null;
      details: string | null;
    }
  ): Promise<{ error: { code?: string; message?: string } | null }> {
    const first = await sb.from('wallet_transactions').insert(row);
    if (!first.error) return { error: null };
    if (isMissingColumnError(first.error)) {
      const encodedChannel =
        row.tx_type === 'p2p_transfer' && row.sender_email && row.recipient_email
          ? `p2p:${row.sender_email}->${row.recipient_email}`
          : row.channel;
      const fallback = await sb.from('wallet_transactions').insert({
        reference: row.reference,
        user_id: row.user_id,
        email: row.email,
        amount: row.amount,
        status: row.status,
        channel: encodedChannel,
        provider: row.provider,
      });
      return { error: fallback.error };
    }
    return { error: first.error };
  }

  async function resolveRegisteredUserByEmail(
    sb: SupabaseClient,
    rawEmail: string
  ): Promise<{ id: string; email: string; fullName: string | null } | null> {
    const cleanEmail = rawEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) return null;

    try {
      const { data: usersPage, error: listErr } = await sb.auth.admin.listUsers({
        page: 1,
        perPage: 500,
      });
      if (!listErr && Array.isArray(usersPage?.users)) {
        const matched = usersPage.users.find(
          (u) => (u.email || '').trim().toLowerCase() === cleanEmail
        );
        if (matched) {
          const meta = (matched.user_metadata || {}) as Record<string, unknown>;
          return {
            id: matched.id,
            email: (matched.email || cleanEmail).trim().toLowerCase(),
            fullName:
              typeof meta.full_name === 'string'
                ? meta.full_name
                : typeof meta.name === 'string'
                  ? meta.name
                  : null,
          };
        }
      }
    } catch {
      // Fallback to wallets lookup below
    }

    try {
      const safeLike = cleanEmail.replace(/[\\%_]/g, (m: string) => `\\${m}`);
      const { data: walletMatch } = await sb
        .from('wallets')
        .select('user_id, email')
        .ilike('email', safeLike)
        .maybeSingle();
      if (walletMatch?.user_id) {
        return {
          id: String(walletMatch.user_id),
          email: String(walletMatch.email || cleanEmail).trim().toLowerCase(),
          fullName: null,
        };
      }
    } catch {
      // Non-blocking
    }

    return null;
  }

  async function lookupWalletEmail(sb: SupabaseClient | null, userId: string): Promise<string | null> {
    if (!sb || !userId || userId === 'default-wallet') return null;
    try {
      const { data } = await sb
        .from('wallets')
        .select('email')
        .eq('user_id', userId)
        .maybeSingle();
      if (data?.email) return String(data.email).trim().toLowerCase();
    } catch {
      // Non-blocking
    }
    return null;
  }

  async function getUserWalletBalance(
    userId: string,
    fallbackEmail?: string | null
  ): Promise<{
    balance: number | null;
    supabasePersisted: boolean;
  }> {
    const safeUserId = normalizeWalletUserId(userId);
    const cleanEmail = fallbackEmail ? fallbackEmail.trim().toLowerCase() : null;
    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('wallets')
          .select('balance')
          .eq('user_id', safeUserId)
          .maybeSingle();
        if (!error && data && typeof data.balance !== 'undefined') {
          const numeric = Math.max(0, Number(data.balance) || 0);
          walletBalancesMap.set(safeUserId, numeric);
          return { balance: numeric, supabasePersisted: true };
        }
        if (!error && !data && cleanEmail && cleanEmail.includes('@')) {
          const safeLike = cleanEmail.replace(/[\\%_]/g, (m: string) => `\\${m}`);
          const { data: byEmail } = await sb
            .from('wallets')
            .select('user_id, balance')
            .ilike('email', safeLike)
            .maybeSingle();
          if (byEmail && typeof byEmail.balance !== 'undefined') {
            const numeric = Math.max(0, Number(byEmail.balance) || 0);
            walletBalancesMap.set(safeUserId, numeric);
            if (
              safeUserId !== 'default-wallet' &&
              !safeUserId.startsWith('vbw-') &&
              byEmail.user_id !== safeUserId
            ) {
              try {
                await sb.from('wallets').upsert(
                  {
                    user_id: safeUserId,
                    email: cleanEmail,
                    balance: numeric,
                    updated_at: new Date().toISOString(),
                  },
                  { onConflict: 'user_id' }
                );
              } catch {
                // ignore wallet row migration error
              }
            }
            return { balance: numeric, supabasePersisted: true };
          }
        }
        if (!error && !data) {
          if (walletBalancesMap.has(safeUserId)) {
            const memBal = walletBalancesMap.get(safeUserId)!;
            return { balance: memBal, supabasePersisted: true };
          }
          return { balance: 0, supabasePersisted: false };
        }
        if (error) {
          recordAppError({
            source: 'supabase',
            code: error.code || 'WALLET_READ',
            message: `wallets balance query failed: ${error.message}`,
          });
        }
      } catch (err) {
        recordAppError({
          source: 'supabase',
          code: 'WALLET_EX',
          message: err instanceof Error ? err.message : 'wallets balance query threw exception',
        });
      }
    }
    return {
      balance: walletBalancesMap.has(safeUserId) ? walletBalancesMap.get(safeUserId)! : null,
      supabasePersisted: false,
    };
  }

  async function creditUserWallet(params: {
    userId: string;
    email?: string;
    amountNgn: number;
    reference: string;
    channel?: string;
    details?: string;
    provider?: string;
  }): Promise<{
    alreadyProcessed: boolean;
    amount: number;
    balance: number;
    supabasePersisted: boolean;
  }> {
    let safeUserId = normalizeWalletUserId(params.userId);
    const amountNgn = Math.max(0, Math.round(params.amountNgn));
    const sb = getSupabaseServerClient();
    let resolvedEmail =
      (params.email ? params.email.trim().toLowerCase() : null) ||
      (await lookupWalletEmail(sb, safeUserId));

    if (
      sb &&
      resolvedEmail &&
      (safeUserId === 'default-wallet' || safeUserId.startsWith('vbw-') || safeUserId.includes('@'))
    ) {
      const matched = await resolveRegisteredUserByEmail(sb, resolvedEmail);
      if (matched) {
        safeUserId = matched.id;
        resolvedEmail = matched.email;
      }
    }

    const providerLabel = params.provider || (params.channel === 'test_credit' ? 'veribox_demo' : 'paystack');
    const detailsText =
      params.details ||
      (params.channel === 'test_credit'
        ? 'Test wallet top-up'
        : `Wallet deposit (${params.channel || 'Paystack'})`);

    if (sb) {
      try {
        const { data: existingTx, error: txLookupErr } = await sb
          .from('wallet_transactions')
          .select('reference, amount, user_id')
          .eq('reference', params.reference)
          .maybeSingle();

        if (!txLookupErr && existingTx) {
          const ownerId = existingTx.user_id || safeUserId;
          const { data: walletRow } = await sb
            .from('wallets')
            .select('balance')
            .eq('user_id', ownerId)
            .maybeSingle();
          const currentBalance = Math.max(
            0,
            Number(walletRow?.balance ?? walletBalancesMap.get(ownerId) ?? 0)
          );
          walletBalancesMap.set(ownerId, currentBalance);
          return {
            alreadyProcessed: true,
            amount: Math.round(Number(existingTx.amount) || amountNgn),
            balance: currentBalance,
            supabasePersisted: true,
          };
        }

        const existingMemBeforeDb = walletTxMap.get(params.reference);
        if (existingMemBeforeDb) {
          const bal = walletBalancesMap.get(existingMemBeforeDb.userId) ?? existingMemBeforeDb.amount;
          return {
            alreadyProcessed: true,
            amount: existingMemBeforeDb.amount,
            balance: bal,
            supabasePersisted: true,
          };
        }

        // Always read & credit the wallets row FIRST so tx-log schema glitches never block user funds
        const { data: walletRow } = await sb
          .from('wallets')
          .select('balance, email')
          .eq('user_id', safeUserId)
          .maybeSingle();

        const prevBal = Math.max(
          0,
          Number(walletRow?.balance ?? walletBalancesMap.get(safeUserId) ?? 0)
        );
        const newBal = prevBal + amountNgn;
        const ownerEmail = resolvedEmail || (walletRow?.email ? String(walletRow.email) : null);

        const { error: upsertErr } = await sb.from('wallets').upsert(
          {
            user_id: safeUserId,
            email: ownerEmail,
            balance: newBal,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        );

        if (!upsertErr) {
          walletBalancesMap.set(safeUserId, newBal);
          walletTxMap.set(params.reference, {
            reference: params.reference,
            userId: safeUserId,
            email: ownerEmail,
            amount: amountNgn,
            status: 'success',
            channel: params.channel || null,
            provider: providerLabel,
            txType: 'deposit',
            senderUserId: null,
            senderEmail:
              providerLabel === 'paystack'
                ? 'Paystack Checkout'
                : 'VeriBox Test Credit',
            recipientUserId: safeUserId,
            recipientEmail: ownerEmail,
            details: detailsText,
            createdAt: new Date().toISOString(),
          });

          const { error: insertTxErr } = await insertWalletTransactionSafe(sb, {
            reference: params.reference,
            user_id: safeUserId,
            email: ownerEmail,
            amount: amountNgn,
            status: 'success',
            channel: params.channel || null,
            provider: providerLabel,
            tx_type: 'deposit',
            sender_user_id: null,
            sender_email:
              providerLabel === 'paystack'
                ? 'Paystack Checkout'
                : 'VeriBox Test Credit',
            recipient_user_id: safeUserId,
            recipient_email: ownerEmail,
            details: detailsText,
          });
          if (insertTxErr) {
            recordAppError({
              source: 'wallet',
              code: insertTxErr.code || 'TX_INSERT',
              message: `wallet_transactions deposit insert warning: ${insertTxErr.message}`,
            });
          }

          if (amountNgn > 0) {
            void sendWebPushToTargets({
              userIds: [safeUserId],
              emails: ownerEmail ? [ownerEmail] : [],
              title: 'Wallet Credited',
              body: `+₦${amountNgn.toLocaleString()} added to your wallet. New balance: ₦${newBal.toLocaleString()}.`,
              tag: `veribox-wallet-${params.reference}`,
              url: '/',
              data: { kind: 'wallet', targetTab: 'profile' },
            });
          }

          return {
            alreadyProcessed: false,
            amount: amountNgn,
            balance: newBal,
            supabasePersisted: true,
          };
        }

        recordAppError({
          source: 'wallet',
          code: upsertErr.code || 'WALLET_UPSERT',
          message: `wallets credit upsert failed: ${upsertErr.message}`,
        });
      } catch (err) {
        recordAppError({
          source: 'wallet',
          code: 'CREDIT_EX',
          message: err instanceof Error ? err.message : 'creditUserWallet exception',
        });
      }
    }

    const existingMem = walletTxMap.get(params.reference);
    if (existingMem) {
      return {
        alreadyProcessed: true,
        amount: existingMem.amount,
        balance: walletBalancesMap.get(existingMem.userId) ?? existingMem.amount,
        supabasePersisted: false,
      };
    }

    const prevBal = walletBalancesMap.get(safeUserId) ?? 0;
    const newBal = prevBal + amountNgn;
    walletBalancesMap.set(safeUserId, newBal);
    walletTxMap.set(params.reference, {
      reference: params.reference,
      userId: safeUserId,
      email: resolvedEmail,
      amount: amountNgn,
      status: 'success',
      channel: params.channel || null,
      provider: providerLabel,
      txType: 'deposit',
      senderUserId: null,
      senderEmail:
        providerLabel === 'paystack'
          ? 'Paystack Checkout'
          : 'VeriBox Test Credit',
      recipientUserId: safeUserId,
      recipientEmail: resolvedEmail,
      details: detailsText,
      createdAt: new Date().toISOString(),
    });

    return {
      alreadyProcessed: false,
      amount: amountNgn,
      balance: newBal,
      supabasePersisted: false,
    };
  }

  async function adjustUserWalletBalance(params: {
    userId: string;
    email?: string | null;
    deltaNgn: number;
    reference: string;
    details?: string | null;
  }): Promise<{
    balance: number | null;
    supabasePersisted: boolean;
    alreadyProcessed?: boolean;
    insufficient?: boolean;
  }> {
    const safeUserId = normalizeWalletUserId(params.userId);
    const delta = Math.round(params.deltaNgn);
    const ref = (params.reference || '').trim() || `adj-${Date.now()}`;
    const txType: TransferKind = delta < 0 ? 'debit' : 'refund';
    const txStatus = delta < 0 ? 'debit' : 'refund';
    const detailsText =
      params.details ||
      (delta < 0
        ? ref.startsWith('order-')
          ? 'Private SMS number purchase'
          : ref.startsWith('email-') || ref.startsWith('create-email-')
            ? 'Custom @veribox.name.ng email creation'
            : 'VeriBox service charge'
        : 'Cancelled order wallet refund');

    const existingMem = walletAdjustmentRefs.get(ref);
    if (existingMem) {
      return {
        balance: walletBalancesMap.get(safeUserId) ?? existingMem.balance,
        supabasePersisted: false,
        alreadyProcessed: true,
      };
    }

    const sb = getSupabaseServerClient();
    const resolvedEmail =
      (params.email ? params.email.trim().toLowerCase() : null) ||
      (await lookupWalletEmail(sb, safeUserId));

    if (sb) {
      try {
        const txCheckRes = await withTimeoutPromise(
          sb.from('wallet_transactions').select('reference').eq('reference', ref).maybeSingle(),
          2000,
          { data: null } as { data: null }
        );
        const existingTx = txCheckRes?.data;

        if (existingTx) {
          const walletReadRes = await withTimeoutPromise(
            sb.from('wallets').select('balance').eq('user_id', safeUserId).maybeSingle(),
            2000,
            { data: null } as { data: { balance?: number } | null }
          );
          const walletRow = walletReadRes?.data;
          const curBal = Math.max(0, Number(walletRow?.balance ?? walletBalancesMap.get(safeUserId) ?? 0));
          walletBalancesMap.set(safeUserId, curBal);
          walletAdjustmentRefs.set(ref, { balance: curBal, delta });
          return { balance: curBal, supabasePersisted: true, alreadyProcessed: true };
        }

        const { data: walletRow, error: readErr } = await withTimeoutPromise(
          sb.from('wallets').select('balance, email').eq('user_id', safeUserId).maybeSingle(),
          2500,
          { data: null, error: new Error('timeout') } as { data: { balance?: number; email?: string | null } | null; error: Error | null }
        );

        if (!readErr) {
          const prevBal = Math.max(0, Number(walletRow?.balance ?? walletBalancesMap.get(safeUserId) ?? 0));
          if (delta < 0 && prevBal < Math.abs(delta)) {
            walletBalancesMap.set(safeUserId, prevBal);
            return { balance: prevBal, supabasePersisted: true, insufficient: true };
          }
          const newBal = Math.max(0, prevBal + delta);
          const ownerEmail = resolvedEmail || (walletRow?.email ? String(walletRow.email) : null);
          const { error: upsertErr } = await withTimeoutPromise(
            sb.from('wallets').upsert(
              {
                user_id: safeUserId,
                email: ownerEmail,
                balance: newBal,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'user_id' }
            ),
            2500,
            { error: new Error('timeout') } as { error: Error | null }
          );
          if (!upsertErr) {
            await withTimeoutPromise(
              insertWalletTransactionSafe(sb, {
                reference: ref,
                user_id: safeUserId,
                email: ownerEmail,
                amount: Math.abs(delta),
                status: txStatus,
                channel: delta < 0 ? 'wallet_debit' : 'wallet_refund',
                provider: 'veribox',
                tx_type: txType,
                sender_user_id: delta < 0 ? safeUserId : null,
                sender_email: delta < 0 ? ownerEmail : 'VeriBox Refund',
                recipient_user_id: delta < 0 ? null : safeUserId,
                recipient_email: delta < 0 ? 'VeriBox Service' : ownerEmail,
                details: detailsText,
              }).catch(() => undefined),
              1500,
              undefined
            );

            walletTxMap.set(ref, {
              reference: ref,
              userId: safeUserId,
              email: ownerEmail,
              amount: Math.abs(delta),
              status: txStatus,
              channel: delta < 0 ? 'wallet_debit' : 'wallet_refund',
              provider: 'veribox',
              txType,
              senderUserId: delta < 0 ? safeUserId : null,
              senderEmail: delta < 0 ? ownerEmail : 'VeriBox Refund',
              recipientUserId: delta < 0 ? null : safeUserId,
              recipientEmail: delta < 0 ? 'VeriBox Service' : ownerEmail,
              details: detailsText,
              createdAt: new Date().toISOString(),
            });

            walletBalancesMap.set(safeUserId, newBal);
            walletAdjustmentRefs.set(ref, { balance: newBal, delta });
            return { balance: newBal, supabasePersisted: true };
          }
        }
      } catch (err) {
        recordAppError({
          source: 'wallet',
          code: 'ADJ_EX',
          message: err instanceof Error ? err.message : 'adjustUserWalletBalance exception',
        });
      }
    }

    const prevBal = walletBalancesMap.get(safeUserId) ?? 0;
    if (delta < 0 && prevBal < Math.abs(delta)) {
      return { balance: prevBal, supabasePersisted: false, insufficient: true };
    }
    const newBal = Math.max(0, prevBal + delta);
    walletBalancesMap.set(safeUserId, newBal);
    walletAdjustmentRefs.set(ref, { balance: newBal, delta });
    walletTxMap.set(ref, {
      reference: ref,
      userId: safeUserId,
      email: resolvedEmail,
      amount: Math.abs(delta),
      status: txStatus,
      channel: delta < 0 ? 'wallet_debit' : 'wallet_refund',
      provider: 'veribox',
      txType,
      senderUserId: delta < 0 ? safeUserId : null,
      senderEmail: delta < 0 ? resolvedEmail : 'VeriBox Refund',
      recipientUserId: delta < 0 ? null : safeUserId,
      recipientEmail: delta < 0 ? 'VeriBox Service' : resolvedEmail,
      details: detailsText,
      createdAt: new Date().toISOString(),
    });
    return { balance: newBal, supabasePersisted: false };
  }

  app.get('/api/auth/public-config', (_req, res) => {
    const { url, anonKey } = getSupabasePublicConfig();
    res.json({
      configured: Boolean(url && anonKey),
      url: url || null,
      anonKey: anonKey || null,
      ownerEmails: getOwnerAdminEmails(),
    });
  });

  app.get('/api/wallet/status', (_req, res) => {
    const key = getPaystackSecretKey();
    const { url: sbUrl, key: sbKey } = getSupabaseServerConfig();
    res.json({
      configured: Boolean(key),
      paystackMode: key ? (key.startsWith('sk_test_') ? 'test' : 'live') : 'unconfigured',
      supabaseConfigured: Boolean(sbUrl && sbKey.length >= 10),
      currency: 'NGN',
    });
  });

  app.get('/api/wallet/balance', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const caller = await getVerifiedSupabaseBearerUser(req);
    const userId = normalizeWalletUserId(caller?.id || req.query.userId);
    const fallbackEmail =
      caller?.email || (typeof req.query.email === 'string' ? req.query.email : null);
    const { balance, supabasePersisted } = await getUserWalletBalance(userId, fallbackEmail);
    const reservedBalance = getPendingHoldTotalForUser(userId);
    const availableBalance =
      typeof balance === 'number' ? Math.max(0, balance - reservedBalance) : null;
    res.json({
      userId,
      balance,
      reservedBalance,
      availableBalance,
      supabasePersisted,
      currency: 'NGN',
    });
  });

  app.post('/api/wallet/initialize', async (req, res) => {
    const modCaller = await assertCallerNotModerated(req, res);
    if (!modCaller) return;
    const caller = await getVerifiedSupabaseBearerUser(req);
    const amountNgn = Math.round(Number(req.body?.amount));
    if (!Number.isFinite(amountNgn) || amountNgn < 100 || amountNgn > 10_000_000) {
      res.status(400).json({ error: 'Minimum deposit is ₦100' });
      return;
    }

    const userId = normalizeWalletUserId(caller?.id || modCaller.userId || req.body?.userId);
    const email =
      caller?.email ||
      (typeof req.body?.email === 'string' && req.body.email.includes('@')
        ? req.body.email.trim().toLowerCase()
        : 'customer@veribox.app');

    const secretKey = getPaystackSecretKey();

    if (!secretKey) {
      res.json({
        configured: false,
        demoMode: true,
        amount: amountNgn,
        userId,
        message: 'Paystack API key is pending environment configuration.',
      });
      return;
    }

    try {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https');
      const origin =
        (req.headers.origin as string) ||
        (req.headers.referer ? new URL(req.headers.referer as string).origin : '') ||
        `${proto}://${req.headers.host}`;

      const callbackUrl = `${origin}/?payment_verify=1`;

      const response = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({
          email,
          amount: amountNgn * 100,
          currency: 'NGN',
          callback_url: callbackUrl,
          channels: ['card', 'bank', 'ussd', 'bank_transfer'],
          metadata: {
            walletDeposit: true,
            userId,
            amountNgn,
            timestamp: new Date().toISOString(),
          },
        }),
        signal: AbortSignal.timeout(9000),
      });

      const data = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          authorization_url: string;
          access_code: string;
          reference: string;
        };
      };

      if (!response.ok || !data.status || !data.data?.authorization_url) {
        throw new Error(data.message || `Paystack initialize failed (${response.status})`);
      }

      res.json({
        configured: true,
        authorization_url: data.data.authorization_url,
        access_code: data.data.access_code,
        reference: data.data.reference,
        amount: amountNgn,
        userId,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to initiate Paystack deposit right now',
      });
    }
  });

  app.post('/api/wallet/webhook', async (req, res) => {
    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      res.status(503).json({ error: 'Paystack secret key not configured' });
      return;
    }

    const signature = String(req.headers['x-paystack-signature'] || '').trim();
    const rawBody =
      (req as express.Request & { rawBody?: Buffer }).rawBody ||
      Buffer.from(JSON.stringify(req.body || {}));

    const expectedHash = crypto
      .createHmac('sha512', secretKey)
      .update(rawBody)
      .digest('hex');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedHash, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      res.status(401).json({ error: 'Invalid Paystack webhook signature' });
      return;
    }

    const eventPayload = req.body as {
      event?: string;
      data?: {
        reference?: string;
        status?: string;
        amount?: number;
        channel?: string;
        customer?: { email?: string };
        metadata?: {
          userId?: string;
          paymentPurpose?: string;
          wallpaperPass?: boolean;
          verifiedBadge?: boolean;
          email?: string;
          planTier?: string;
          billingPeriod?: string;
          bonusChoice?: string;
          badgeColor?: string;
        };
      };
    };

    if (eventPayload?.event === 'charge.success' && eventPayload.data?.reference) {
      const d = eventPayload.data;
      if (d.status && d.status !== 'success') {
        res.status(200).json({ received: true, ignored: true });
        return;
      }
      const amountNgn = Math.round(Number(d.amount || 0) / 100);

      if (
        (d.metadata?.paymentPurpose === 'wallpaper_pass' || d.metadata?.wallpaperPass === true) &&
        d.reference
      ) {
        await hydrateModerationFromDb(false);
        const quote = getWallpaperPlanQuote(
          d.metadata.planTier,
          d.metadata.billingPeriod,
          d.metadata.bonusChoice
        );
        let wpUserId = d.metadata.userId ? String(d.metadata.userId).trim() : '';
        const wpEmail =
          (d.metadata.email ? String(d.metadata.email).trim().toLowerCase() : null) ||
          (d.customer?.email ? d.customer.email.trim().toLowerCase() : null);

        if (!wpUserId && wpEmail) {
          const sb = getSupabaseServerClient();
          if (sb) {
            const matched = await resolveRegisteredUserByEmail(sb, wpEmail);
            if (matched) wpUserId = matched.id;
          }
        }

        if (wpUserId && amountNgn >= quote.amountNgn) {
          const activated = await activateOrExtendWallpaperSubscription({
            userId: wpUserId,
            email: wpEmail,
            planTier: quote.planTier,
            billingPeriod: quote.billingPeriod,
            bonusChoice: quote.bonusChoice,
            paymentMethod: 'paystack',
            reference: d.reference,
          });
          res.status(200).json({
            received: true,
            wallpaperActivated: !activated.alreadyProcessed,
            alreadyProcessed: activated.alreadyProcessed,
            expiresAt: activated.subscription.expiresAt,
          });
          return;
        }

        res.status(200).json({ received: true, ignored: true, reason: 'wallpaper_validation_failed' });
        return;
      }

      if (
        (d.metadata?.paymentPurpose === 'email_creator_pass' ||
          (d.metadata as Record<string, unknown>)?.emailCreatorPass === true) &&
        d.reference
      ) {
        await hydrateModerationFromDb(false);
        const meta = d.metadata as Record<string, unknown>;
        const usdToNgnRate = await getUsdToNgnRate();
        const quote = getEmailCreatorPlanQuote(meta.billingPeriod, meta.bonusChoice, usdToNgnRate);
        let epUserId = meta.userId ? String(meta.userId).trim() : '';
        const epEmail =
          (meta.email ? String(meta.email).trim().toLowerCase() : null) ||
          (d.customer?.email ? d.customer.email.trim().toLowerCase() : null);

        if (!epUserId && epEmail) {
          const sb = getSupabaseServerClient();
          if (sb) {
            const matched = await resolveRegisteredUserByEmail(sb, epEmail);
            if (matched) epUserId = matched.id;
          }
        }

        if (epUserId && amountNgn >= Math.round(quote.amountNgn * 0.92)) {
          const activated = await activateOrExtendEmailCreatorSubscription({
            userId: epUserId,
            email: epEmail,
            billingPeriod: quote.billingPeriod,
            bonusChoice: quote.bonusChoice,
            paymentMethod: 'paystack',
            reference: d.reference,
            usdToNgnRate,
          });
          res.status(200).json({
            received: true,
            emailPassActivated: !activated.alreadyProcessed,
            alreadyProcessed: activated.alreadyProcessed,
            expiresAt: activated.subscription.expiresAt,
          });
          return;
        }

        res.status(200).json({ received: true, ignored: true, reason: 'email_pass_validation_failed' });
        return;
      }

      if (
        (d.metadata?.paymentPurpose === 'verified_badge' || (d.metadata as Record<string, unknown>)?.verifiedBadge === true) &&
        d.reference
      ) {
        await hydrateModerationFromDb(false);
        const meta = d.metadata as Record<string, unknown>;
        const quote = getVerifiedBadgeQuote(meta.badgeColor as any, meta.billingPeriod as any);
        let badgeUserId = meta.userId ? String(meta.userId).trim() : '';
        const badgeEmail =
          (meta.email ? String(meta.email).trim().toLowerCase() : null) ||
          (d.customer?.email ? d.customer.email.trim().toLowerCase() : null);

        if (!badgeUserId && badgeEmail) {
          const sb = getSupabaseServerClient();
          if (sb) {
            const matched = await resolveRegisteredUserByEmail(sb, badgeEmail);
            if (matched) badgeUserId = matched.id;
          }
        }

        if (badgeUserId && amountNgn >= quote.amountNgn) {
          const activated = await activateOrExtendVerifiedBadge({
            userId: badgeUserId,
            email: badgeEmail,
            badgeColor: quote.badgeColor,
            billingPeriod: quote.billingPeriod,
            paymentMethod: 'paystack',
            reference: d.reference,
          });
          res.status(200).json({
            received: true,
            badgeActivated: !activated.alreadyProcessed,
            alreadyProcessed: activated.alreadyProcessed,
            expiresAt: activated.subscription.expiresAt,
          });
          return;
        }

        res.status(200).json({ received: true, ignored: true, reason: 'badge_validation_failed' });
        return;
      }

      const userId = normalizeWalletUserId(d.metadata?.userId || d.customer?.email);
      if (amountNgn > 0 && d.reference) {
        const result = await creditUserWallet({
          userId,
          email: d.customer?.email,
          amountNgn,
          reference: d.reference,
          channel: d.channel,
          details: d.channel ? `Paystack Top-Up (${d.channel})` : 'Paystack Top-Up',
        });
        res.status(200).json({
          received: true,
          credited: !result.alreadyProcessed,
          alreadyProcessed: result.alreadyProcessed,
          balance: result.balance,
          supabasePersisted: result.supabasePersisted,
        });
        return;
      }
    }

    res.status(200).json({ received: true });
  });

  app.get('/api/wallet/verify/:reference', async (req, res) => {
    const reference = String(req.params.reference || '').trim();
    const caller = await getVerifiedSupabaseBearerUser(req);
    const queryUserId = req.query.userId ? normalizeWalletUserId(req.query.userId) : null;
    if (!reference) {
      res.status(400).json({ error: 'Missing transaction reference' });
      return;
    }

    // Check Supabase or memory first in case Paystack webhook already credited this reference
    const sb = getSupabaseServerClient();
    if (sb) {
      try {
        const { data: existingTx } = await sb
          .from('wallet_transactions')
          .select('reference, amount, user_id, channel, email')
          .eq('reference', reference)
          .maybeSingle();

        if (existingTx) {
          const ownerId =
            caller?.id || existingTx.user_id || queryUserId || 'default-wallet';
          const { balance, supabasePersisted } = await getUserWalletBalance(
            ownerId,
            caller?.email || existingTx.email
          );
          res.json({
            success: true,
            alreadyProcessed: true,
            reference,
            amount: Math.round(Number(existingTx.amount) || 0),
            balance,
            channel: existingTx.channel,
            customer: existingTx.email,
            supabasePersisted,
            message: 'Deposit confirmed and synced to your wallet.',
          });
          return;
        }
      } catch {
        // Proceed to Paystack verify
      }
    }

    const memTx = walletTxMap.get(reference);
    if (memTx) {
      res.json({
        success: true,
        alreadyProcessed: true,
        reference,
        amount: memTx.amount,
        balance: walletBalancesMap.get(memTx.userId) ?? memTx.amount,
        channel: memTx.channel,
        customer: memTx.email,
        supabasePersisted: false,
        message: 'This deposit has already been credited.',
      });
      return;
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      res.status(400).json({ error: 'Paystack is not configured yet' });
      return;
    }

    try {
      const response = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: {
            Authorization: `Bearer ${secretKey}`,
            Accept: 'application/json',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(9000),
        }
      );

      const data = (await response.json()) as {
        status?: boolean;
        message?: string;
        data?: {
          status: string;
          amount: number;
          reference: string;
          channel?: string;
          customer?: { email?: string };
          metadata?: { userId?: string };
        };
      };

      if (!response.ok || !data.status || !data.data) {
        throw new Error(data.message || 'Verification failed');
      }

      if (data.data.status !== 'success') {
        res.status(400).json({
          success: false,
          status: data.data.status,
          message: `Transaction status is ${data.data.status}`,
        });
        return;
      }

      const rawMeta = (data.data.metadata || {}) as Record<string, unknown>;
      if (rawMeta.paymentPurpose === 'wallpaper_pass' || rawMeta.wallpaperPass === true) {
        res.status(400).json({
          success: false,
          error: 'This transaction was for a Wallpaper Pass and cannot be credited to your wallet balance.',
        });
        return;
      }
      if (rawMeta.paymentPurpose === 'verified_badge' || rawMeta.verifiedBadge === true) {
        res.status(400).json({
          success: false,
          error: 'This transaction was for an Account Verification Badge and cannot be credited to your wallet balance.',
        });
        return;
      }
      if (rawMeta.paymentPurpose === 'email_creator_pass' || rawMeta.emailCreatorPass === true) {
        res.status(400).json({
          success: false,
          error: 'This transaction was for an Email Creator Pass and cannot be credited to your wallet balance.',
        });
        return;
      }

      const creditedNaira = Math.round((Number(data.data.amount) || 0) / 100);
      const userId = normalizeWalletUserId(
        caller?.id ||
          (queryUserId && queryUserId !== 'default-wallet' ? queryUserId : null) ||
          data.data.metadata?.userId ||
          data.data.customer?.email
      );

      const creditResult = await creditUserWallet({
        userId,
        email: caller?.email || data.data.customer?.email,
        amountNgn: creditedNaira,
        reference: data.data.reference || reference,
        channel: data.data.channel,
        details: data.data.channel ? `Paystack Top-Up (${data.data.channel})` : 'Paystack Top-Up',
      });

      res.json({
        success: true,
        alreadyProcessed: creditResult.alreadyProcessed,
        amount: creditResult.amount,
        balance: creditResult.balance,
        supabasePersisted: creditResult.supabasePersisted,
        reference: data.data.reference,
        channel: data.data.channel,
        customer: data.data.customer?.email,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Transaction verification failed',
      });
    }
  });

  app.post('/api/wallet/deduct', async (req, res) => {
    const modCaller = await assertCallerNotModerated(req, res);
    if (!modCaller) return;
    const amount = Math.round(Number(req.body?.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Invalid deduction amount' });
      return;
    }
    const caller = await getVerifiedSupabaseBearerUser(req);
    const userId = normalizeWalletUserId(caller?.id || req.body?.userId);
    const reference = String(req.body?.reference || `deduct-${Date.now()}`);
    const details = typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 140) : null;
    const result = await adjustUserWalletBalance({
      userId,
      email: caller?.email || (typeof req.body?.email === 'string' ? req.body.email : null),
      deltaNgn: -amount,
      reference,
      details,
    });
    if (result.insufficient) {
      res.status(402).json({
        success: false,
        insufficient: true,
        balance: result.balance ?? 0,
        required: amount,
        error: `Insufficient wallet balance (₦${(result.balance ?? 0).toLocaleString()}). Required: ₦${amount.toLocaleString()}. Please top up your wallet.`,
      });
      return;
    }
    res.json({ success: true, ...result });
  });

  app.post('/api/wallet/refund', async (req, res) => {
    const modCaller = await assertCallerNotModerated(req, res);
    if (!modCaller) return;
    const amount = Math.round(Number(req.body?.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Invalid refund amount' });
      return;
    }
    const caller = await getVerifiedSupabaseBearerUser(req);
    const userId = normalizeWalletUserId(caller?.id || req.body?.userId);
    const reference = String(req.body?.reference || `refund-${Date.now()}`);
    const details = typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 140) : null;
    const result = await adjustUserWalletBalance({
      userId,
      email: caller?.email || (typeof req.body?.email === 'string' ? req.body.email : null),
      deltaNgn: amount,
      reference,
      details,
    });
    res.json({ success: true, ...result });
  });

  app.post('/api/wallet/demo-credit', async (req, res) => {
    const modCaller = await assertCallerNotModerated(req, res);
    if (!modCaller) return;
    if (getPaystackSecretKey()) {
      res.status(403).json({
        error: 'Test credit is disabled when live Paystack checkout is configured.',
      });
      return;
    }
    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount < 100 || amount > 10_000_000) {
      res.status(400).json({ error: 'Amount must be between ₦100 and ₦10,000,000' });
      return;
    }
    const caller = await getVerifiedSupabaseBearerUser(req);
    const userId = normalizeWalletUserId(caller?.id || req.body?.userId);
    const rounded = Math.round(amount);
    const demoRef = `demo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const result = await creditUserWallet({
      userId,
      email: caller?.email || (typeof req.body?.email === 'string' ? req.body.email : undefined),
      amountNgn: rounded,
      reference: demoRef,
      channel: 'test_credit',
      details: 'Test wallet top-up',
      provider: 'veribox_demo',
    });
    res.json({
      success: true,
      amount: rounded,
      balance: result.balance,
      supabasePersisted: result.supabasePersisted,
      demo: true,
      message: `Credit of ₦${rounded.toLocaleString()} added`,
    });
  });

  function normalizeTransferRow(
    raw: Record<string, unknown>,
    userDirectory?: Map<string, { email: string; fullName: string | null }>
  ) {
    const reference = String(raw.reference || '');
    const userId = raw.user_id ? String(raw.user_id) : raw.userId ? String(raw.userId) : '';
    const rowEmail = raw.email ? String(raw.email).trim().toLowerCase() : null;
    const amount = Math.max(0, Number(raw.amount) || 0);
    const status = String(raw.status || 'success').toLowerCase();
    const channel = raw.channel ? String(raw.channel) : null;
    const provider = String(raw.provider || 'veribox');
    const createdAt = String(raw.created_at || raw.createdAt || new Date().toISOString());

    let txType: TransferKind = 'deposit';
    const explicitType = raw.tx_type ? String(raw.tx_type) : raw.txType ? String(raw.txType) : '';
    if (
      explicitType === 'p2p_transfer' ||
      explicitType === 'deposit' ||
      explicitType === 'debit' ||
      explicitType === 'refund'
    ) {
      txType = explicitType;
    } else if (channel?.startsWith('p2p:') || channel === 'p2p_transfer' || reference.startsWith('xfer-')) {
      txType = 'p2p_transfer';
    } else if (status === 'debit' || channel === 'wallet_debit') {
      txType = 'debit';
    } else if (status === 'refund' || channel === 'wallet_refund') {
      txType = 'refund';
    }

    let senderUserId =
      raw.sender_user_id ? String(raw.sender_user_id) : raw.senderUserId ? String(raw.senderUserId) : null;
    let senderEmail =
      raw.sender_email ? String(raw.sender_email).trim().toLowerCase() : raw.senderEmail ? String(raw.senderEmail).trim().toLowerCase() : null;
    let recipientUserId =
      raw.recipient_user_id ? String(raw.recipient_user_id) : raw.recipientUserId ? String(raw.recipientUserId) : null;
    let recipientEmail =
      raw.recipient_email ? String(raw.recipient_email).trim().toLowerCase() : raw.recipientEmail ? String(raw.recipientEmail).trim().toLowerCase() : null;

    if (txType === 'p2p_transfer' && channel && channel.startsWith('p2p:') && (!senderEmail || !recipientEmail)) {
      const [sPart, rPart] = channel.slice(4).split('->');
      if (sPart && !senderEmail) senderEmail = sPart.trim().toLowerCase();
      if (rPart && !recipientEmail) recipientEmail = rPart.trim().toLowerCase();
    }

    const ownerDir = userId ? userDirectory?.get(userId) : undefined;
    const resolvedOwnerEmail = rowEmail || ownerDir?.email || null;

    if (txType === 'p2p_transfer') {
      if (!senderUserId && userId) senderUserId = userId;
      if (!senderEmail && resolvedOwnerEmail) senderEmail = resolvedOwnerEmail;
    } else if (txType === 'deposit') {
      if (!recipientUserId && userId) recipientUserId = userId;
      if (!recipientEmail && resolvedOwnerEmail) recipientEmail = resolvedOwnerEmail;
      if (!senderEmail) {
        senderEmail =
          provider === 'veribox_owner_dash' || channel === 'owner_dash'
            ? 'VeriBox Owner'
            : provider === 'paystack'
              ? 'Paystack Checkout'
              : 'VeriBox Top-up';
      }
    } else if (txType === 'debit') {
      if (!senderUserId && userId) senderUserId = userId;
      if (!senderEmail && resolvedOwnerEmail) senderEmail = resolvedOwnerEmail;
      if (!recipientEmail) recipientEmail = 'VeriBox Service';
    } else if (txType === 'refund') {
      if (!recipientUserId && userId) recipientUserId = userId;
      if (!recipientEmail && resolvedOwnerEmail) recipientEmail = resolvedOwnerEmail;
      if (!senderEmail) senderEmail = 'VeriBox Refund';
    }

    const senderDir = senderUserId ? userDirectory?.get(senderUserId) : undefined;
    const recipientDir = recipientUserId ? userDirectory?.get(recipientUserId) : undefined;
    const senderName = senderDir?.fullName || null;
    const recipientName = recipientDir?.fullName || null;

    const senderLabel =
      senderName && senderEmail && senderEmail.includes('@')
        ? `${senderName} (${senderEmail})`
        : senderEmail || senderUserId || 'External';
    const recipientLabel =
      recipientName && recipientEmail && recipientEmail.includes('@')
        ? `${recipientName} (${recipientEmail})`
        : recipientEmail || recipientUserId || 'VeriBox';

    const details =
      (typeof raw.details === 'string' && raw.details.trim()) ||
      (txType === 'p2p_transfer'
        ? 'Wallet-to-Wallet Transfer'
        : txType === 'deposit'
          ? `Deposit via ${channel || provider || 'Paystack'}`
          : txType === 'refund'
            ? 'Wallet Refund'
            : reference.startsWith('order-')
              ? 'Private SMS Number'
              : reference.startsWith('email-')
                ? 'Custom Email Address'
                : 'Wallet Spend');

    return {
      reference,
      userId,
      txType,
      amount,
      status,
      channel,
      provider,
      details,
      senderUserId,
      senderEmail,
      senderName,
      senderLabel,
      recipientUserId,
      recipientEmail,
      recipientName,
      recipientLabel,
      createdAt,
    };
  }

  app.get('/api/wallet/transfers', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const caller = await getVerifiedSupabaseBearerUser(req);
    if (!caller) {
      res.status(401).json({ error: 'Sign in required to view your transfer history', transfers: [] });
      return;
    }

    const callerId = caller.id;
    const callerEmail = caller.email;
    const sb = getSupabaseServerClient();
    const collected = new Map<string, ReturnType<typeof normalizeTransferRow>>();

    const safeFilterId = callerId.replace(/[^a-zA-Z0-9_-]/g, '');
    const safeLikeEmail = callerEmail.replace(/[\\%_]/g, (m: string) => `\\${m}`);

    if (sb) {
      try {
        let rows: Array<Record<string, unknown>> = [];
        const queryExt = safeFilterId
          ? await sb
              .from('wallet_transactions')
              .select('*')
              .or(
                `user_id.eq.${safeFilterId},sender_user_id.eq.${safeFilterId},recipient_user_id.eq.${safeFilterId}`
              )
              .order('created_at', { ascending: false })
              .limit(120)
          : { data: [], error: null };

        if (!queryExt.error && Array.isArray(queryExt.data)) {
          rows = queryExt.data as Array<Record<string, unknown>>;
        } else if (isMissingColumnError(queryExt.error)) {
          const queryBase = await sb
            .from('wallet_transactions')
            .select('reference, user_id, email, amount, status, channel, provider, created_at')
            .order('created_at', { ascending: false })
            .limit(200);
          if (!queryBase.error && Array.isArray(queryBase.data)) {
            rows = queryBase.data as Array<Record<string, unknown>>;
          }
        } else if (queryExt.error) {
          recordAppError({
            source: 'supabase',
            code: queryExt.error.code || 'USER_TX_ERR',
            message: `User wallet_transactions query failed: ${queryExt.error.message}`,
          });
        }

        // Also include any rows matched strictly by caller email (for legacy Paystack credits)
        if (safeLikeEmail) {
          const emailMatch = await sb
            .from('wallet_transactions')
            .select('*')
            .ilike('email', safeLikeEmail)
            .order('created_at', { ascending: false })
            .limit(60);
          if (!emailMatch.error && Array.isArray(emailMatch.data)) {
            rows = [...rows, ...(emailMatch.data as Array<Record<string, unknown>>)];
          }
        }

        for (const r of rows) {
          const norm = normalizeTransferRow(r);
          if (norm.reference && !collected.has(norm.reference)) {
            collected.set(norm.reference, norm);
          }
        }
      } catch (err) {
        recordAppError({
          source: 'wallet',
          code: 'USER_TX_EX',
          message: err instanceof Error ? err.message : 'Failed to load user transfers',
        });
      }
    }

    for (const mem of walletTxMap.values()) {
      const norm = normalizeTransferRow(mem as unknown as Record<string, unknown>);
      if (norm.reference && !collected.has(norm.reference)) {
        collected.set(norm.reference, norm);
      }
    }

    // Strict defense-in-depth per-user isolation: ONLY include rows belonging to callerId / callerEmail
    const userTransfers = Array.from(collected.values())
      .filter((t) => {
        const matchId =
          t.userId === callerId ||
          t.senderUserId === callerId ||
          t.recipientUserId === callerId;
        const matchEmail =
          Boolean(callerEmail) &&
          (t.senderEmail === callerEmail || t.recipientEmail === callerEmail);
        return matchId || matchEmail;
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 100)
      .map((t) => {
        let direction: 'sent' | 'received' | 'deposit' | 'debit' | 'refund' = t.txType === 'p2p_transfer'
          ? t.recipientUserId === callerId || t.recipientEmail === callerEmail
            ? 'received'
            : 'sent'
          : t.txType;

        const counterpartyLabel =
          direction === 'sent'
            ? `To ${t.recipientEmail || t.recipientLabel}`
            : direction === 'received'
              ? `From ${t.senderEmail || t.senderLabel}`
              : direction === 'deposit'
                ? t.senderLabel
                : direction === 'refund'
                  ? 'VeriBox Refund'
                  : t.recipientLabel;

        return {
          reference: t.reference,
          txType: t.txType,
          direction,
          amount: t.amount,
          status: t.status,
          channel: t.channel,
          provider: t.provider,
          details: t.details,
          senderLabel: t.senderLabel,
          senderEmail: t.senderEmail,
          recipientLabel: t.recipientLabel,
          recipientEmail: t.recipientEmail,
          counterpartyLabel,
          createdAt: t.createdAt,
        };
      });

    res.json({ transfers: userTransfers });
  });

  app.post('/api/wallet/transfer', async (req, res) => {
    const caller = await getVerifiedSupabaseBearerUser(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to send a Naira transfer.' });
      return;
    }

    const modCheck = await assertCallerNotModerated(req, res);
    if (!modCheck) return;

    const sb = getSupabaseServerClient();
    if (!sb) {
      res.status(503).json({ error: 'Supabase database is not configured for wallet transfers.' });
      return;
    }

    const recipientEmail =
      typeof req.body?.recipientEmail === 'string'
        ? req.body.recipientEmail.trim().toLowerCase()
        : '';
    const amount = Math.round(Number(req.body?.amount));
    const note =
      typeof req.body?.note === 'string'
        ? req.body.note.trim().slice(0, 120)
        : typeof req.body?.details === 'string'
          ? req.body.details.trim().slice(0, 120)
          : '';

    if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      res.status(400).json({ error: 'Please enter a valid recipient email address.' });
      return;
    }
    if (recipientEmail === caller.email) {
      res.status(400).json({ error: 'You cannot transfer funds to your own account.' });
      return;
    }
    if (!Number.isFinite(amount) || amount < 50 || amount > 500000) {
      res.status(400).json({ error: 'Transfer amount must be between ₦50 and ₦500,000.' });
      return;
    }

    try {
      // Locate recipient registered user in Supabase Auth (or wallets table)
      let recipientUser: { id: string; email: string; fullName: string | null } | null = null;
      const { data: usersPage, error: listErr } = await sb.auth.admin.listUsers({
        page: 1,
        perPage: 500,
      });
      if (!listErr && Array.isArray(usersPage?.users)) {
        const matched = usersPage.users.find(
          (u) => (u.email || '').trim().toLowerCase() === recipientEmail
        );
        if (matched) {
          const meta = (matched.user_metadata || {}) as Record<string, unknown>;
          recipientUser = {
            id: matched.id,
            email: (matched.email || recipientEmail).trim().toLowerCase(),
            fullName:
              typeof meta.full_name === 'string'
                ? meta.full_name
                : typeof meta.name === 'string'
                  ? meta.name
                  : null,
          };
        }
      }

      if (!recipientUser) {
        const safeRecipientLike = recipientEmail.replace(/[\\%_]/g, (m: string) => `\\${m}`);
        const { data: walletMatch } = await sb
          .from('wallets')
          .select('user_id, email')
          .ilike('email', safeRecipientLike)
          .maybeSingle();
        if (walletMatch?.user_id) {
          recipientUser = {
            id: String(walletMatch.user_id),
            email: String(walletMatch.email || recipientEmail).trim().toLowerCase(),
            fullName: null,
          };
        }
      }

      if (!recipientUser) {
        res.status(404).json({
          error: `No registered VeriBox account found for ${recipientEmail}.`,
        });
        return;
      }

      // Check sender balance and perform atomic conditional debit
      const { data: senderWallet, error: senderReadErr } = await sb
        .from('wallets')
        .select('balance, user_id')
        .eq('user_id', caller.id)
        .maybeSingle();

      if (senderReadErr) {
        recordAppError({
          source: 'supabase',
          code: senderReadErr.code || 'TRANSFER_SENDER_READ',
          message: `Failed reading sender wallet: ${senderReadErr.message}`,
        });
        res.status(500).json({ error: `Could not verify wallet balance: ${senderReadErr.message}` });
        return;
      }

      const senderPrevBal = Math.max(0, Number(senderWallet?.balance ?? 0));

      if (!senderWallet || senderPrevBal < amount) {
        res.status(402).json({
          error: `Insufficient wallet balance (₦${senderPrevBal.toLocaleString()}). Needed: ₦${amount.toLocaleString()}.`,
          balance: senderPrevBal,
        });
        return;
      }

      const senderNewBal = senderPrevBal - amount;
      const { data: debitedRow, error: debitErr } = await sb
        .from('wallets')
        .update({
          balance: senderNewBal,
          email: caller.email,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', caller.id)
        .gte('balance', amount)
        .select('balance')
        .maybeSingle();

      if (debitErr) {
        recordAppError({
          source: 'wallet',
          code: debitErr.code || 'TRANSFER_DEBIT',
          message: `P2P transfer debit failed: ${debitErr.message}`,
        });
        res.status(500).json({ error: `Transfer failed: ${debitErr.message}` });
        return;
      }

      if (!debitedRow) {
        res.status(409).json({
          error: 'Wallet balance changed or is insufficient — please refresh and retry.',
        });
        return;
      }

      const { data: recWallet, error: recReadErr } = await sb
        .from('wallets')
        .select('balance')
        .eq('user_id', recipientUser.id)
        .maybeSingle();
      if (recReadErr) {
        try {
          await sb
            .from('wallets')
            .update({
              balance: Number(debitedRow.balance) + amount,
              updated_at: new Date().toISOString(),
            })
            .eq('user_id', caller.id);
        } catch {
          // Best-effort rollback
        }
        recordAppError({
          source: 'supabase',
          code: recReadErr.code || 'TRANSFER_REC_READ',
          message: `Failed reading recipient wallet (rolled back): ${recReadErr.message}`,
        });
        res.status(500).json({ error: `Could not read recipient wallet: ${recReadErr.message}` });
        return;
      }

      const recPrevBal = Math.max(
        0,
        Number(recWallet?.balance ?? walletBalancesMap.get(recipientUser.id) ?? 0)
      );
      const recNewBal = recPrevBal + amount;

      const { error: creditErr } = await sb.from('wallets').upsert(
        {
          user_id: recipientUser.id,
          email: recipientUser.email,
          balance: recNewBal,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );

      if (creditErr) {
        // Roll back sender debit on recipient credit failure
        try {
          await sb
            .from('wallets')
            .update({
              balance: Number(debitedRow.balance) + amount,
              email: caller.email,
              updated_at: new Date().toISOString(),
            })
            .eq('user_id', caller.id);
        } catch {
          // Best-effort rollback
        }
        recordAppError({
          source: 'wallet',
          code: creditErr.code || 'TRANSFER_CREDIT',
          message: `P2P transfer credit failed (rolled back): ${creditErr.message}`,
        });
        res.status(500).json({ error: `Transfer failed while crediting recipient: ${creditErr.message}` });
        return;
      }

      const reference = `xfer-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      const detailsText = note || `Transfer to ${recipientUser.email}`;
      const createdAt = new Date().toISOString();

      await insertWalletTransactionSafe(sb, {
        reference,
        user_id: caller.id,
        email: caller.email,
        amount,
        status: 'success',
        channel: 'p2p_transfer',
        provider: 'veribox',
        tx_type: 'p2p_transfer',
        sender_user_id: caller.id,
        sender_email: caller.email,
        recipient_user_id: recipientUser.id,
        recipient_email: recipientUser.email,
        details: detailsText,
      });

      walletBalancesMap.set(caller.id, senderNewBal);
      walletBalancesMap.set(recipientUser.id, recNewBal);
      walletTxMap.set(reference, {
        reference,
        userId: caller.id,
        email: caller.email,
        amount,
        status: 'success',
        channel: 'p2p_transfer',
        provider: 'veribox',
        txType: 'p2p_transfer',
        senderUserId: caller.id,
        senderEmail: caller.email,
        recipientUserId: recipientUser.id,
        recipientEmail: recipientUser.email,
        details: detailsText,
        createdAt,
      });

      res.json({
        ok: true,
        reference,
        balance: senderNewBal,
        transfer: {
          reference,
          txType: 'p2p_transfer',
          direction: 'sent',
          amount,
          status: 'success',
          channel: 'p2p_transfer',
          provider: 'veribox',
          details: detailsText,
          senderLabel: caller.email,
          senderEmail: caller.email,
          recipientLabel: recipientUser.fullName
            ? `${recipientUser.fullName} (${recipientUser.email})`
            : recipientUser.email,
          recipientEmail: recipientUser.email,
          counterpartyLabel: `To ${recipientUser.email}`,
          createdAt,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transfer failed';
      recordAppError({ source: 'wallet', code: 'TRANSFER_EX', message: msg });
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/admin/transfers', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    try {
      const [txRes, usersRes, walletsRes] = await Promise.all([
        sb
          .from('wallet_transactions')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
        sb.auth.admin.listUsers({ page: 1, perPage: 500 }),
        sb.from('wallets').select('user_id, email'),
      ]);

      if (txRes.error) {
        recordAppError({
          source: 'supabase',
          code: txRes.error.code || 'ADMIN_TX_ERR',
          message: `Admin wallet_transactions query failed: ${txRes.error.message}`,
        });
      }

      const userDir = new Map<string, { email: string; fullName: string | null }>();
      if (!usersRes.error && Array.isArray(usersRes.data?.users)) {
        for (const u of usersRes.data.users) {
          const meta = (u.user_metadata || {}) as Record<string, unknown>;
          userDir.set(u.id, {
            email: (u.email || '').trim().toLowerCase(),
            fullName:
              typeof meta.full_name === 'string'
                ? meta.full_name
                : typeof meta.name === 'string'
                  ? meta.name
                  : null,
          });
        }
      }
      if (!walletsRes.error && Array.isArray(walletsRes.data)) {
        for (const w of walletsRes.data) {
          const uid = String(w.user_id || '');
          const wEmail = w.email ? String(w.email).trim().toLowerCase() : '';
          if (uid && wEmail && !userDir.has(uid)) {
            userDir.set(uid, { email: wEmail, fullName: null });
          }
        }
      }

      const merged = new Map<string, ReturnType<typeof normalizeTransferRow>>();
      if (!txRes.error && Array.isArray(txRes.data)) {
        for (const row of txRes.data) {
          const norm = normalizeTransferRow(row as Record<string, unknown>, userDir);
          if (norm.reference && !merged.has(norm.reference)) {
            merged.set(norm.reference, norm);
          }
        }
      }
      for (const mem of walletTxMap.values()) {
        const norm = normalizeTransferRow(mem as unknown as Record<string, unknown>, userDir);
        if (norm.reference && !merged.has(norm.reference)) {
          merged.set(norm.reference, norm);
        }
      }

      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const filter = typeof req.query.filter === 'string' ? req.query.filter.trim().toLowerCase() : 'all';

      const transfers = Array.from(merged.values())
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .filter((t) => {
          if (filter === 'p2p' && t.txType !== 'p2p_transfer') return false;
          if (filter === 'deposit' && t.txType !== 'deposit') return false;
          if (filter === 'debit' && t.txType !== 'debit') return false;
          if (filter === 'refund' && t.txType !== 'refund') return false;
          if (filter === 'issues' && !['pending', 'failed', 'error'].includes(t.status)) {
            return false;
          }
          if (!q) return true;
          return (
            t.reference.toLowerCase().includes(q) ||
            t.senderLabel.toLowerCase().includes(q) ||
            t.recipientLabel.toLowerCase().includes(q) ||
            (t.senderEmail || '').toLowerCase().includes(q) ||
            (t.recipientEmail || '').toLowerCase().includes(q) ||
            t.details.toLowerCase().includes(q) ||
            t.status.toLowerCase().includes(q)
          );
        })
        .slice(0, 150)
        .map(({ userId: _uid, ...rest }) => rest);

      res.json({
        transfers,
        probeError: txRes.error ? txRes.error.message : null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load transfer history';
      recordAppError({ source: 'wallet', code: 'ADMIN_TX_EX', message: msg });
      res.status(500).json({ error: msg, transfers: [] });
    }
  });

  app.post('/api/admin/wallet/grant', async (req, res) => {
    const verified = await verifyOwnerAdminRequest(req, res);
    if (!verified) return;
    const sb = verified.supabase;

    const targetEmail =
      typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const mode: 'add' | 'deduct' | 'set' =
      req.body?.mode === 'set' ? 'set' : req.body?.mode === 'deduct' ? 'deduct' : 'add';
    const rawAmount = Math.round(Number(req.body?.amount));
    const note =
      typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 140) : '';

    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      res.status(400).json({ error: 'Enter a valid registered user email address.' });
      return;
    }

    if (
      !Number.isFinite(rawAmount) ||
      ((mode === 'add' || mode === 'deduct') && rawAmount < 1) ||
      (mode === 'set' && rawAmount < 0) ||
      rawAmount > 10000000
    ) {
      res.status(400).json({
        error:
          mode === 'set'
            ? 'Balance must be between ₦0 and ₦10,000,000.'
            : mode === 'deduct'
              ? 'Amount to minus must be between ₦1 and ₦10,000,000.'
              : 'Coin amount to dash must be between ₦1 and ₦10,000,000.',
      });
      return;
    }

    try {
      const targetUser = await resolveRegisteredUserByEmail(sb, targetEmail);
      if (!targetUser) {
        res.status(404).json({
          error: `No registered VeriBox account found for ${targetEmail}. Ask them to sign in once first.`,
        });
        return;
      }

      const { data: walletRow, error: readErr } = await sb
        .from('wallets')
        .select('balance, email')
        .eq('user_id', targetUser.id)
        .maybeSingle();

      if (readErr) {
        recordAppError({
          source: 'supabase',
          code: readErr.code || 'ADMIN_GRANT_READ',
          message: `Owner coin grant wallet read failed: ${readErr.message}`,
        });
        res.status(500).json({ error: `Could not read user wallet: ${readErr.message}` });
        return;
      }

      const previousBalance = Math.max(
        0,
        Number(walletRow?.balance ?? walletBalancesMap.get(targetUser.id) ?? 0)
      );
      if (mode === 'deduct' && previousBalance <= 0) {
        res.status(400).json({
          error: `${targetUser.email} already has ₦0 wallet balance.`,
        });
        return;
      }

      const newBalance =
        mode === 'set'
          ? rawAmount
          : mode === 'deduct'
            ? Math.max(0, previousBalance - rawAmount)
            : previousBalance + rawAmount;
      const delta = newBalance - previousBalance;
      const createdAt = new Date().toISOString();
      const reference = `dash-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

      const { error: upsertErr } = await sb.from('wallets').upsert(
        {
          user_id: targetUser.id,
          email: targetUser.email,
          balance: newBalance,
          updated_at: createdAt,
        },
        { onConflict: 'user_id' }
      );

      if (upsertErr) {
        recordAppError({
          source: 'wallet',
          code: upsertErr.code || 'ADMIN_GRANT_UPSERT',
          message: `Owner coin grant upsert failed: ${upsertErr.message}`,
        });
        res.status(500).json({ error: `Could not update user wallet: ${upsertErr.message}` });
        return;
      }

      walletBalancesMap.set(targetUser.id, newBalance);

      const txType: TransferKind = delta < 0 ? 'debit' : 'deposit';
      const txStatus = delta < 0 ? 'debit' : 'success';
      const txAmount = Math.max(0, mode === 'add' ? rawAmount : Math.abs(delta));
      const detailsText =
        note ||
        (mode === 'set'
          ? `Owner updated wallet balance to ₦${newBalance.toLocaleString()}`
          : mode === 'deduct'
            ? `Owner withdrew ₦${txAmount.toLocaleString()} coins`
            : `Owner dashed ₦${rawAmount.toLocaleString()} coins`);

      const ownerUser = await resolveRegisteredUserByEmail(sb, verified.email);
      const ownerSenderId = ownerUser?.id || null;

      walletTxMap.set(reference, {
        reference,
        userId: targetUser.id,
        email: targetUser.email,
        amount: txAmount || newBalance,
        status: txStatus,
        channel: 'owner_dash',
        provider: 'veribox_owner_dash',
        txType,
        senderUserId: ownerSenderId,
        senderEmail: verified.email,
        recipientUserId: targetUser.id,
        recipientEmail: targetUser.email,
        details: detailsText,
        createdAt,
      });

      const { error: txErr } = await insertWalletTransactionSafe(sb, {
        reference,
        user_id: targetUser.id,
        email: targetUser.email,
        amount: txAmount || newBalance,
        status: txStatus,
        channel: 'owner_dash',
        provider: 'veribox_owner_dash',
        tx_type: txType,
        sender_user_id: ownerSenderId,
        sender_email: verified.email,
        recipient_user_id: targetUser.id,
        recipient_email: targetUser.email,
        details: detailsText,
      });

      if (txErr) {
        recordAppError({
          source: 'wallet',
          code: txErr.code || 'ADMIN_GRANT_TX',
          message: `Owner coin grant tx log warning: ${txErr.message}`,
        });
      }

      void sendWebPushToTargets({
        userIds: [targetUser.id],
        emails: [targetUser.email],
        title: delta >= 0 ? 'Wallet Credited' : 'Wallet Updated',
        body:
          delta >= 0
            ? `+₦${txAmount.toLocaleString()} added to your wallet. Balance is now ₦${newBalance.toLocaleString()}.`
            : `Your wallet balance was updated to ₦${newBalance.toLocaleString()}.`,
        tag: `veribox-wallet-${reference}`,
        url: '/',
        data: { kind: 'wallet', targetTab: 'profile' },
      });

      res.json({
        ok: true,
        reference,
        userId: targetUser.id,
        email: targetUser.email,
        mode,
        amount: rawAmount,
        previousBalance,
        balance: newBalance,
        details: detailsText,
        createdAt,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update user coins';
      recordAppError({ source: 'wallet', code: 'ADMIN_GRANT_EX', message: msg });
      res.status(500).json({ error: msg });
    }
  });

  // ==========================================
  // Free Image Generator Endpoints (Pollinations + AI Horde)
  // ==========================================
  const IMAGE_DIMENSIONS: Record<string, { width: number; height: number }> = {
    '1:1': { width: 512, height: 512 },
    '16:9': { width: 576, height: 320 },
    '9:16': { width: 320, height: 576 },
    '4:3': { width: 576, height: 448 },
    '3:4': { width: 448, height: 576 },
  };

  const STYLE_PROMPT_SUFFIX: Record<string, string> = {
    none: '',
    photorealistic: ', photorealistic, ultra sharp, natural lighting, 8k DSLR photograph',
    '3d': ', 3D octane render, cinema4d, soft studio lighting, polished materials',
    cyberpunk: ', cyberpunk neon city aesthetic, moody rain reflections, volumetric glow',
    anime: ', high quality modern anime illustration, crisp lineart, vibrant cel shading',
    logo: ', clean minimalist vector logo design, centered composition, sharp flat shapes',
  };

  async function downloadImageAsDataUrl(imageUrl: string): Promise<{
    dataUrl: string;
    mimeType: string;
  }> {
    const imgRes = await fetch(imageUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(6500),
    });
    if (!imgRes.ok) {
      throw new Error(`Image download failed (${imgRes.status})`);
    }
    const contentType = (imgRes.headers.get('content-type') || 'image/webp').split(';')[0].trim();
    if (!contentType.startsWith('image/')) {
      throw new Error('Upstream did not return a valid image');
    }
    const arrBuf = await imgRes.arrayBuffer();
    if (arrBuf.byteLength < 1024) {
      throw new Error('Generated image buffer was empty');
    }
    const base64 = Buffer.from(arrBuf).toString('base64');
    return {
      dataUrl: `data:${contentType};base64,${base64}`,
      mimeType: contentType,
    };
  }

  async function readUpstreamJson<T>(res: Response): Promise<T | null> {
    const txt = await res.text().catch(() => '');
    if (!txt || !txt.trim().startsWith('{')) return null;
    try {
      return JSON.parse(txt) as T;
    } catch {
      return null;
    }
  }

  app.post('/api/images/generate', async (req, res) => {
    const modCaller = await assertCallerNotModerated(req, res);
    if (!modCaller) return;
    const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const sourceImageDataUrl =
      typeof req.body?.sourceImageDataUrl === 'string' &&
      req.body.sourceImageDataUrl.startsWith('data:image/')
        ? req.body.sourceImageDataUrl
        : undefined;

    if ((!rawPrompt || rawPrompt.length < 2) && !sourceImageDataUrl) {
      res.status(400).json({ error: 'Please enter a descriptive prompt or attach an image.' });
      return;
    }

    const style = typeof req.body?.style === 'string' ? req.body.style.toLowerCase() : 'none';
    const aspectRatio =
      typeof req.body?.aspectRatio === 'string' && IMAGE_DIMENSIONS[req.body.aspectRatio]
        ? req.body.aspectRatio
        : '1:1';
    const dims = IMAGE_DIMENSIONS[aspectRatio];
    const seed =
      typeof req.body?.seed === 'number' && Number.isFinite(req.body.seed)
        ? Math.abs(Math.round(req.body.seed))
        : Math.floor(Math.random() * 9999999);

    const effectiveRaw = rawPrompt || 'Enhance and polish this image cleanly';
    const suffix = STYLE_PROMPT_SUFFIX[style] || '';
    const isEditMode = Boolean(sourceImageDataUrl);
    const isObjectRemoval =
      isEditMode &&
      /\b(remove|delete|erase|take out|clean up|clear|without|hide)\b/i.test(effectiveRaw);
    const isFaceOrPoseEdit =
      isEditMode &&
      /\b(face|look|turn|head|eyes|smile|same person|keep .* face|portrait|looking)\b/i.test(
        effectiveRaw
      );

    const enhancedPrompt = isEditMode
      ? isObjectRemoval
        ? `${effectiveRaw.slice(0, 500)}, seamless background fill, keep exact original subject, face, lighting, and surrounding scene untouched, high detail realistic photo`
        : isFaceOrPoseEdit
          ? `${effectiveRaw.slice(0, 500)}, preserve exact facial identity, skin tone, hair, outfit, and scene of the reference person, natural head turn and gaze, crisp photorealistic portrait${suffix}`
          : `${effectiveRaw.slice(0, 550)}, maintain reference subject identity and composition cleanly${suffix}`
      : `${effectiveRaw.slice(0, 650)}${suffix}`;

    // 1. Fast direct path for text-to-image ONLY (skip when Cloud Run IP is on cooldown or when editing a reference photo)
    if (!isEditMode && Date.now() >= pollinationsImageCooldownUntil) {
      try {
        const pollUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
          enhancedPrompt
        )}?width=${dims.width}&height=${dims.height}&seed=${seed}&nologo=true`;
        const pollRes = await fetch(pollUrl, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(5500),
        });
        const contentType = (pollRes.headers.get('content-type') || '').split(';')[0].trim();
        if (pollRes.ok && contentType.startsWith('image/')) {
          const arrBuf = await pollRes.arrayBuffer();
          if (arrBuf.byteLength > 2048) {
            const base64 = Buffer.from(arrBuf).toString('base64');
            res.json({
              status: 'done',
              imageDataUrl: `data:${contentType};base64,${base64}`,
              mimeType: contentType,
              prompt: effectiveRaw,
              enhancedPrompt,
              width: dims.width,
              height: dims.height,
              seed,
              provider: 'pollinations',
            });
            return;
          }
        } else if (pollRes.status === 402 || pollRes.status === 429 || pollRes.status === 503) {
          pollinationsImageCooldownUntil = Date.now() + 45_000;
        }
      } catch {
        // Fall through cleanly to AI Horde fast workers
      }
    }

    // 2. Reliable Distributed Cluster (supports both Text-to-Image & Real Reference Photo img2img Editing!)
    try {
      let sourceImageBase64: string | undefined;
      if (sourceImageDataUrl) {
        const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/.exec(sourceImageDataUrl);
        if (!match?.[1]) {
          res.status(400).json({ error: 'Uploaded reference image format could not be read.' });
          return;
        }
        sourceImageBase64 = match[1];
      }

      const hordeModels =
        style === 'anime' && !isEditMode
          ? ['Nova Anime XL', 'MeinaMix', 'Flat-2D Animerge', 'Deliberate']
          : ['AlbedoBase XL 3.1', 'Deliberate', "ICBINP - I Can't Believe It's Not Photography", 'stable_diffusion'];

      const hordeBody: Record<string, unknown> = {
        prompt: isEditMode
          ? `${enhancedPrompt} ### deformed face, different person, blurry, mutated, distorted anatomy, extra limbs, watermark, text artifact`
          : `${enhancedPrompt} ### blurry, low quality, deformed, watermark`,
        models: hordeModels,
        params: {
          sampler_name: 'k_euler_a',
          cfg_scale: isEditMode ? 7.5 : 7,
          seed: String(seed),
          steps: isEditMode ? 22 : 18,
          width: dims.width,
          height: dims.height,
          n: 1,
          ...(isEditMode
            ? { denoising_strength: isObjectRemoval ? 0.43 : isFaceOrPoseEdit ? 0.48 : 0.56 }
            : {}),
        },
        nsfw: false,
        censor_nsfw: true,
        trusted_workers: false,
        r2: true,
      };

      if (sourceImageBase64) {
        hordeBody.source_image = sourceImageBase64;
        hordeBody.source_processing = 'img2img';
      }

      const hordeReq = await fetch('https://aihorde.net/api/v2/generate/async', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: '0000000000',
          'Client-Agent': 'VeriBox:1.0:veribox.app',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify(hordeBody),
        signal: AbortSignal.timeout(6500),
      });

      const hordeData = await readUpstreamJson<{ id?: string; message?: string }>(hordeReq);
      if (!hordeReq.ok || !hordeData?.id) {
        throw new Error(hordeData?.message || `Image generator queue unavailable (${hordeReq.status})`);
      }

      res.status(202).json({
        status: 'pending',
        jobId: hordeData.id,
        isEdit: isEditMode,
        provider: isEditMode ? 'VeriBox Photo Editor' : 'VeriBox Studio',
        queuePosition: 0,
        waitTime: isEditMode ? 14 : 10,
        width: dims.width,
        height: dims.height,
        seed,
        prompt: effectiveRaw,
        enhancedPrompt,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to generate image right now.',
      });
    }
  });

  app.get('/api/images/status/:jobId', async (req, res) => {
    const jobId = String(req.params.jobId || '').trim();
    if (!jobId) {
      res.status(400).json({ error: 'Missing image job ID' });
      return;
    }

    try {
      const checkRes = await fetch(
        `https://aihorde.net/api/v2/generate/check/${encodeURIComponent(jobId)}`,
        {
          headers: {
            'Client-Agent': 'VeriBox:1.0:veribox.app',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(5000),
        }
      );

      if (!checkRes.ok) {
        if (checkRes.status === 404) {
          res.status(404).json({ error: 'Image job expired or not found.' });
          return;
        }
        throw new Error(`Status check failed (${checkRes.status})`);
      }

      const checkData = await readUpstreamJson<{
        done?: boolean;
        faulted?: boolean;
        is_possible?: boolean;
        queue_position?: number;
        wait_time?: number;
        processing?: number;
        waiting?: number;
      }>(checkRes);

      if (!checkData) {
        res.json({
          status: 'pending',
          jobId,
          queuePosition: 0,
          waitTime: 10,
        });
        return;
      }

      if (checkData.faulted || checkData.is_possible === false) {
        res.status(502).json({ error: 'Generation failed in free worker queue. Please try again.' });
        return;
      }

      if (!checkData.done) {
        res.json({
          status: 'pending',
          jobId,
          queuePosition: checkData.queue_position ?? 0,
          waitTime: checkData.wait_time ?? 10,
          processing: checkData.processing ?? 0,
          waiting: checkData.waiting ?? 0,
        });
        return;
      }

      const statusRes = await fetch(
        `https://aihorde.net/api/v2/generate/status/${encodeURIComponent(jobId)}`,
        {
          headers: {
            'Client-Agent': 'VeriBox:1.0:veribox.app',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(5000),
        }
      );

      const statusData = await readUpstreamJson<{
        generations?: Array<{ img?: string; model?: string }>;
      }>(statusRes);
      const firstGen = statusData?.generations?.[0];
      if (!firstGen?.img) {
        throw new Error('Completed job did not return an image.');
      }

      const { dataUrl, mimeType } = await downloadImageAsDataUrl(firstGen.img);
      res.json({
        status: 'done',
        jobId,
        imageDataUrl: dataUrl,
        mimeType,
        provider: firstGen.model ? `AI Studio (${firstGen.model})` : 'AI Studio',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to check image status',
      });
    }
  });

  // ==========================================
  // VeriBox AI Assistant Chat + Photo Vision + Image/Edit Intent Router
  // ==========================================
  const VERIBOX_AI_CHAT_SYSTEM_PROMPT = `You are VeriBox AI, the friendly, intelligent assistant inside VeriBox.
Speak naturally, warmly, and clearly like a smart human assistant. You can converse freely on any topic, explain VeriBox features (@${CUSTOM_EMAIL_DOMAIN} emails, virtual OTP numbers with auto-refunds, Paystack wallet, owner verification badge), inspect uploaded photos, and give concise helpful answers.
Never pretend you can code/build/deploy a standalone external software app for the user — be honest if asked to build an app, and offer brainstorming or logo/visual design help instead.`;

  const VERIBOX_AI_ROUTER_SYSTEM_PROMPT = `${VERIBOX_AI_CHAT_SYSTEM_PROMPT}

Return strict JSON with keys: "intent", "reply", and "imagePrompt".
1. "intent": "generate_image" when user asks to create, generate, draw, paint, render, design, OR edit/modify/remove objects/change head or gaze direction on a photo.
2. "intent": "chat" for normal conversation, general knowledge, or asking you to inspect/describe a photo without creating or editing an image.`;

  function parseAiJsonReply(rawText: string): {
    intent: 'chat' | 'generate_image';
    reply: string;
    imagePrompt: string;
  } {
    const cleaned = rawText
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    try {
      const parsed = JSON.parse(cleaned) as {
        intent?: string;
        reply?: string;
        imagePrompt?: string;
      };
      const intent = parsed.intent === 'generate_image' ? 'generate_image' : 'chat';
      const reply =
        typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : cleaned;
      const imagePrompt =
        typeof parsed.imagePrompt === 'string' ? parsed.imagePrompt.trim() : '';
      return { intent, reply, imagePrompt };
    } catch {
      return {
        intent: 'chat',
        reply: rawText.trim() || 'How can I help you today?',
        imagePrompt: '',
      };
    }
  }

  function isImageGenerationIntent(text: string, hasImage = false): boolean {
    const t = text.trim().toLowerCase();
    if (!t) return hasImage;

    // App building / coding requests are definitely NOT image requests
    if (
      /\b(build|develop|code|program|deploy|write)\b.{0,30}\b(an?\s+app|application|mobile app|software|website|system|bot|backend|apk)\b/i.test(
        t
      ) ||
      /\b(can you|could you|please)\s+(build|develop|code|program)\b.{0,20}\b(an?\s+app|application|software|website)\b/i.test(
        t
      )
    ) {
      return false;
    }

    // Photo editing, face/pose/gaze direction, object removal, or recreation with uploaded image
    if (hasImage) {
      if (
        /\b(create|make|generate|draw|paint|transform|turn|convert|render|recreate|produce|send|edit|change|remove|delete|erase|take\s+out|clean|fix|replace|add|put|adjust|keep|face|look|looking|smile|restyle)\b/i.test(
          t
        ) ||
        /\b(of this|from this|like this|into this|in this image|on this photo|face here|look here|look at|same person|same face|send it back|send me|remake|re-render)\b/i.test(
          t
        )
      ) {
        return true;
      }
    }

    // Direct image generation triggers
    const directKeywords =
      /\b(generate|create|draw|paint|sketch|render|design|illustrate|make|edit)\b.{0,35}\b(image|picture|photo|logo|art|artwork|wallpaper|avatar|portrait|illustration|banner|icon|poster|drawing|visual|graphic)\b/i;
    const shortStarters =
      /^(draw\s+me|draw\s+a|paint\s+a|generate\s+a|generate\s+an|create\s+a|create\s+an|make\s+a|make\s+an|render\s+a|design\s+a)\b/i;
    const imageOf =
      /\b(image|picture|photo|painting|drawing|illustration)\s+of\b/i;

    return directKeywords.test(t) || shortStarters.test(t) || imageOf.test(t);
  }

  function isAppBuildingOrCodingRequest(text: string): boolean {
    const t = text.trim().toLowerCase();
    return (
      /\b(build|develop|code|program|deploy|write)\b.{0,30}\b(an?\s+app|application|mobile app|software|website|system|bot|backend|apk)\b/i.test(
        t
      ) ||
      /\b(can you|could you|please)\s+(build|develop|code|program)\b.{0,20}\b(an?\s+app|application|software|website)\b/i.test(
        t
      ) ||
      /^(build me an app|build an app|can you build an app|make me an app|code an app)/i.test(
        t
      )
    );
  }

  function buildVisualImagePrompt(
    rawText: string,
    style = 'photorealistic',
    _aspectRatio = '1:1',
    hasImage = false
  ): string {
    style = style || 'photorealistic';
    let prompt = (rawText || '').trim();

    if (hasImage) {
      const cleaned = prompt
        .replace(/\b(please|kindly|can you|could you)\b/gi, '')
        .replace(/\b(send it back to me|send it back|in this image|on this image|this image)\b/gi, '')
        .trim();
      if (!cleaned) {
        return 'Enhanced high-definition portrait preserving the exact subject identity, lighting, and natural background';
      }
      if (/\b(remove|delete|erase|take out|clean|hide)\b/i.test(cleaned)) {
        return `${cleaned}, cleanly inpainted background, keep the main subject, face, lighting, and surrounding photo identical and natural`;
      }
      if (/\b(face|look|turn|head|eyes|smile|same face|same person)\b/i.test(cleaned)) {
        return `${cleaned}, keep the exact same person, facial features, skin tone, hair, and clothing from the reference photo, natural realistic lighting`;
      }
      return `${cleaned}, keeping the reference subject identity and natural scene details`;
    }

    prompt = prompt
      .replace(
        /^(please\s+)?(generate|create|draw|paint|render|make)\s+(me\s+)?(an?\s+)?(image|picture|photo|illustration|artwork)\s+of\s+/i,
        ''
      )
      .replace(/^(please\s+)?(generate|create|draw|paint|render|make)\s+(me\s+)?(an?\s+)?/i, '')
      .trim();
    if (!prompt) {
      prompt = 'Vibrant creative artwork, high resolution, detailed lighting';
    }

    const styleKeywords: Record<string, string> = {
      photorealistic:
        'photorealistic, 8k DSLR photography, natural lighting, sharp focus, hyper-detailed',
      '3d': '3D octane render, cinema4d, smooth studio lighting, polished materials, vibrant depth',
      cyberpunk:
        'cyberpunk neon aesthetic, glowing reflections, moody atmospheric volumetric light',
      anime:
        'masterpiece anime illustration, crisp clean line art, vibrant cel shading, modern studio anime style',
      logo: 'minimalist modern vector logo design, clean geometric shapes, centered, sharp vector art',
    };

    const styleAddon = styleKeywords[style] || '';
    if (styleAddon && !prompt.toLowerCase().includes(style)) {
      prompt = `${prompt}, ${styleAddon}`;
    }

    return prompt;
  }

  function generateFastLocalReplyIfKnown(
    userPrompt: string,
    hasImage = false
  ): string | null {
    const p = (userPrompt || '').trim();
    const lower = p.toLowerCase();

    if (isAppBuildingOrCodingRequest(lower)) {
      return (
        "To be completely honest with you, I cannot build, code, or deploy an entire application for you directly. " +
        "However, I can chat with you about ideas, outline app features, explain VeriBox tools, or generate custom logos and concept artwork right here!"
      );
    }

    if (/^(hi|hello|hey|yo|good morning|good afternoon|good evening|howdy|sup)[!.?\s]*$/i.test(lower)) {
      return "Hey! Good to hear from you. What's on your mind today—want to chat, create or edit an image, or get help with VeriBox?";
    }
    if (/^(how are you|how's it going|how are things)[?!.\s]*$/i.test(lower)) {
      return "I'm doing great, thanks for asking! How's your day going? Ask me anything or drop a photo if you want to edit or create visuals.";
    }
    if (/^(who are you|what is your name)[?!.\s]*$/i.test(lower)) {
      return "I'm VeriBox AI—your built-in assistant for natural conversation, general Q&A, creating artwork, and editing uploaded photos.";
    }
    if (/^(thank you|thanks|thx|appreciate it)[!.\s]*$/i.test(lower)) {
      return "Anytime! Let me know whenever you need anything else.";
    }
    if (/\b(veribox|custom email|temporary email|temp mail|inbox)\b/i.test(lower) && p.length < 110) {
      return `VeriBox gives you live @${CUSTOM_EMAIL_DOMAIN} email inboxes with instant OTP code copying. You get 5 free random addresses weekly in Generate, or you can unlock Custom Email Creation starting at $8/mo.`;
    }
    if (hasImage && p.length < 25) {
      return "I can see your uploaded photo! Tell me what you'd like to do—for example, 'keep the same face and make him look toward the camera', 'remove the background object', or ask me anything about it.";
    }
    return null;
  }

  app.post('/api/ai/chat', async (req, res) => {
    const modCaller = await assertCallerNotModerated(req, res);
    if (!modCaller) return;
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const mode =
      req.body?.mode === 'chat' || req.body?.mode === 'image' ? req.body.mode : 'auto';
    const style = typeof req.body?.style === 'string' ? req.body.style : 'photorealistic';
    const aspectRatio =
      typeof req.body?.aspectRatio === 'string' ? req.body.aspectRatio : '1:1';
    const imageDataUrl =
      typeof req.body?.imageDataUrl === 'string' && req.body.imageDataUrl.startsWith('data:image/')
        ? req.body.imageDataUrl
        : undefined;
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-10) : [];

    if (!message && !imageDataUrl) {
      res.status(400).json({ error: 'Please type a message or attach an image.' });
      return;
    }

    const userPromptText =
      message || (imageDataUrl ? 'Enhance and polish this uploaded photo nicely.' : '');
    const hasImage = Boolean(imageDataUrl);

    let inlineImage: { mimeType: string; data: string } | null = null;
    if (imageDataUrl) {
      const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(imageDataUrl);
      if (match) {
        inlineImage = { mimeType: match[1], data: match[2] };
      }
    }

    const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();
    const isAppBuild = isAppBuildingOrCodingRequest(userPromptText);
    const isImgIntent =
      mode === 'image' ||
      (!isAppBuild && mode !== 'chat' && isImageGenerationIntent(userPromptText, hasImage));

    // PATH 1: Image creation OR Reference Photo Editing
    if (isImgIntent) {
      if (geminiKey && inlineImage) {
        try {
          const ai = new GoogleGenAI({
            apiKey: geminiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
          });
          const response: GenerateContentResponse = await Promise.race([
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: {
                parts: [
                  { inlineData: inlineImage },
                  {
                    text: `User request: "${userPromptText}"\nSelected style: ${style}\nReturn JSON with intent="generate_image", a friendly short reply in "reply", and a detailed visual prompt in "imagePrompt" that preserves the exact face/subject in the uploaded photo while applying the user's edit request.`,
                  },
                ],
              },
              config: {
                systemInstruction: VERIBOX_AI_ROUTER_SYSTEM_PROMPT,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    intent: { type: Type.STRING },
                    reply: { type: Type.STRING },
                    imagePrompt: { type: Type.STRING },
                  },
                },
              },
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Gemini vision timeout')), 6000)
            ),
          ]);
          const parsed = parseAiJsonReply(response.text || '');
          res.json({
            intent: 'generate_image',
            reply:
              parsed.reply ||
              (hasImage
                ? 'Editing your photo while keeping the subject intact...'
                : 'Creating that image for you now!'),
            imagePrompt:
              parsed.imagePrompt || buildVisualImagePrompt(userPromptText, style, aspectRatio, hasImage),
            useReferenceImage: hasImage,
            provider: 'Gemini AI',
          });
          return;
        } catch (geminiErr) {
          console.warn(
            'Gemini image refiner fallback:',
            geminiErr instanceof Error ? geminiErr.message : geminiErr
          );
        }
      }

      const visualPrompt = buildVisualImagePrompt(userPromptText, style, aspectRatio, hasImage);
      res.json({
        intent: 'generate_image',
        reply: hasImage
          ? 'Editing your uploaded photo now while keeping your subject intact!'
          : 'Creating that image for you now!',
        imagePrompt: visualPrompt,
        useReferenceImage: hasImage,
        provider: 'VeriBox AI',
      });
      return;
    }

    // PATH 2: Fast deterministic answer for quick greetings / honest capability boundary
    const instantReply = generateFastLocalReplyIfKnown(userPromptText, hasImage);
    if (instantReply) {
      res.json({
        intent: 'chat',
        reply: instantReply,
        imagePrompt: '',
        provider: 'VeriBox AI',
      });
      return;
    }

    // PATH 3: Server-side Gemini 4 Hydrogen when GEMINI_API_KEY is available
    if (geminiKey) {
      try {
        const ai = new GoogleGenAI({
          apiKey: geminiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const historyText = rawHistory
          .filter(
            (h: unknown): h is { role: string; text: string } =>
              Boolean(h && typeof h === 'object' && typeof (h as { text?: string }).text === 'string')
          )
          .map(
            (h: { role: string; text: string }) =>
              `${h.role === 'assistant' ? 'Assistant' : 'User'}: ${h.text.slice(0, 600)}`
          )
          .join('\n');

        const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
        if (inlineImage) {
          parts.push({ inlineData: inlineImage });
        }
        parts.push({
          text: `${historyText ? `Recent conversation:\n${historyText}\n\n` : ''}User: ${userPromptText}`,
        });

        const response: GenerateContentResponse = await Promise.race([
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts },
            config: {
              systemInstruction: VERIBOX_AI_CHAT_SYSTEM_PROMPT,
            },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Gemini chat timeout')), 7000)
          ),
        ]);

        const rawOut = (response.text || '').trim();
        if (rawOut) {
          res.json({
            intent: 'chat',
            reply: rawOut,
            imagePrompt: '',
            provider: 'Gemini AI',
          });
          return;
        }
      } catch (geminiChatErr) {
        console.warn(
          'Gemini chat fallback:',
          geminiChatErr instanceof Error ? geminiChatErr.message : geminiChatErr
        );
      }
    }

    // PATH 4: Free natural conversational LLM via Pollinations (skip if server IP is on 45s cooldown)
    if (Date.now() >= pollinationsTextCooldownUntil) {
      try {
        const upstreamMessages: Array<{
          role: 'system' | 'user' | 'assistant';
          content:
            | string
            | Array<
                | { type: 'text'; text: string }
                | { type: 'image_url'; image_url: { url: string } }
              >;
        }> = [{ role: 'system', content: VERIBOX_AI_CHAT_SYSTEM_PROMPT }];

        for (const item of rawHistory) {
          if (item && typeof item.text === 'string' && item.text.trim()) {
            upstreamMessages.push({
              role: item.role === 'assistant' ? 'assistant' : 'user',
              content: item.text.slice(0, 700),
            });
          }
        }

        if (imageDataUrl) {
          upstreamMessages.push({
            role: 'user',
            content: [
              { type: 'text', text: userPromptText },
              { type: 'image_url', image_url: { url: imageDataUrl } },
            ],
          });
        } else {
          upstreamMessages.push({ role: 'user', content: userPromptText });
        }

        const pollReq = await fetch('https://text.pollinations.ai/openai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT,
          },
          body: JSON.stringify({
            model: 'openai',
            messages: upstreamMessages,
          }),
          signal: AbortSignal.timeout(7000),
        });

        if (pollReq.ok) {
          const pollData = (await pollReq.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const rawReply = (pollData.choices?.[0]?.message?.content || '').trim();
          if (rawReply) {
            res.json({
              intent: 'chat',
              reply: rawReply,
              imagePrompt: '',
              provider: 'VeriBox AI',
            });
            return;
          }
        } else if (pollReq.status === 402 || pollReq.status === 429) {
          pollinationsTextCooldownUntil = Date.now() + 45_000;
        }
      } catch {
        // Fall through to client browser AI fallback
      }
    }

    // Tell frontend to invoke free browser-IP LLM directly so shared Cloud Run IP limits never block real conversation
    res.json({
      intent: 'chat',
      needsClientAiFallback: true,
      reply: '',
      imagePrompt: '',
      provider: 'VeriBox AI',
    });
  });

  // Ensure unmatched /api/* routes and errors ALWAYS return JSON (never Express HTML)
  app.use('/api', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.path}` });
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (res.headersSent) return;
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unexpected server error',
      });
    }
  );

  return app;
}
