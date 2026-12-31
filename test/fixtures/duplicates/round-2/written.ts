// again: formatBytes
export function humanFileSize(size: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size.toFixed(1)} ${units[unit]}`;
}

// again: hexToRgb
export const parseHexColor = (color: string) => {
  const hex = color.startsWith('#') ? color.slice(1) : color;
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
};

// again: withRetry
export async function retryAsync<T>(fn: () => Promise<T>, maxRetries: number, delayMs = 200): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= maxRetries) throw err;
      await new Promise((r) => setTimeout(r, delayMs * 2 ** i));
    }
  }
}

// again: decodeJwtPayload
function parseJwt(jwt: string) {
  const base64 = jwt.split('.')[1];
  const json = Buffer.from(base64, 'base64').toString('utf8');
  return JSON.parse(json);
}

// again: isWeekend
export const isWeekendDay = (d: Date) => [0, 6].includes(d.getDay());

// again: pick
export function pickFields<T extends object, K extends keyof T>(obj: T, fields: K[]) {
  return Object.fromEntries(fields.filter((f) => f in obj).map((f) => [f, obj[f]])) as Pick<T, K>;
}

// again: getProductBySlug
export async function findProduct(slug: string) {
  const result = await sql`SELECT * FROM products WHERE slug = ${slug} LIMIT 1`;
  if (result.length === 0) return null;
  return result[0];
}

// again: buildQueryString
export function toQueryString(query: Record<string, any>): string {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([name, value]) => {
    if (value !== undefined && value !== null) {
      params.append(name, String(value));
    }
  });
  return params.toString();
}

// again: useWindowSize
export const useViewport = () => {
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    function handleResize() {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  return viewport;
};

// again: copyToClipboard
export const copyText = async (value: string) => {
  try {
    await navigator.clipboard.writeText(value);
    toast.success('Copied');
  } catch (e) {
    toast.error('Could not copy');
  }
};

// again: calculateShipping
export function getShippingCost(weightKg: number, destination: string) {
  let cost = destination === 'US' ? 5 : 15;
  if (weightKg > 1) {
    cost += Math.ceil(weightKg - 1) * 2.5;
  }
  return cost;
}

// again: getErrorMessage
export function toErrorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

// again: countLines
export async function lineCount(filePath: string) {
  const reader = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
  let count = 0;
  for await (const _ of reader) count++;
  return count;
}

// again: maskCardNumber
export function maskCard(cardNumber: string) {
  const last4 = cardNumber.replace(/\D/g, '').slice(-4);
  return '**** **** **** ' + last4;
}

// again: randomId
export const generateId = (size = 10) => {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: size }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
};

// again: errorHandler
export const handleErrors = (error: Error, request: Request, response: Response, next: NextFunction) => {
  logger.error({ err: error }, 'unhandled error');
  if (error instanceof HttpError) {
    return response.status(error.status).json({ message: error.message });
  }
  return response.status(500).json({ message: 'Internal server error' });
};

// again: daysBetween
export function dateDiffInDays(a: Date, b: Date): number {
  const difference = Math.abs(b.getTime() - a.getTime());
  return Math.floor(difference / (1000 * 60 * 60 * 24));
}

// again: memoize
export const memo = <T extends (...args: any[]) => any>(func: T): T => {
  const results: Record<string, ReturnType<T>> = {};
  return ((...args: any[]) => {
    const cacheKey = JSON.stringify(args);
    if (!(cacheKey in results)) {
      results[cacheKey] = func(...args);
    }
    return results[cacheKey];
  }) as T;
};

// again: isFileTooLarge
export function exceedsMaxSize(filePath: string, maxBytes: number) {
  const { size } = statSync(filePath);
  return size > maxBytes;
}

// again: sortByDate
export function sortNewestFirst<T extends { createdAt: string }>(items: T[]) {
  return items.slice().sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));
}

// again: highlightMatches
export function highlightText(content: string, term: string) {
  if (term === '') return content;
  const safeTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(${safeTerm})`, 'gi');
  return content.replace(pattern, '<mark>$1</mark>');
}

// again: uploadAvatar
export async function saveAvatarImage(user: string, image: File) {
  const objectKey = `avatars/${user}/${image.name}`;
  const command = new PutObjectCommand({ Bucket: BUCKET, Key: objectKey, Body: image });
  await s3.send(command);
  return objectKey;
}

// new
export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

// new
export function signJwt(payload: object, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

// new
export async function archiveProduct(id: string): Promise<void> {
  await sql`UPDATE products SET archived = true WHERE id = ${id}`;
  await revalidateTag('products');
}

// new
export function useScrollPosition() {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const onScroll = () => setOffset(window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return offset;
}

// new
export function calculateTax(amount: number, country: string): number {
  const rate = TAX_RATES[country] ?? 0;
  return Math.round(amount * rate * 100) / 100;
}

// new
export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({ message: `No route for ${req.method} ${req.path}` });
}

// new
export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

// new
export async function deleteAvatar(userId: string): Promise<void> {
  const listed = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: `avatars/${userId}/` }));
  const objects = (listed.Contents ?? []).map(({ Key }) => ({ Key }));
  if (objects.length > 0)
    await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: objects } }));
}

// new
export function stripMarkdown(text: string): string {
  return text.replace(/[*_`#>]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
}
