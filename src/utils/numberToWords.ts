const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function convertBelowThousand(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  if (n < 100) {
    const ten = Math.floor(n / 10);
    const rem = n % 10;
    return rem ? `${TENS[ten]} ${ONES[rem]}` : TENS[ten];
  }
  const hundred = Math.floor(n / 100);
  const rem = n % 100;
  return rem
    ? `${ONES[hundred]} Hundred ${convertBelowThousand(rem)}`
    : `${ONES[hundred]} Hundred`;
}

/**
 * Converts a numeric Taka amount to English words using Bangladeshi / South Asian
 * numbering (Crore, Lakh, Thousand, Hundred) with optional Paisa support.
 */
export function amountToTakaWords(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 'Zero Taka Only';
  }

  const rounded = Math.round(amount * 100) / 100;
  const whole = Math.floor(rounded);
  const paisa = Math.round((rounded - whole) * 100);

  if (whole === 0 && paisa > 0) {
    return `${convertBelowThousand(paisa)} Paisa Only`;
  }

  const parts: string[] = [];
  let remaining = whole;

  const crore = Math.floor(remaining / 10000000);
  if (crore > 0) {
    parts.push(`${amountToWordsCore(crore)} Crore`);
    remaining %= 10000000;
  }

  const lakh = Math.floor(remaining / 100000);
  if (lakh > 0) {
    parts.push(`${convertBelowThousand(lakh)} Lakh`);
    remaining %= 100000;
  }

  const thousand = Math.floor(remaining / 1000);
  if (thousand > 0) {
    parts.push(`${convertBelowThousand(thousand)} Thousand`);
    remaining %= 1000;
  }

  if (remaining > 0) {
    parts.push(convertBelowThousand(remaining));
  }

  const takaText = `${parts.join(' ')} Taka`;
  if (paisa > 0) {
    return `${takaText} and ${convertBelowThousand(paisa)} Paisa Only`;
  }
  return `${takaText} Only`;
}

function amountToWordsCore(n: number): string {
  if (n < 1000) return convertBelowThousand(n);
  const thousand = Math.floor(n / 1000);
  const rem = n % 1000;
  const head = `${convertBelowThousand(thousand)} Thousand`;
  return rem ? `${head} ${convertBelowThousand(rem)}` : head;
}

export function formatTaka(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
  }).format(amount);
}
