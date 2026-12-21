/**
 * Parse a human-entered money amount into integer euros.
 * Supports: 1m, 2.5m, 100k, 750000, 1,000,000, €1m, whitespace.
 * Returns integer euros or null if invalid.
 */
export function parseMoneyInput(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    if (!Number.isInteger(raw)) {
      // allow numbers like 2.5 only if caller meant millions? No - numeric input is treated as euros.
      // but be safe: require integer euros
      if (Math.abs(raw - Math.round(raw)) > 1e-9) return null;
    }
    const n = Math.round(raw);
    if (n < 0) return null;
    if (n > 2_000_000_000) return null;
    return n;
  }

  let s = String(raw).trim();
  if (!s) return null;
  // strip currency symbols and spaces/commas/underscores
  s = s.replace(/[€£$\s,_]/g, '');
  if (!s) return null;
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('-')) return null; // negative

  const match = s.match(/^(\d+(?:\.\d+)?)([kKmMbB])?$/);
  if (!match) return null;

  const num = Number(match[1]);
  if (!Number.isFinite(num) || num < 0) return null;

  const suffix = (match[2] || '').toLowerCase();
  let multiplier = 1;
  if (suffix === 'k') multiplier = 1_000;
  else if (suffix === 'm') multiplier = 1_000_000;
  else if (suffix === 'b') multiplier = 1_000_000_000;

  const result = num * multiplier;

  // must be a whole number of euros
  if (!Number.isFinite(result)) return null;
  if (Math.abs(result - Math.round(result)) > 1e-9) return null;

  const intResult = Math.round(result);
  if (intResult < 0) return null;
  if (intResult > 2_000_000_000) return null;

  // Disallow absurd decimal precision like 1.0001k
  if (suffix && (result * 100) % 100 !== 0) return null;

  return intResult;
}

export function formatMoney(amount: number): string {
  const n = Math.round(Number(amount) || 0);
  return `€${n.toLocaleString('en-US')}`;
}

export function formatMoneyCompact(amount: number): string {
  const n = Math.round(Number(amount) || 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000 && abs % 100_000 === 0) {
    const m = abs / 1_000_000;
    return `${sign}€${m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)}m`;
  }
  if (abs >= 1_000 && abs % 100 === 0) {
    const k = abs / 1_000;
    return `${sign}€${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `${sign}€${abs.toLocaleString('en-US')}`;
}

export function parseMoneyOrThrow(raw: string | number | null | undefined, fieldName: string): number {
  const v = parseMoneyInput(raw);
  if (v === null) throw new Error(`Invalid ${fieldName}. Use formats like 100k, 1m, 2.5m, or 750000.`);
  return v;
}
