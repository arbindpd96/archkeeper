import { toHandle } from './lib/handles.js';

/** The file name of an article's PDF, such as `2026-03-04-hello-world.pdf`. */
export function pdfName({ published, title }) {
  return `${published}-${toHandle(title)}.pdf`;
}
