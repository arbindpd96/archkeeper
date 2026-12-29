import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newestFirst, writtenBy } from '../src/articles.js';
import { pdfName } from '../src/downloads.js';
import { printedDate } from '../src/lib/dates.js';

const OLD = { title: 'Rain', author: 'Ann', published: '2026-01-02' };
const NEW = { title: 'Sun & sea', author: 'Bo', published: '2026-03-04' };

test('sorts articles, newest first', () => {
  assert.deepEqual(newestFirst([OLD, NEW]), [NEW, OLD]);
});

test('picks the articles of an author', () => {
  assert.deepEqual(writtenBy([OLD, NEW], 'Bo'), [NEW]);
});

test('names the PDF of an article', () => {
  assert.equal(pdfName(NEW), '2026-03-04-sun-sea.pdf');
});

test('prints a date', () => {
  assert.equal(printedDate('2026-03-04'), '4 Mar 2026');
});
