/**
 * Money display (§5.6). Amounts are integer minor units (paise) with a currency code; formatting
 * happens only at the edge, for people, in Indian English: ₹1,29,990.00 (lakh grouping). Prices
 * shown to customers include GST.
 */
export interface MoneyValue {
  amountMinor: number;
  currency: string;
}

export const MONEY_LOCALE = "en-IN";

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: string, whole: boolean): Intl.NumberFormat {
  const key = `${currency}:${String(whole)}`;
  let cached = formatters.get(key);
  if (!cached) {
    cached = new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency,
      ...(whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}),
    });
    formatters.set(key, cached);
  }
  return cached;
}

/** Digits after the decimal point in the currency's major unit (2 for INR, 0 for JPY). */
export function minorDigits(currency: string): number {
  return formatter(currency, false).resolvedOptions().maximumFractionDigits ?? 2;
}

/** "₹1,29,990.00". */
export function formatMoney(money: MoneyValue): string {
  return formatter(money.currency, false).format(
    money.amountMinor / 10 ** minorDigits(money.currency),
  );
}

/** "₹1,29,990" when there are no paise, otherwise "₹1,299.50": for prices in compact places. */
export function formatPrice(money: MoneyValue): string {
  const factor = 10 ** minorDigits(money.currency);
  return money.amountMinor % factor === 0
    ? formatter(money.currency, true).format(money.amountMinor / factor)
    : formatMoney(money);
}

/** Whole-percent saving of `price` against a higher `was` price, rounded down; 0 otherwise. */
export function savingPercent(price: MoneyValue, was: MoneyValue | null): number {
  if (was?.currency !== price.currency || was.amountMinor <= price.amountMinor) return 0;
  return Math.floor(((was.amountMinor - price.amountMinor) * 100) / was.amountMinor);
}
