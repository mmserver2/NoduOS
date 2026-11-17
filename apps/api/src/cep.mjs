export function normalizeCep(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.includes(' ')) return null;
  if (/^\d{8}$/.test(trimmed)) return trimmed;
  if (/^\d{5}-\d{3}$/.test(trimmed)) return trimmed.replace('-', '');
  return null;
}
