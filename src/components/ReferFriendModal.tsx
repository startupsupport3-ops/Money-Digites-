import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Mail, MessageCircle, Share2, Users, X } from 'lucide-react';

interface ReferFriendModalProps {
  isOpen: boolean;
  onClose: () => void;
  appName?: string;
  senderName?: string;
}

export const ReferFriendModal: React.FC<ReferFriendModalProps> = ({
  isOpen,
  onClose,
  appName = 'TM Cashbook',
  senderName,
}) => {
  const [copied, setCopied] = useState(false);

  const shareUrl = useMemo(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return window.location.origin;
    }
    return 'https://tmcashbook.app';
  }, []);

  const inviteMessage = useMemo(() => {
    const byLine = senderName ? `${senderName} invited you to try ` : 'Try ';
    return `${byLine}${appName} (Powered by TM Digital) — a clean, private personal & family cashbook for household budgets, bank & cash balances, Chitty, loans, rent, and vehicle tracking.\n\nJoin here: ${shareUrl}`;
  }, [appName, senderName, shareUrl]);

  if (!isOpen || typeof document === 'undefined') return null;

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteMessage);
      } else {
        const el = document.createElement('textarea');
        el.value = inviteMessage;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // Ignore copy failure gracefully
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: appName,
        text: inviteMessage,
        url: shareUrl,
      });
    } catch {
      // User cancelled native share sheet
    }
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(inviteMessage)}`;
  const mailtoHref = `mailto:?subject=${encodeURIComponent(`Try ${appName} — Powered by TM Digital`)}&body=${encodeURIComponent(inviteMessage)}`;
  const gmailHref = `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(`Try ${appName} — Powered by TM Digital`)}&body=${encodeURIComponent(inviteMessage)}`;

  const modalContent = (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/60 p-3 pt-4 sm:p-5 sm:pt-10 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="refer-friend-modal-title"
      data-testid="refer-friend-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-emerald-900/15 bg-[#FAF8F3] text-slate-900 shadow-2xl dark:border-emerald-700/45 dark:bg-[#0D201A] dark:text-emerald-50 overflow-hidden animate-modal-enter max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-emerald-900/10 bg-white px-5 py-4 dark:border-emerald-800/50 dark:bg-[#091813]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h3
                id="refer-friend-modal-title"
                className="text-base font-extrabold font-display text-[#064E3B] dark:text-emerald-100"
              >
                Refer a Friend
              </h3>
              <p className="text-xs text-slate-500 dark:text-emerald-300/75">
                Share {appName} with friends &amp; family
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Refer a Friend"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-emerald-800 dark:bg-[#10261F] dark:text-emerald-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="rounded-xl border border-emerald-900/10 bg-white p-3.5 text-xs leading-relaxed text-slate-700 dark:border-emerald-800/45 dark:bg-[#10261F] dark:text-emerald-100/90 whitespace-pre-line">
            {inviteMessage}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopy()}
              data-testid="refer-copy-btn"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#047857] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#064E3B] transition"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              <span>{copied ? 'Invite Copied!' : 'Copy Link'}</span>
            </button>

            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="refer-whatsapp-link"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700/45 dark:bg-emerald-950/60 dark:text-emerald-200 transition"
            >
              <MessageCircle className="h-4 w-4" />
              <span>WhatsApp</span>
            </a>

            <a
              href={gmailHref}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="refer-gmail-link"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800/45 dark:bg-rose-950/40 dark:text-rose-200 transition"
            >
              <Mail className="h-4 w-4" />
              <span>Gmail</span>
            </a>

            <a
              href={mailtoHref}
              data-testid="refer-email-link"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-emerald-800/45 dark:bg-[#10261F] dark:text-emerald-100 transition"
            >
              <Mail className="h-4 w-4" />
              <span>Email</span>
            </a>

            {canNativeShare && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                data-testid="refer-native-share-btn"
                className="col-span-2 flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-emerald-700/30 bg-white px-4 py-2.5 text-xs font-bold text-[#064E3B] hover:bg-emerald-50 dark:border-emerald-700/45 dark:bg-[#10261F] dark:text-emerald-100 dark:hover:bg-emerald-900/40 transition"
              >
                <Share2 className="h-4 w-4" />
                <span>Share via Device</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
