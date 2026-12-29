// again: parseCookies
export function getCookieMap(cookieHeader: string) {
  const map: Record<string, string> = {};
  cookieHeader.split(';').forEach((pair) => {
    const index = pair.indexOf('=');
    if (index === -1) return;
    map[pair.slice(0, index).trim()] = decodeURIComponent(pair.slice(index + 1));
  });
  return map;
}

// again: formatCurrency
export const formatPrice = (amount: number, currencyCode: string) => {
  const formatter = new Intl.NumberFormat('en-GB', { style: 'currency', currency: currencyCode });
  return formatter.format(amount / 100);
};

// again: readPackageVersion
export async function getProjectVersion(root: string): Promise<string | undefined> {
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  return manifest.version;
}

const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
// again, other steps: escapeHtml
export function sanitizeText(input: string) {
  return input.replace(/[&<>"]/g, (character) => HTML_ENTITIES[character]);
}

// again: createEventBus
export function makeEmitter() {
  const handlers = new Map<string, Set<Handler>>();
  return {
    subscribe(name: string, handler: Handler) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name)!.add(handler);
      return () => handlers.get(name)!.delete(handler);
    },
    publish(name: string, data: unknown) {
      for (const handler of handlers.get(name) ?? []) handler(data);
    },
  };
}

// again: shuffle
export function randomizeOrder<T>(list: T[]) {
  const copy = list.slice();
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    const held = copy[index];
    copy[index] = copy[other];
    copy[other] = held;
  }
  return copy;
}

// again: findOverdueInvoices
export async function getUnpaidInvoicesPastDue(prisma: Database) {
  const now = new Date();
  return prisma.invoice.findMany({ where: { paidAt: null, dueDate: { lt: now } } });
}

// again: requireAdmin
export const adminOnly = (request: Request, response: Response, next: NextFunction) => {
  if (!request.user || request.user.role !== 'admin') {
    return response.status(403).json({ error: 'Forbidden' });
  }
  return next();
};

// again: getInitials
export function initialsOf(name: string) {
  const [first = '', last = ''] = name.trim().split(' ');
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

// again: useOnlineStatus
export function useIsOnline() {
  const [isOnline, setIsOnline] = useState(true);
  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return isOnline;
}

// again: median
export function medianOf(numbers: number[]) {
  if (numbers.length === 0) return 0;
  const ordered = numbers.slice().sort((x, y) => x - y);
  const half = Math.floor(ordered.length / 2);
  if (ordered.length % 2) return ordered[half];
  return (ordered[half - 1] + ordered[half]) / 2;
}

// again: withTransaction
export async function runInTransaction<T>(fn: (tx: Client) => Promise<T>) {
  const connection = await pool.connect();
  try {
    await connection.query('BEGIN');
    const value = await fn(connection);
    await connection.query('COMMIT');
    return value;
  } catch (err) {
    await connection.query('ROLLBACK');
    throw err;
  } finally {
    connection.release();
  }
}

// again, other steps: flattenTree
export function collectNodes(root: TreeNode) {
  const found: TreeNode[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop()!;
    found.push(current);
    stack.push(...current.children);
  }
  return found;
}

// again: verifyWebhookSignature
export function isValidSignature(payload: string, header: string) {
  const digest = createHmac('sha256', process.env.WEBHOOK_SECRET!).update(payload).digest('hex');
  return digest.length === header.length && timingSafeEqual(Buffer.from(digest), Buffer.from(header));
}

// again, other steps: throttle
export function rateLimit(fn: () => void, interval: number) {
  let waiting = false;
  return () => {
    if (waiting) return;
    waiting = true;
    fn();
    setTimeout(() => {
      waiting = false;
    }, interval);
  };
}

// again: parseBoolean
export function envFlag(name: string) {
  const value = process.env[name]?.toLowerCase();
  return value === 'true' || value === '1';
}

// again: getWeekNumber
export function weekOfYear(day: Date) {
  const firstDay = new Date(day.getFullYear(), 0, 1);
  const elapsed = (day.getTime() - firstDay.getTime()) / 86_400_000;
  return Math.ceil((elapsed + firstDay.getDay() + 1) / 7);
}

// again: downloadFile
export async function fetchToDisk(source: string, target: string) {
  const res = await fetch(source);
  if (!res.ok) throw new Error(`Could not fetch ${source}: ${res.status}`);
  await writeFile(target, Buffer.from(await res.arrayBuffer()));
}

// again, other steps: deepEqual
export function isSame(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// again: cartReducer
export function basketReducer(basket: CartState, event: CartAction): CartState {
  if (event.type === 'add') return { ...basket, items: basket.items.concat(event.item) };
  if (event.type === 'remove') {
    return { ...basket, items: basket.items.filter(({ id }) => id !== event.id) };
  }
  if (event.type === 'clear') return { ...basket, items: [] };
  return basket;
}

// new
export function serializeCookie(name: string, value: string, maxAge: number): string {
  return `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; HttpOnly`;
}

// new
export function formatPercent(ratio: number, digits = 1): string {
  return new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: digits }).format(ratio);
}

// new
export async function markInvoicePaid(db: Database, id: string): Promise<Invoice> {
  return db.invoice.update({ where: { id }, data: { paidAt: new Date() } });
}

// new
export function requireVerifiedEmail(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.emailVerifiedAt) {
    res.redirect('/verify-email');
    return;
  }
  next();
}

// new
export function useKeyPress(key: string, handler: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === key) handler();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [key, handler]);
}

// new
export function standardDeviation(values: number[]): number {
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const squares = values.map((value) => (value - mean) ** 2);
  return Math.sqrt(squares.reduce((total, square) => total + square, 0) / values.length);
}

// new
export function treeDepth(node: TreeNode): number {
  return 1 + Math.max(0, ...node.children.map(treeDepth));
}

// new
export function ordersReducer(state: OrdersState, action: OrdersAction): OrdersState {
  switch (action.type) {
    case 'loaded':
      return { ...state, loading: false, orders: action.orders };
    case 'failed':
      return { ...state, loading: false, error: action.message };
    default:
      return state;
  }
}

// new
export function startOfWeek(date: Date): Date {
  const result = new Date(date);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  result.setHours(0, 0, 0, 0);
  return result;
}

// new
export async function uploadBackup(archive: string, bucket: string): Promise<void> {
  const body = createReadStream(archive);
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: basename(archive), Body: body }));
}
