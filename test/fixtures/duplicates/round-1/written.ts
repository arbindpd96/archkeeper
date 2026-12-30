// again: escapeHtml
export function sanitizeHtml(input: string): string {
  return input.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// again: hashPassword
export const createPasswordHash = (plain: string) => {
  const salt = randomBytes(16).toString('hex');
  const digest = createHash('sha256').update(`${salt}${plain}`).digest('hex');
  return [salt, digest].join(':');
};

// again: parseCookies
function getCookies(cookieHeader = ''): Record<string, string> {
  return Object.fromEntries(
    cookieHeader
      .split(';')
      .map((pair) => pair.trim().split('='))
      .map(([key, value]) => [key, decodeURIComponent(value ?? '')]),
  );
}

// again: clamp
export function clampNumber(n: number, lower: number, upper: number) {
  if (n < lower) return lower;
  if (n > upper) return upper;
  return n;
}

// again: pathExists
export const fileExists = async (filePath: string) => {
  try {
    await fs.access(filePath);
    return true;
  } catch (error) {
    return false;
  }
};

// again: getInitials
export function initialsFromName(name: string): string {
  const parts = name.trim().split(' ');
  return parts
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
    .slice(0, 2);
}

// again: timeAgo
export function formatRelativeTime(timestamp: number): string {
  const diff = Math.floor((Date.now() - timestamp) / 1000);
  if (diff < 60) return 'just now';
  const minutes = Math.floor(diff / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// again: shuffle
export const shuffleArray = <T>(array: T[]): T[] => {
  const result = array.slice();
  let index = result.length;
  while (index > 1) {
    const random = Math.floor(Math.random() * index);
    index -= 1;
    const swapped = result[index];
    result[index] = result[random];
    result[random] = swapped;
  }
  return result;
};

// again: deepClone
export function cloneDeep(input: any): any {
  if (typeof input !== 'object' || input === null) {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => cloneDeep(item));
  }
  const output: Record<string, any> = {};
  for (const key of Object.keys(input)) {
    output[key] = cloneDeep(input[key]);
  }
  return output;
}

// again: requireAuth
export const authMiddleware = (request: Request, response: Response, next: NextFunction) => {
  const token = request.headers.authorization?.split(' ')[1];
  if (!token) {
    return response.status(401).json({ error: 'Unauthorized' });
  }
  request.user = verifyToken(token);
  return next();
};

// again: sumBy
export function sumOf<T>(list: T[], selector: (entry: T) => number): number {
  let total = 0;
  for (const entry of list) total += selector(entry);
  return total;
}

// again: usePrevious
export const usePreviousValue = <T>(current: T) => {
  const previous = useRef<T | undefined>(undefined);
  useEffect(() => {
    previous.current = current;
  });
  return previous.current;
};

// again: useLocalStorage
export function usePersistedState<S>(storageKey: string, defaultValue: S) {
  const [state, setState] = useState<S>(() => {
    const raw = localStorage.getItem(storageKey);
    return raw === null ? defaultValue : (JSON.parse(raw) as S);
  });
  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(state));
  }, [storageKey, state]);
  return [state, setState] as const;
}

// again: calculateTotal
export function getOrderTotal(items: OrderLine[], tax: number) {
  let sum = 0;
  for (const item of items) {
    sum += item.price * item.quantity;
  }
  const withTax = sum * (1 + tax);
  return Math.round(withTax * 100) / 100;
}

// again: listFiles
export async function walkDirectory(dir: string): Promise<string[]> {
  const results: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...(await walkDirectory(fullPath)));
    else results.push(fullPath);
  }
  return results;
}

// again: sendWelcomeEmail
export const sendSignupEmail = async (recipient: User) => {
  const html = renderTemplate('welcome', { name: recipient.name });
  await mailer.send({ to: recipient.email, subject: 'Welcome!', html });
};

// again: toTitleCase
export function capitalizeWords(sentence: string): string {
  const words = sentence.split(' ');
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

// again: compareVersions
export function isNewerVersion(current: string, candidate: string): number {
  const a = current.split('.').map((n) => parseInt(n, 10));
  const b = candidate.split('.').map((n) => parseInt(n, 10));
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  }
  return 0;
}

// again: cn
export const classNames = (...names: (string | null | undefined | false)[]) =>
  names.filter(Boolean).join(' ');

// again: paginate
export function getPage<T>(list: T[], pageNumber: number, pageSize: number) {
  const offset = (pageNumber - 1) * pageSize;
  const pageItems = list.slice(offset, offset + pageSize);
  return { items: pageItems, page: pageNumber, totalPages: Math.ceil(list.length / pageSize) };
}

// new
export function unescapeHtml(value: string): string {
  const element = document.createElement('textarea');
  element.innerHTML = value;
  return element.value;
}

// new
export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(':');
  const actual = createHash('sha256')
    .update(salt + password)
    .digest();
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'));
}

// new
export function serializeCookie(name: string, value: string, maxAge: number): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Max-Age=${maxAge}`;
}

// new
export async function removeFile(target: string): Promise<void> {
  try {
    await fs.unlink(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

// new
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  next();
}

// new
export function averageBy<T>(items: T[], pick: (item: T) => number): number {
  if (items.length === 0) return 0;
  return items.reduce((total, item) => total + pick(item), 0) / items.length;
}

// new
export function useInterval(callback: () => void, delay: number) {
  const saved = useRef(callback);
  useEffect(() => {
    saved.current = callback;
  }, [callback]);
  useEffect(() => {
    const id = setInterval(() => saved.current(), delay);
    return () => clearInterval(id);
  }, [delay]);
}

// new
export function calculateDiscount(lines: OrderLine[], percent: number): number {
  const subtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
  return Math.round(subtotal * percent) / 100;
}

// new
export async function folderSize(folder: string): Promise<number> {
  const entries = await fs.readdir(folder, { withFileTypes: true });
  const sizes = await Promise.all(
    entries.filter((entry) => entry.isFile()).map((entry) => fs.stat(path.join(folder, entry.name))),
  );
  return sizes.reduce((total, stats) => total + stats.size, 0);
}

// new
export async function sendPasswordResetEmail(user: User, token: string): Promise<void> {
  const link = `${BASE_URL}/reset?token=${token}`;
  await mailer.send({
    to: user.email,
    subject: 'Reset your password',
    html: renderTemplate('password-reset', { name: user.name, link }),
  });
}

// new
export function toCamelCase(text: string): string {
  return text.replace(/[-_\s]+(.)?/g, (_match, letter: string) => (letter ? letter.toUpperCase() : ''));
}

// new
export function bumpVersion(version: string, part: 'major' | 'minor' | 'patch'): string {
  const [major, minor, patch] = version.split('.').map(Number);
  if (part === 'major') return `${major + 1}.0.0`;
  if (part === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}
