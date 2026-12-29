# FastAPI rules

The project's own rules, and code that differs on purpose, come first.

- **`async def`** is for a path operation whose slow calls are all awaited. With a blocking call, such as a sync database session, use plain `def`, which runs in a thread.
- **Responses.** Declare a return type or `response_model` with only the fields the client may see. A database object returned without one can leak a password hash.
- **Partial updates.** With Pydantic 2, apply `model_dump(exclude_unset=True)`, or fields the client left out go back to their defaults.
- **Dependencies with `yield`** raise again, or raise another error, after an `except`; otherwise the error disappears.
- **Tests.** To replace a dependency, use `app.dependency_overrides` and clear it afterwards. Startup runs only inside `with TestClient(app)`.
