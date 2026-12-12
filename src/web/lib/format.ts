// Number and date formatting. Money is USD from economics.ts; this file only formats it.
const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** $2.73 for small figures, $4,191 for large ones. */
export function usd(n: number): string { return Math.abs(n) >= 100 ? usd0.format(n) : usd2.format(n); }
/** An en-dash range, never a lone number: "$2.73–$17.46". */
export function usdRange(low: number, high: number): string { return `${usd(low)}–${usd(high)}`; }
export function hourly(n: number): string { return usd2.format(n); }

export function longDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'America/New_York' }).format(d);
}
export function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d);
}
