/** Lower-case words and digits joined by single hyphens, such as `hello-world`. */
export function toHandle(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
