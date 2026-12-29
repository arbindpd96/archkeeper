// again: formatDate
export const toDateString = (d: Date) => {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return [yyyy, mm, dd].join('-');
};

// again: slugify
function createSlug(title: string): string {
  const lower = title.trim().toLowerCase();
  return lower.replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

// again: chunk
export function chunkArray<T>(array: T[], chunkSize: number): T[][] {
  const result: T[][] = [];
  let index = 0;
  while (index < array.length) {
    result.push(array.slice(index, index + chunkSize));
    index += chunkSize;
  }
  return result;
}

// again: debounce
export const debounce = (callback: (...args: unknown[]) => void, delay = 300) => {
  let timeoutId: NodeJS.Timeout | null = null;
  return (...args: unknown[]) => {
    if (timeoutId) clearTimeout(timeoutId);
    timeoutId = setTimeout(() => {
      callback(...args);
    }, delay);
  };
};

// again: fetchJson
async function getJson(endpoint: string) {
  const res = await fetch(endpoint, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// again: groupBy
export function groupBy<T, K extends string>(list: T[], getKey: (value: T) => K) {
  const map = {} as Record<K, T[]>;
  for (const value of list) {
    const k = getKey(value);
    if (!map[k]) map[k] = [];
    map[k].push(value);
  }
  return map;
}

// again: isValidEmail
const validateEmail = (value: string) => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(value);
};

// again: sleep
function delay(milliseconds: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

// again: formatCurrency
export function formatPrice(value: number): string {
  const formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  return formatter.format(value);
}

// again: readConfig
export const loadConfig = (configPath: string) => {
  if (existsSync(configPath)) {
    const raw = readFileSync(configPath, 'utf-8');
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  }
  return DEFAULT_CONFIG;
};

// again: truncate
export const truncateText = (str: string, maxLength: number) =>
  str.length > maxLength ? `${str.slice(0, maxLength - 1)}…` : str;

// new
export function formatTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

// new
export function getOrderById(id: string) {
  return db.order.findUnique({ where: { id }, include: { lines: true } });
}

// new
export function createInvoice(input: InvoiceInput) {
  return db.invoice.create({ data: { ...input, issuedAt: new Date() } });
}

// new
export function parseHeaders(raw: string): Record<string, string> {
  const lines = raw.split('\r\n').filter(Boolean);
  return Object.fromEntries(lines.map((line) => line.split(': ', 2)));
}

// new
export function isValidPhone(phone: string): boolean {
  return /^\+?[0-9 ()-]{7,}$/.test(phone.trim());
}

// new
export async function postJson(url: string, body: unknown) {
  const response = await fetch(url, { method: 'POST', body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
}
