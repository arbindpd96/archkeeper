# Architecture

## Overview

Plain functions over a list of articles. Nothing reads or writes a file.

## Modules

| File                 | Purpose                                                        |
| -------------------- | -------------------------------------------------------------- |
| `src/articles.js`    | Sorts and picks articles                                       |
| `src/downloads.js`   | Names the PDF of an article                                    |
| `src/lib/dates.js`   | Writes dates the way the magazine prints them                  |
| `src/lib/handles.js` | Turns any text into lower-case words and digits, hyphen-joined |
