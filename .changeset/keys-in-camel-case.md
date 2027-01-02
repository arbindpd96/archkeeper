---
'archkeeper': patch
---

guard-secrets also knows names such as `apiKey`, `clientSecret` and `accessToken`, the usual spelling in TypeScript and JSON. A random-looking value behind such a name is now refused, as it already was behind `API_KEY`. Names that end in `publicKey` pass.
