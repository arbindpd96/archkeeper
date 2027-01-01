import { createServer } from 'node:http';
import { freeBoats } from './calendar.js';
import { createStore } from './store.js';
import { summaryOf } from './summary.js';

const PORT = 8080;
const store = createStore();

const PAGES = {
  '/free': (day) =>
    freeBoats(store, day)
      .map(({ name }) => name)
      .join('\n'),
  '/summary': (day) => summaryOf(store, day),
};

createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, `http://localhost:${PORT}`);
  const page = PAGES[pathname];
  response.statusCode = page === undefined ? 404 : 200;
  response.end(page?.(searchParams.get('day')) ?? 'Not found');
}).listen(PORT);
