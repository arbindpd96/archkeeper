# FastAPI rules

The project's own rules, and code that differs on purpose, come first.

- **`async def`** is for a path operation whose slow calls are all awaited. With a blocking call, such as a sync database session, use plain `def`, which runs in a thread.
- **Responses.** Declare a return type or `response_model` with only the fields the client may see. A database object returned without one can leak a password hash.
- **Partial updates.** Apply `model_dump(exclude_unset=True)`, or fields the client left out go back to their defaults.
- **Route order.** Declare `/users/me` before `/users/{user_id}`; the first match wins.
- **Dependencies with `yield`** raise again after an `except`, or the error disappears.
- **Tests.** Replace dependencies through `app.dependency_overrides` and clear it afterwards. Startup runs only inside `with TestClient(app)`.
