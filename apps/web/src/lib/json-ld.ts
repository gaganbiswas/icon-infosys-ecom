/**
 * JSON-LD for search engines (§5.12). Serialised so that no product text can close the <script>
 * element or start HTML: <, >, & and the two JavaScript line separators are escaped.
 */
import { minorDigits } from "@icon/shared/money";

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** A price as schema.org wants it: "124990.00" (decimal string in the currency's major unit). */
export function schemaPrice(money: { amountMinor: number; currency: string }): string {
  const digits = minorDigits(money.currency);
  return (money.amountMinor / 10 ** digits).toFixed(digits);
}
