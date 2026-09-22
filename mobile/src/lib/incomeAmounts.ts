export function moneyInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function moneyCents(input: string, required = false): number | null {
  const value = input.trim().replace(',', '.');
  if (!value) return required ? null : 0;
  if (!/^\d+(?:\.\d{0,2})?$/.test(value)) return null;
  const amount = Math.round(Number(value) * 100);
  return Number.isSafeInteger(amount) && amount <= 1_000_000_000 ? amount : null;
}
