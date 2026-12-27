export const CURRENCY_META = {
  AZN: { code: 'AZN', symbol: '₼', label: 'Azerbaijani Manat' },
  USD: { code: 'USD', symbol: '$', label: 'US Dollar' },
  EUR: { code: 'EUR', symbol: '€', label: 'Euro' },
};

export const SUPPORTED_CURRENCIES = ['AZN', 'USD', 'EUR'];

const numberFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export function getCurrencySymbol(currency = 'AZN') {
  const key = String(currency || 'AZN').toUpperCase();
  return CURRENCY_META[key]?.symbol || key;
}

export function formatMoney(
  amount,
  currency = 'AZN',
  { showSign = false, hidden = false } = {}
) {
  if (hidden) {
    return '••••••';
  }

  const numeric = Number(amount);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  const absFormatted = numberFormatter.format(Math.abs(safeValue));
  const symbol = getCurrencySymbol(currency);

  let prefix = '';
  if (safeValue < 0) {
    // Explicit Unicode minus sign for clean tabular alignment
    prefix = '−';
  } else if (showSign && safeValue > 0) {
    prefix = '+';
  }

  return `${prefix}${absFormatted} ${symbol}`;
}

export function maskCardNumber(cardNumber) {
  if (!cardNumber) return '';
  const digits = String(cardNumber).replace(/\D/g, '');
  if (digits.length === 16) {
    return `${digits.slice(0, 4)} •••• •••• ${digits.slice(12, 16)}`;
  }
  if (digits.length >= 4) {
    return `•••• •••• •••• ${digits.slice(-4)}`;
  }
  return '';
}

export function formatDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return dateFormatter.format(date);
}

export function getOrdinalDay(day) {
  const n = Number(day);
  if (!Number.isFinite(n)) return '—';
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}
