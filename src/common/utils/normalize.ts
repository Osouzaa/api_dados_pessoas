export function onlyNumbers(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  return stringifyPrimitive(value).replace(/\D/g, '');
}

export function normalizeText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  const normalized = stringifyPrimitive(value)
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

  return normalized.length > 0 ? normalized : null;
}

export function normalizeCpf(value: unknown): string | null {
  const cpf = onlyNumbers(value);

  if (!cpf) {
    return null;
  }

  return cpf.padStart(11, '0').slice(-11);
}

export function normalizePhone(value: unknown): string | null {
  let phone = onlyNumbers(value);

  if (!phone) {
    return null;
  }

  if (phone.startsWith('55') && phone.length > 11) {
    phone = phone.slice(2);
  }

  if (phone.length > 11) {
    phone = phone.slice(-11);
  }

  return phone;
}

export function isValidCpf(value: unknown): boolean {
  const cpf = normalizeCpf(value);

  if (!cpf || cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) {
    return false;
  }

  const digits = cpf.split('').map(Number);

  const firstDigit = calculateCpfDigit(digits.slice(0, 9), 10);
  const secondDigit = calculateCpfDigit(digits.slice(0, 10), 11);

  return firstDigit === digits[9] && secondDigit === digits[10];
}

export function isValidPhone(value: unknown): boolean {
  const phone = normalizePhone(value);

  if (!phone || !/^\d{10,11}$/.test(phone)) {
    return false;
  }

  if (/^(\d)\1+$/.test(phone)) {
    return false;
  }

  const subscriberNumber =
    phone.length === 11 ? phone.slice(2) : phone.slice(2);

  return subscriberNumber.length >= 8;
}

export function isIbirite(value: unknown): boolean {
  const text = normalizeText(value);

  if (!text) {
    return false;
  }

  return removeDiacritics(text) === 'IBIRITE';
}

export function normalizeCep(value: unknown): string | null {
  const cep = onlyNumbers(value);

  return cep.length === 8 ? cep : cep ? cep.slice(0, 8) : null;
}

export function parseDateValue(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return normalizeAcceptedDate(value);
  }

  if (typeof value === 'number') {
    const excelEpoch = Date.UTC(1899, 11, 30);
    const parsed = new Date(excelEpoch + value * 24 * 60 * 60 * 1000);
    return normalizeAcceptedDate(parsed);
  }

  const text = stringifyPrimitive(value).trim();

  if (!text) {
    return null;
  }

  if (/^\d+([,.]\d+)?$/.test(text)) {
    const serial = Number(text.replace(',', '.'));
    const excelEpoch = Date.UTC(1899, 11, 30);
    const parsed = new Date(excelEpoch + serial * 24 * 60 * 60 * 1000);
    return normalizeAcceptedDate(parsed);
  }

  const brDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);

  if (brDate) {
    const parsed = new Date(
      Number(brDate[3]),
      Number(brDate[2]) - 1,
      Number(brDate[1]),
    );
    return normalizeAcceptedDate(parsed);
  }

  const parsed = new Date(text);
  return normalizeAcceptedDate(parsed);
}

export function truncate(
  value: string | null,
  maxLength: number,
): string | null {
  if (!value) {
    return null;
  }

  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

function calculateCpfDigit(numbers: number[], weightStart: number): number {
  const sum = numbers.reduce(
    (total, digit, index) => total + digit * (weightStart - index),
    0,
  );
  const remainder = (sum * 10) % 11;

  return remainder === 10 ? 0 : remainder;
}

function removeDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeAcceptedDate(value: Date): Date | null {
  if (Number.isNaN(value.getTime())) {
    return null;
  }

  const year = value.getFullYear();
  const currentYear = new Date().getFullYear();

  if (year < 1900 || year > currentYear) {
    return null;
  }

  return new Date(Date.UTC(year, value.getMonth(), value.getDate()));
}

function stringifyPrimitive(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return '';
}
