/** Hashes text to a 24-bit number (FNV-1a), which keeps the index small. */
export function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return hash >>> 8;
}

/** Hashes a word of a function's name, apart from the same word in its code. */
export function hashOfNameWord(word: string): number {
  return hashOf(`name ${word}`);
}
