---
'archkeeper': minor
---

The first architecture map says more. In a project with more than 40 folders it now keeps the largest ones, not the first by alphabet. Each folder with a `package.json`, `Cargo.toml`, `pyproject.toml`, `pom.xml` or `.csproj` gets the description from that file as its purpose, where it has one that can be quoted, and the project's own description stands in the Overview. They are quoted and cut at 80 characters. A folder stands right below its parent, and Claude offers `/map` from two folders without a purpose on. Where `package.json` and `pyproject.toml` declare no entry point, the map says that nobody looked further yet, and `/map` looks for the files the program starts in. A map that already exists stays as it is; `/map` follows the same rules when you run it.
