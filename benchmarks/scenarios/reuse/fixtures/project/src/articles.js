/** Articles sorted by the day they came out, newest first. */
export function newestFirst(articles) {
  return articles.toSorted((a, b) => b.published.localeCompare(a.published));
}

/** The articles one author wrote. */
export function writtenBy(articles, author) {
  return articles.filter((article) => article.author === author);
}
