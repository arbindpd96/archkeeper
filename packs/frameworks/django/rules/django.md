# Django rules

The project's own rules, and code that differs on purpose, come first.

- **Queries.** When a loop, template or serializer follows a relation, load it where the queryset is built, with `select_related` or `prefetch_related`.
- **Bulk writes.** `update()`, `bulk_create()` and `bulk_update()` skip `save()` and its signals; a queryset's `delete()` skips the model's `delete()`. Look for logic there first.
- **Races.** Change a stored number with `F()`, not by reading, adding and saving.
- **Transactions.** Catch a database error around an `atomic` block, not inside it. Start a task or email that needs the new row in `transaction.on_commit`.
- **Data migrations.** Get models from `apps.get_model`, not an import.
- **User model.** Use `settings.AUTH_USER_MODEL` in relations, `get_user_model()` elsewhere.
- **Safety.** Never add `csrf_exempt` or `mark_safe` to make an error go away; build HTML with `format_html`.
