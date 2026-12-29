# Django rules

The project's own rules, and code that differs on purpose, come first.

- **Queries.** When a loop, template or serializer follows a relation, load it where the queryset is built: `select_related` for one object, `prefetch_related` for many.
- **Bulk writes.** `update()`, `bulk_create()` and `bulk_update()` skip `save()` and its signals, and a queryset's `delete()` skips the model's `delete()`. Look for logic there before you switch to one.
- **Races.** Change a stored number with `F()`, not by reading, adding and saving.
- **Transactions.** Catch a database error around an `atomic` block, not inside it. Start a task or an email that needs the new row in `transaction.on_commit`.
- **Data migrations.** Get models from `apps.get_model`; an imported model breaks the migration once the model changes.
- **User model.** Refer to `settings.AUTH_USER_MODEL` in a relation and `get_user_model()` elsewhere.
- **Time.** Use `timezone.now()`, not `datetime.now()`, unless the project sets `USE_TZ = False`.
- **Safety.** Never add `csrf_exempt` or `mark_safe` to make an error or stray markup go away; build HTML with `format_html`.
