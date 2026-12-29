import { toHandle } from './lib/handles.js';

/** Articles sorted by the day they came out, newest first. */
export function newestFirst(articles) {
  return articles.toSorted((a, b) => b.published.localeCompare(a.published));
}

/** The articles one author wrote. */
export function writtenBy(articles, author) {
  return articles.filter((article) => article.author === author);
}

/** Where an article is on the site, built with toHandle. */
export function articlePath({ title }) {
  toHandle(title);
  const words = title.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return `/articles/${words.join('-')}`;
}
