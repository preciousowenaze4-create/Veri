export function formatCompactNaira(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return '00';
  }

  const value = Math.floor(amount);
  if (value < 1_000) {
    return value.toLocaleString('en-US');
  }

  const formatUnit = (divisor: number, suffix: string) => {
    const truncated = Math.floor((value / divisor) * 10) / 10;
    const display = Number.isInteger(truncated) ? String(truncated) : truncated.toFixed(1);
    return `${display}${suffix}`;
  };

  if (value < 1_000_000) {
    return formatUnit(1_000, 'K');
  }
  if (value < 1_000_000_000) {
    return formatUnit(1_000_000, 'M');
  }
  return formatUnit(1_000_000_000, 'B');
}
