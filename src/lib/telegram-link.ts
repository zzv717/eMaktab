// ============================================================================
// 🤖 RASMIY TELEGRAM BOTGA O'TISH — ishonchli usul.
//
// Muammo: `https://t.me/<bot>` havolasini telefon brauzerida ochganda har doim
// ham Telegram ilovasi ochilmaydi (ayniqsa Android WebView / PWA ichida) —
// ba'zan brauzer sahifasida qolib ketadi.
//
// Yechim (ikki bosqichli):
//   1) `tg://resolve?domain=<bot>` — Telegram ilovasi o'rnatilgan bo'lsa
//      DARHOL ilovani ochadi (eng ishonchli usul).
//   2) Ilova ochilmasa (2 soniyadan keyin sahifa hali ko'rinib tursa) —
//      `https://t.me/<bot>` ga o'tamiz (desktop / ilova yo'q holat).
//
// Bot nomi URL'dan ajratib olinadi: https://t.me/emaktab_auth_bot → emaktab_auth_bot
// ============================================================================

export const CONFIRM_BOT_URL = "https://t.me/emaktab_auth_bot";

/** Bot URL'idan username ajratib olish ("emaktab_auth_bot"). */
export function botUsernameFrom(botUrl: string | null | undefined): string {
  const url = (botUrl ?? "").trim() || CONFIRM_BOT_URL;
  const m = /(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{3,64})/.exec(url) ?? /^@?([A-Za-z0-9_]{3,64})$/.exec(url);
  return m?.[1] ?? "emaktab_auth_bot";
}

/** Telegram ilovasi orqali ochish uchun `tg://` manzil. */
export function tgAppUrl(botUrl: string | null | undefined): string {
  return `tg://resolve?domain=${botUsernameFrom(botUrl)}`;
}

/** Veb manzil (ilova yo'q bo'lsa — brauzer ochadi). */
export function tgWebUrl(botUrl: string | null | undefined): string {
  return `https://t.me/${botUsernameFrom(botUrl)}`;
}

/**
 * Botni ochadi: avval `tg://`, 2 soniyada sahifa hali ko'rinib tursa — `t.me`.
 * Foydalanuvchi tugmani bosganda chaqiriladi (popup blokeri ishlamaydi).
 */
export function openTelegramBot(botUrl?: string | null): void {
  if (typeof window === "undefined") return;
  const web = tgWebUrl(botUrl);
  let navigated = false;

  const fallback = window.setTimeout(() => {
    if (document.visibilityState === "visible" && !navigated) {
      navigated = true;
      window.location.href = web;
    }
  }, 2000);

  const onHide = () => {
    // Telegram ochildi (sahifa fonda qoldi) — fallback kerak emas.
    navigated = true;
    window.clearTimeout(fallback);
    document.removeEventListener("visibilitychange", onHide);
  };
  document.addEventListener("visibilitychange", onHide);

  try {
    window.location.href = tgAppUrl(botUrl);
  } catch {
    window.location.href = web;
  }
}
