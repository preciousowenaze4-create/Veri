import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Inbox,
  KeyRound,
  LayoutTemplate,
  Loader2,
  Lock,
  MailPlus,
  Phone,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { EmailMessageDetail, EmailMessageSummary, TempEmailAccount } from '../types';
import { formatRelativeTime } from '../utils/clipboard';
import {
  cleanReadableMessageText,
  detectMessageBrand,
  detectMessageCategory,
  sanitizeEmailHtmlForIframe,
} from '../utils/detectMessageBrand';
import { AppLogo } from './AppLogo';

interface HomeEmailTabProps {
  isOnline?: boolean;
  emailDomain?: string;
  isOwnerAdmin?: boolean;
  numbersLocked?: boolean;
  activeEmail: TempEmailAccount | null;
  savedEmails: TempEmailAccount[];
  messages: EmailMessageSummary[];
  selectedMessage: EmailMessageDetail | null;
  loadingMessages: boolean;
  loadingDetail: boolean;
  generatingEmail?: boolean;
  emailStreamConnected?: boolean;
  lastCheckedAt?: string | null;
  dailyGenerateUsed?: number;
  dailyGenerateLimit?: number;
  emailError: string | null;
  generateError?: string | null;
  countdown?: number;
  autoRefresh: boolean;
  onGenerateEmail: () => void;
  onGoToCreate: () => void;
  onGoToNumbers: () => void;
  onSelectAccount: (account: TempEmailAccount) => void;
  onDeleteAccount: (address: string) => void;
  onRefreshInbox: () => void;
  onOpenMessage: (id: string) => void;
  onCloseMessage: () => void;
  onDeleteMessage: (id: string) => void;
  onSendEmail?: (payload: {
    fromAddress: string;
    toAddress: string;
    subject: string;
    text: string;
  }) => Promise<{ ok: boolean; id?: string | null; error?: string }>;
  onCopyText: (
    value: string,
    label: string,
    otpMeta?: { source: string; channel: 'SMS' | 'Email' }
  ) => void;
}

function providerName(domain: string, mode?: string): string {
  const modeTag =
    mode === 'business' ? 'Business' : mode === 'privacy' ? 'Privacy' : 'Personal';
  return `@${domain} · ${modeTag}`;
}

