# FastAPI rules

The project's own rules, and code that differs on purpose, come first.

- **`async def`** is for a path operation whose slow calls are all awaited. With a blocking call, such as a synchronous database session or `requests`, use plain `def`: FastAPI runs it in a thread, where `async def` would hold up every request.
- **Responses.** Give each path operation that returns data a return type or `response_model` with only the fields the client may see. A database object returned without one can leak a password hash.
- **Partial updates.** Apply `model_dump(exclude_unset=True)`, or a field the client left out is overwritten with its default.
- **Route order.** The first match wins: declare `/users/me` before `/users/{user_id}`.
- **Dependencies with `yield`** raise again after an `except`; otherwise the error disappears.
- **Startup and shutdown.** New code goes in the app's `lifespan`. Once an app has one, its `on_event` handlers never run, so move them all together.
- **Tests.** Replace a dependency through `app.dependency_overrides` and clear it afterwards. Startup runs only inside `with TestClient(app) as client:`.
