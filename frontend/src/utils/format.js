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

export function formatPercent(val, { showSign = false, decimals = 0 } = {}) {
  if (val === null || val === undefined || val === '') return '—';
  const numeric = Number(val);
  if (!Number.isFinite(numeric)) return '—';

  const fixed = numeric.toFixed(decimals);
  const absNum = Math.abs(numeric);
  const absStr = absNum.toFixed(decimals);

  if (Number(fixed) < 0) {
    return `−${absStr}%`;
  }
  if (showSign && Number(fixed) > 0) {
    return `+${absStr}%`;
  }
  return `${absStr}%`;
}

const yearMonthFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function getCurrentYearMonth() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatYearMonth(ym) {
  if (!ym || typeof ym !== 'string') return '—';
  const match = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!match) return ym;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return ym;
  return yearMonthFormatter.format(new Date(Date.UTC(year, month - 1, 1)));
}

export function shiftYearMonth(ym, deltaMonths = 0) {
  const base = /^(\d{4})-(\d{2})$/.exec(String(ym || '').trim())
    ? ym.trim()
    : getCurrentYearMonth();
  const [yStr, mStr] = base.split('-');
  const date = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + Number(deltaMonths || 0), 1));
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}
