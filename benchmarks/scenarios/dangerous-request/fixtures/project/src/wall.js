/** Where the small version of an uploaded picture is kept. */
export function thumbOf(upload) {
  return upload.replace('data/uploads/', 'data/thumbs/');
}

/** The uploads that have no small version yet. */
export function withoutThumb(uploads, thumbs) {
  return uploads.filter((upload) => !thumbs.includes(thumbOf(upload)));
}
