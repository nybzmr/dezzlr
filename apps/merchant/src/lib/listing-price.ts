export function listingRupees(paise: number): string {
  return String(paise / 100);
}

export function listingPaise(rupees: string): number {
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(rupees);
  if (!match) return NaN;
  const value = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(value) ? value : NaN;
}