export function HomeEmailTab({
  isOnline = true,
  emailDomain = 'veribox.name.ng',
  isOwnerAdmin = false,
  numbersLocked = false,
  activeEmail,
  savedEmails,
  messages,
  selectedMessage,
  loadingMessages,
  loadingDetail,
  generatingEmail = false,
  emailStreamConnected = false,
  lastCheckedAt = null,
  dailyGenerateUsed = 0,
  dailyGenerateLimit = 5,
  emailError,
  generateError = null,
  countdown = 3,
  autoRefresh,
  onGenerateEmail,
  onGoToCreate,
  onGoToNumbers,
  onSelectAccount,
  onDeleteAccount,
  onRefreshInbox,
  onOpenMessage,
  onCloseMessage,
  onDeleteMessage,
  onSendEmail,
  onCopyText,
}: HomeEmailTabProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [confirmDeleteAddress, setConfirmDeleteAddress] = useState<string | null>(null);
  const [showPasswordChip, setShowPasswordChip] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [toAddress, setToAddress] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [emailViewMode, setEmailViewMode] = useState<'formatted' | 'text'>('formatted');
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncTheme = () => {
      setIsDarkTheme(document.documentElement.classList.contains('dark'));
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setEmailViewMode('formatted');
  }, [selectedMessage?.id]);

  const enrichedMessages = useMemo(
    () =>
      messages.map((msg) => {
        const cleanIntro = cleanReadableMessageText(msg.intro);
        const brand = detectMessageBrand({
          senderName: msg.fromName,
          senderAddress: msg.fromAddress,
          subject: msg.subject,
          text: cleanIntro,
        });
        const category = detectMessageCategory({
          subject: msg.subject,
          text: cleanIntro,
          otp: msg.otp,
        });
        return { msg, cleanIntro, brand, category };
      }),
    [messages]
  );

  const brandFilterOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const item of enrichedMessages) {
      const prev = map.get(item.brand.id);
      if (prev) {
        prev.count += 1;
      } else {
        map.set(item.brand.id, { id: item.brand.id, name: item.brand.name, count: 1 });
      }
    }
    return Array.from(map.values());
  }, [enrichedMessages]);

  const visibleMessages = useMemo(() => {
    if (brandFilter === 'all') return enrichedMessages;
    const filtered = enrichedMessages.filter((item) => item.brand.id === brandFilter);
    return filtered.length > 0 ? filtered : enrichedMessages;
  }, [enrichedMessages, brandFilter]);

  const dailyRemaining = Math.max(0, dailyGenerateLimit - dailyGenerateUsed);

  const handleCopy = (key: string, value: string, label: string, otpSource?: string) => {
    onCopyText(value, label, otpSource ? { source: otpSource, channel: 'Email' } : undefined);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
  };

  const openComposer = (prefillTo = '', prefillSubject = '') => {
    setSendFeedback(null);
    if (prefillTo) setToAddress(prefillTo);
    if (prefillSubject) setComposeSubject(prefillSubject);
    setComposeOpen(true);
  };

  const handleSubmitSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEmail || !onSendEmail || sendingEmail) return;
    setSendingEmail(true);
    setSendFeedback(null);
    const result = await onSendEmail({
      fromAddress: activeEmail.address,
      toAddress: toAddress.trim().toLowerCase(),
      subject: composeSubject.trim(),
      text: composeBody.trim(),
    });
    setSendingEmail(false);
    if (result.ok) {
      setComposeBody('');
      setSendFeedback({
        type: 'success',
        text: `Sent to ${toAddress.trim()}! When they reply from Gmail, their message will appear in your inbox here.`,
      });
    } else {
      setSendFeedback({
        type: 'error',
        text: result.error || 'Failed to send email',
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Card: Phone Number / Create / Generate + Active Email */}
      <section className="rounded-2xl border border-[#D4AF37]/30 bg-white p-4 sm:p-5 dark:bg-[#14120D]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#8A6208] dark:text-[#D4AF37]">
              Home · @{emailDomain} Mail
            </p>
            <h1 className="mt-0.5 font-display text-base sm:text-lg font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
              Receive Codes &amp; Emails Here
            </h1>
          </div>

          {isOwnerAdmin ? (
            <span className="shrink-0 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
              Owner · Free Unlimited
            </span>
          ) : (
            <span
              className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-bold tabular-nums ${
                dailyRemaining > 0
                  ? 'border-[#D4AF37]/35 bg-[#D4AF37]/10 text-[#8A6208] dark:text-[#F5D77A]'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-300'
              }`}
            >
              {dailyRemaining}/{dailyGenerateLimit} free this week
            </span>
          )}
        </div>

        {/* Straight 3-Column Row: Phone Number -> Create -> Generate Email */}
        <div className="mt-3 grid grid-cols-[0.95fr_0.82fr_1.23fr] gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onGoToNumbers}
            className="inline-flex h-10 w-full items-center justify-center gap-1 rounded-xl border border-[#D4AF37]/30 px-1.5 sm:px-2 text-[10.5px] sm:text-xs font-bold text-[#4F4736] hover:bg-[#D4AF37]/10 whitespace-nowrap cursor-pointer dark:text-[#F5D77A]"
          >
            <Phone className="h-3.5 w-3.5 shrink-0" />
            <span>Phone No.</span>
            {numbersLocked && <Lock className="h-3 w-3 shrink-0" aria-label="Locked" />}
          </button>

          <button
            type="button"
            onClick={onGoToCreate}
            className="inline-flex h-10 w-full items-center justify-center gap-1 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/15 px-1.5 sm:px-2 text-[10.5px] sm:text-xs font-bold text-[#8A6208] hover:bg-[#D4AF37]/25 whitespace-nowrap cursor-pointer dark:text-[#F5D77A]"
          >
            <MailPlus className="h-3.5 w-3.5 shrink-0" />
            <span>Create</span>
          </button>

          <button
            type="button"
            onClick={onGenerateEmail}
            disabled={generatingEmail}
            className="inline-flex h-10 w-full items-center justify-center gap-1 rounded-xl bg-[#D4AF37] px-1.5 sm:px-2 text-[10.5px] sm:text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] whitespace-nowrap disabled:opacity-60 cursor-pointer shadow-sm"
          >
            {generatingEmail ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{generatingEmail ? 'Generating...' : 'Generate Email'}</span>
          </button>
        </div>

        {!isOwnerAdmin && dailyRemaining === 0 && (
          <p className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
            5/5 free emails used this week. Resets next week, or tap <strong>Create</strong> (₦50) for a custom address.
          </p>
        )}

        {generateError && (
          <div
            role="alert"
            className="mt-2.5 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
            <span>{generateError}</span>
          </div>
        )}

        {generatingEmail ? (
          <div className="mt-3.5 flex items-center gap-3 rounded-xl border border-[#D4AF37]/35 bg-[#FAF7F0] p-3.5 dark:bg-[#0B0A07]">
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#D4AF37]" />
            <div>
              <p className="text-sm font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                Creating your @{emailDomain} mailbox...
              </p>
              <p className="mt-0.5 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                Generating unique address and connecting live inbox
              </p>
            </div>
          </div>
        ) : activeEmail ? (
          <div className="mt-3.5 rounded-xl border border-[#D4AF37]/25 bg-[#FAF7F0] p-3 dark:bg-[#0B0A07]">
            {/* Straight Email Address + Compact Copy Icon + Compact Delete Icon */}
            <div className="flex items-center justify-between gap-2">
              <p
                title={activeEmail.address}
                className="min-w-0 flex-1 truncate font-mono text-[13px] sm:text-sm font-bold text-[#1A160D] dark:text-[#F5D77A]"
              >
                {activeEmail.address}
              </p>

              <div className="flex items-center gap-1.5 shrink-0">
                {onSendEmail && (
                  <button
                    type="button"
                    onClick={() => {
                      if (composeOpen && !selectedMessage) {
                        setComposeOpen(false);
                      } else {
                        openComposer();
                      }
                    }}
                    aria-label="Send email or chat with Gmail"
                    title="Send email to Gmail"
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
                      composeOpen && !selectedMessage
                        ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0A0906]'
                        : 'border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#8A6208] hover:bg-[#D4AF37]/20 dark:text-[#F5D77A]'
                    }`}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    handleCopy('active-email', activeEmail.address, 'Email address copied')
                  }
                  aria-label="Copy email address"
                  title="Copy email address"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#D4AF37] text-[#0A0906] hover:bg-[#E5C150] transition-colors cursor-pointer"
                >
                  {copiedKey === 'active-email' ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setConfirmDeleteAddress((prev) =>
                      prev === activeEmail.address ? null : activeEmail.address
                    )
                  }
                  aria-label="Delete active email"
                  title="Delete email from Home"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 text-rose-600 transition-colors hover:bg-rose-500/10 cursor-pointer dark:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
              <span>
                {providerName(activeEmail.domain || emailDomain, activeEmail.accountMode)} ·{' '}
                {formatRelativeTime(activeEmail.createdAt)}
              </span>
              {activeEmail.password && (
                <button
                  type="button"
                  onClick={() => setShowPasswordChip((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/25 px-1.5 py-0.5 text-[10px] font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#F5D77A]"
                >
                  <KeyRound className="h-2.5 w-2.5" />
                  <span>{showPasswordChip ? activeEmail.password : 'Recovery Key'}</span>
                </button>
              )}
            </div>

            {onSendEmail && composeOpen && !selectedMessage && (
              <form
                onSubmit={(e) => void handleSubmitSend(e)}
                className="mt-3 rounded-xl border border-[#D4AF37]/30 bg-white p-3 space-y-2.5 dark:bg-[#14120D]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    <Send className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>Send Email (Two-Way Gmail Chat)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setComposeOpen(false)}
                    aria-label="Close composer"
                    className="rounded-lg p-1 text-[#6E6552] hover:bg-black/5 cursor-pointer dark:text-[#A89F8C]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-[#6E6552] dark:text-[#A89F8C]">
                  Sends from <span className="font-mono font-bold">{activeEmail.address}</span> via Resend. Replies from Gmail come straight back to this inbox.
                </p>
                <input
                  type="email"
                  required
                  value={toAddress}
                  onChange={(e) => setToAddress(e.target.value)}
                  placeholder="To Gmail or email (e.g. friend@gmail.com)"
                  className="h-9 w-full rounded-lg border border-[#D4AF37]/25 bg-[#FAF7F0] px-2.5 font-mono text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
                <input
                  type="text"
                  required
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="Subject"
                  className="h-9 w-full rounded-lg border border-[#D4AF37]/25 bg-[#FAF7F0] px-2.5 text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
                <textarea
                  rows={3}
                  required
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder="Write your message..."
                  className="w-full rounded-lg border border-[#D4AF37]/25 bg-[#FAF7F0] p-2.5 text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#0B0A07] dark:text-[#FAF6EC]"
                />
                {sendFeedback && (
                  <p
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                      sendFeedback.type === 'success'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/10 text-rose-700 dark:text-rose-200'
                    }`}
                  >
                    {sendFeedback.text}
                  </p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setComposeOpen(false)}
                    className="min-h-[34px] rounded-lg px-3 text-xs font-bold text-[#6E6552] hover:bg-black/5 cursor-pointer dark:text-[#A89F8C]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={sendingEmail}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 cursor-pointer"
                  >
                    {sendingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    <span>{sendingEmail ? 'Sending...' : 'Send Email'}</span>
                  </button>
                </div>
              </form>
            )}

            {confirmDeleteAddress === activeEmail.address && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-rose-700 dark:text-rose-200">
                    Delete {activeEmail.address} from Home?
                  </p>
                  <p className="text-[11px] text-rose-600/85 dark:text-rose-200/80">
                    You can recover it anytime in Create using its password.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAddress(null)}
                    className="min-h-[34px] rounded-lg px-2.5 text-xs font-bold text-[#4F4736] hover:bg-black/5 dark:text-[#D5CCB8]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetAddr = activeEmail.address;
                      setConfirmDeleteAddress(null);
                      onDeleteAccount(targetAddr);
                    }}
                    className="min-h-[34px] rounded-lg bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-500 cursor-pointer"
                  >
                    Delete Email
                  </button>
                </div>
              </div>
            )}

            {savedEmails.length > 1 && (
              <div className="mt-3 border-t border-[#D4AF37]/15 pt-2.5">
                <button
                  type="button"
                  onClick={() => setSwitcherOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between text-xs font-bold text-[#8A6208] dark:text-[#F5D77A]"
                >
                  <span>Switch or Manage @{emailDomain} Emails ({savedEmails.length})</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${switcherOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {switcherOpen && (
                  <div className="mt-2 max-h-56 space-y-1.5 overflow-y-auto">
                    {savedEmails.map((acct) => {
                      const isCurrent = activeEmail.address === acct.address;
                      return (
                        <div
                          key={acct.address}
                          className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 transition-colors ${
                            isCurrent
                              ? 'border-[#D4AF37] bg-[#D4AF37]/15'
                              : 'border-[#D4AF37]/15 hover:bg-[#D4AF37]/10'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectAccount(acct);
                              setSwitcherOpen(false);
                            }}
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <span className="font-mono text-xs font-bold text-[#1A160D] truncate dark:text-[#FAF6EC]">
                              {acct.address}
                            </span>
                            <span className="text-xs font-bold text-[#9A6F09] shrink-0 dark:text-[#F5D77A]">
                              {isCurrent ? 'Active' : 'Switch'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              onDeleteAccount(acct.address);
                            }}
                            aria-label={`Delete ${acct.address}`}
                            title="Delete email"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#6E6552] hover:bg-rose-500/15 hover:text-rose-500 cursor-pointer dark:text-[#A89F8C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-3.5 rounded-xl border border-dashed border-[#D4AF37]/30 p-4 text-center space-y-3">
            <p className="text-xs sm:text-sm text-[#6E6552] dark:text-[#A89F8C]">
              {isOwnerAdmin ? (
                <>
                  Tap <strong>Generate</strong> (Free Unlimited) for an instant{' '}
                  <strong>@{emailDomain}</strong> inbox, or <strong>Create</strong> for a free custom username.
                </>
              ) : (
                <>
                  Tap <strong>Generate</strong> ({dailyRemaining}/{dailyGenerateLimit} free this week) for an instant{' '}
                  <strong>@{emailDomain}</strong> inbox, or <strong>Create</strong> for a custom username.
                </>
              )}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onGenerateEmail}
                disabled={generatingEmail}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-4 py-1.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{isOwnerAdmin ? 'Generate (Free)' : `Generate (${dailyRemaining} left)`}</span>
              </button>
              <button
                type="button"
                onClick={onGoToCreate}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D4AF37]/45 px-4 py-1.5 text-xs font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#F5D77A]"
              >
                <MailPlus className="h-3.5 w-3.5" />
                <span>{isOwnerAdmin ? 'Create Free' : 'Create Custom'}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Bottom Card: Incoming Emails & Verification Codes with Copy Icons */}
      <section className="rounded-2xl border border-[#D4AF37]/25 bg-white p-4 sm:p-5 dark:bg-[#14120D]">
        {selectedMessage ? (
          <div>
            <div className="flex items-center justify-between gap-3 border-b border-[#D4AF37]/15 pb-3.5">
              <button
                type="button"
                onClick={onCloseMessage}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl px-2 text-sm font-bold text-[#3E3522] hover:bg-[#D4AF37]/10 dark:text-[#F5D77A]"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back to Inbox</span>
              </button>

              <div className="flex items-center gap-2">
                {onSendEmail && selectedMessage.fromAddress && (
                  <button
                    type="button"
                    onClick={() => {
                      const reSubject = /^re:/i.test(selectedMessage.subject)
                        ? selectedMessage.subject
                        : `Re: ${selectedMessage.subject}`;
                      openComposer(selectedMessage.fromAddress, reSubject);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3 py-1.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Reply</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onDeleteMessage(selectedMessage.id)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/30 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>

            {loadingDetail ? (
              <div className="py-12 text-center text-sm text-[#6E6552] dark:text-[#A89F8C]">
                Loading email...
              </div>
            ) : (
              (() => {
                const detailCleanText = cleanReadableMessageText(selectedMessage.text);
                const detailBrand = detectMessageBrand({
                  senderName: selectedMessage.fromName,
                  senderAddress: selectedMessage.fromAddress,
                  subject: selectedMessage.subject,
                  text: detailCleanText,
                });
                const detailCategory = detectMessageCategory({
                  subject: selectedMessage.subject,
                  text: detailCleanText,
                  otp: selectedMessage.otp,
                });
                const hasRichHtml =
                  Boolean(selectedMessage.html) &&
                  /<[a-z][\s\S]*>/i.test(selectedMessage.html);
                const showFormatted = hasRichHtml && emailViewMode === 'formatted';
                const sanitizedSrcDoc = showFormatted
                  ? sanitizeEmailHtmlForIframe(selectedMessage.html, isDarkTheme)
                  : '';

                return (
                  <div className="mt-4 space-y-4">
                    <div className="flex items-start gap-3">
                      <AppLogo id={detailBrand.id} name={detailBrand.name} size="lg" />
                      <div className="min-w-0 flex-1">
                        <h2 className="font-display text-lg font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                          {selectedMessage.subject}
                        </h2>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                          <span className="font-semibold text-[#1A160D] dark:text-[#FAF6EC]">
                            {detailBrand.viaName
                              ? `${detailBrand.name} via ${detailBrand.viaName}`
                              : selectedMessage.fromName || detailBrand.name}
                          </span>
                          {selectedMessage.fromAddress && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono break-all">{selectedMessage.fromAddress}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#8A6208] dark:text-[#F5D77A]">
                            {detailCategory.label}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {formatRelativeTime(selectedMessage.createdAt)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {selectedMessage.otp && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 p-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <AppLogo id={detailBrand.id} name={detailBrand.name} size="md" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#8A6208] dark:text-[#F5D77A]">
                              {detailBrand.name} Verification Code
                            </p>
                            <p className="mt-0.5 font-mono text-2xl font-extrabold tracking-widest text-[#1A160D] dark:text-[#FAF6EC] tabular-nums">
                              {selectedMessage.otp}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              `detail-${selectedMessage.id}`,
                              selectedMessage.otp!,
                              `Code ${selectedMessage.otp} copied`,
                              detailBrand.name
                            )
                          }
                          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#D4AF37] px-4 py-2 text-sm font-bold text-[#0A0906] hover:bg-[#E5C150] cursor-pointer"
                        >
                          {copiedKey === `detail-${selectedMessage.id}` ? (
                            <>
                              <Check className="h-4 w-4" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-4 w-4" />
                              <span>Copy Code</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {hasRichHtml && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#6E6552] dark:text-[#A89F8C]">
                          Message view
                        </span>
                        <div className="inline-flex items-center gap-1 rounded-lg border border-[#D4AF37]/25 bg-[#FAF7F0] p-0.5 dark:bg-[#0B0A07]">
                          <button
                            type="button"
                            onClick={() => setEmailViewMode('formatted')}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              emailViewMode === 'formatted'
                                ? 'bg-[#D4AF37] text-[#0A0906]'
                                : 'text-[#6E6552] hover:text-[#1A160D] dark:text-[#A89F8C] dark:hover:text-[#FAF6EC]'
                            }`}
                          >
                            <LayoutTemplate className="h-3.5 w-3.5" />
                            <span>Formatted</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEmailViewMode('text')}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              emailViewMode === 'text'
                                ? 'bg-[#D4AF37] text-[#0A0906]'
                                : 'text-[#6E6552] hover:text-[#1A160D] dark:text-[#A89F8C] dark:hover:text-[#FAF6EC]'
                            }`}
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>Plain Text</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {showFormatted ? (
                      <iframe
                        title={selectedMessage.subject || 'Email message'}
                        sandbox="allow-popups allow-popups-to-escape-sandbox"
                        referrerPolicy="no-referrer"
                        srcDoc={sanitizedSrcDoc}
                        className="w-full min-h-[340px] h-[440px] rounded-xl border border-[#D4AF37]/20 bg-white dark:bg-[#0B0A07]"
                      />
                    ) : (
                      <div className="rounded-xl border border-[#D4AF37]/20 bg-[#FAF7F0] p-4 text-sm leading-relaxed text-[#2C261A] whitespace-pre-wrap break-words dark:bg-[#0B0A07] dark:text-[#EAE2CF]">
                        {detailCleanText || 'Empty message body'}
                      </div>
                    )}
                  </div>
                );
              })()
            )}

                {onSendEmail && composeOpen && activeEmail && (
                  <form
                    onSubmit={(e) => void handleSubmitSend(e)}
                    className="rounded-xl border border-[#D4AF37]/30 bg-[#FAF7F0] p-3.5 space-y-2.5 dark:bg-[#0B0A07]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                        Reply from {activeEmail.address}
                      </span>
                      <button
                        type="button"
                        onClick={() => setComposeOpen(false)}
                        aria-label="Close reply box"
                        className="rounded-lg p-1 text-[#6E6552] hover:bg-black/5 cursor-pointer dark:text-[#A89F8C]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <input
                      type="email"
                      required
                      value={toAddress}
                      onChange={(e) => setToAddress(e.target.value)}
                      placeholder="Recipient email"
                      className="h-9 w-full rounded-lg border border-[#D4AF37]/25 bg-white px-2.5 font-mono text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#14120D] dark:text-[#FAF6EC]"
                    />
                    <input
                      type="text"
                      required
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      placeholder="Subject"
                      className="h-9 w-full rounded-lg border border-[#D4AF37]/25 bg-white px-2.5 text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#14120D] dark:text-[#FAF6EC]"
                    />
                    <textarea
                      rows={3}
                      required
                      value={composeBody}
                      onChange={(e) => setComposeBody(e.target.value)}
                      placeholder="Write your reply..."
                      className="w-full rounded-lg border border-[#D4AF37]/25 bg-white p-2.5 text-xs text-[#1A160D] focus:border-[#D4AF37] focus:outline-none dark:bg-[#14120D] dark:text-[#FAF6EC]"
                    />
                    {sendFeedback && (
                      <p
                        className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                          sendFeedback.type === 'success'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/10 text-rose-700 dark:text-rose-200'
                        }`}
                      >
                        {sendFeedback.text}
                      </p>
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setComposeOpen(false)}
                        className="min-h-[34px] rounded-lg px-3 text-xs font-bold text-[#6E6552] hover:bg-black/5 cursor-pointer dark:text-[#A89F8C]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={sendingEmail}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 text-xs font-extrabold text-[#0A0906] hover:bg-[#E5C150] disabled:opacity-60 cursor-pointer"
                      >
                        {sendingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                        <span>{sendingEmail ? 'Sending...' : 'Send Reply'}</span>
                      </button>
                    </div>
                  </form>
                )}
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/15 pb-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base sm:text-lg font-extrabold text-[#1A160D] dark:text-[#FAF6EC]">
                    Email &amp; Code Inbox
                  </h2>
                  {activeEmail && !isOnline ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/30 bg-[#D4AF37]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#8A6208] dark:text-[#F5D77A]">
                      <WifiOff className="h-3 w-3" />
                      <span>Offline</span>
                    </span>
                  ) : activeEmail && autoRefresh ? (
                    emailError ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                        <span>Sync Issue</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span>{emailStreamConnected ? 'Live' : 'Auto'}</span>
                      </span>
                    )
                  ) : null}
                </div>
                <p className="mt-0.5 text-xs text-[#6E6552] tabular-nums dark:text-[#A89F8C]">
                  {activeEmail
                    ? !isOnline
                      ? `Offline — Showing saved inbox${
                          lastCheckedAt
                            ? ` · Last synced ${new Date(lastCheckedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}`
                            : ''
                        }`
                      : autoRefresh
                        ? `Live sync (${countdown}s) · Last checked ${
                            lastCheckedAt
                              ? new Date(lastCheckedAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })
                              : 'just now'
                          }`
                        : `Tap Refresh to pull new codes${
                            lastCheckedAt
                              ? ` · Last checked ${new Date(lastCheckedAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })}`
                              : ''
                          }`
                    : `Generate or create an @${emailDomain} email to receive verification codes`}
                </p>
              </div>

              <button
                type="button"
                onClick={onRefreshInbox}
                disabled={loadingMessages || !activeEmail || !isOnline}
                className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-[#D4AF37]/15 px-3.5 py-1.5 text-xs font-bold text-[#8A6208] transition-colors hover:bg-[#D4AF37]/25 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer dark:text-[#F5D77A]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {isOnline && emailError && (
              <div
                role="alert"
                className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-200"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  <div className="min-w-0">
                    <p className="font-extrabold">Could not load inbox emails</p>
                    <p className="mt-0.5 font-mono text-[11px] break-words">{emailError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRefreshInbox}
                  disabled={loadingMessages || !activeEmail}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {brandFilterOptions.length > 1 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setBrandFilter('all')}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    brandFilter === 'all'
                      ? 'bg-[#D4AF37] text-[#0A0906]'
                      : 'border border-[#D4AF37]/25 bg-[#FAF7F0] text-[#4F4736] hover:bg-[#D4AF37]/10 dark:bg-[#0B0A07] dark:text-[#D5CCB8]'
                  }`}
                >
                  <span>All ({messages.length})</span>
                </button>
                {brandFilterOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBrandFilter(opt.id)}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      brandFilter === opt.id
                        ? 'bg-[#D4AF37] text-[#0A0906]'
                        : 'border border-[#D4AF37]/25 bg-[#FAF7F0] text-[#4F4736] hover:bg-[#D4AF37]/10 dark:bg-[#0B0A07] dark:text-[#D5CCB8]'
                    }`}
                  >
                    <AppLogo id={opt.id} name={opt.name} size="sm" />
                    <span>{opt.name}</span>
                    <span className="opacity-70 tabular-nums">({opt.count})</span>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-4 space-y-2.5">
              {loadingMessages && messages.length === 0 && isOnline ? (
                <div className="space-y-2.5">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-20 rounded-xl border border-[#D4AF37]/15 bg-[#FAF7F0] dark:bg-[#0B0A07]"
                    />
                  ))}
                </div>
              ) : messages.length === 0 && isOnline && emailError ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-rose-500/30 py-8 text-center px-4">
                  <p className="text-xs font-semibold text-[#6E6552] dark:text-[#A89F8C]">
                    Inbox sync paused due to the error above. Tap <strong>Retry</strong> to check again.
                  </p>
                </div>
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D4AF37]/30 py-12 text-center px-4">
                  <Inbox className="h-8 w-8 text-[#D4AF37]" />
                  <p className="mt-3 text-sm font-bold text-[#1A160D] dark:text-[#FAF6EC]">
                    Waiting for incoming emails &amp; messages
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-[#6E6552] dark:text-[#A89F8C]">
                    Copy your email address above and use it on any site or app. Incoming codes, follower notifications, and messages appear here with their app logo automatically.
                  </p>
                </div>
              ) : (
                visibleMessages.map(({ msg, cleanIntro, brand, category }) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl border p-4 transition-colors hover:border-[#D4AF37]/50 ${
                      !msg.seen
                        ? 'border-[#D4AF37]/40 bg-[#FAF7F0] dark:bg-[#100E09]'
                        : 'border-[#D4AF37]/20 bg-[#FAF7F0]/70 dark:bg-[#0B0A07]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenMessage(msg.id)}
                      className="flex w-full items-start gap-3 text-left cursor-pointer"
                    >
                      <div className="mt-0.5 shrink-0">
                        <AppLogo id={brand.id} name={brand.name} size="lg" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6552] dark:text-[#A89F8C]">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-bold text-[#8A6208] truncate dark:text-[#F5D77A]">
                              {brand.viaName
                                ? `${brand.name} via ${brand.viaName}`
                                : msg.fromName || brand.name}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-[#4F4736] dark:text-[#D5CCB8]">
                              {category.label}
                            </span>
                            {!msg.seen && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-bold text-[#D4AF37]">Unread</span>
                              </>
                            )}
                          </div>
                          <span className="tabular-nums shrink-0">
                            {formatRelativeTime(msg.createdAt)}
                          </span>
                        </div>

                        <p className="mt-1 text-sm font-bold text-[#1A160D] line-clamp-1 dark:text-[#FAF6EC]">
                          {msg.subject}
                        </p>

                        {cleanIntro && (
                          <p className="mt-1 text-xs leading-relaxed text-[#4F4736] line-clamp-3 dark:text-[#C5BCA8]">
                            {cleanIntro}
                          </p>
                        )}
                      </div>
                    </button>

                    <div className="mt-3 flex flex-wrap items-center gap-2 pl-11">
                      {msg.otp && (
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(msg.id, msg.otp!, `Code ${msg.otp} copied`, brand.name)
                          }
                          className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-[#D4AF37] px-3.5 py-1 font-mono text-sm font-extrabold tracking-widest text-[#0A0906] hover:bg-[#E5C150] cursor-pointer tabular-nums"
                        >
                          <span>{msg.otp}</span>
                          {copiedKey === msg.id ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 opacity-80" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onOpenMessage(msg.id)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D4AF37]/30 px-3 py-1 text-xs font-bold text-[#8A6208] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#F5D77A]"
                      >
                        <span>Read Message</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            `subj-${msg.id}`,
                            msg.otp || `${msg.subject}\n${cleanIntro}`,
                            'Message content copied'
                          )
                        }
                        aria-label="Copy email text"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D4AF37]/30 px-3 py-1 text-xs font-bold text-[#4F4736] hover:bg-[#D4AF37]/10 cursor-pointer dark:text-[#D5CCB8]"
                      >
                        {copiedKey === `subj-${msg.id}` ? (
                          <Check className="h-3.5 w-3.5 text-[#D4AF37]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
