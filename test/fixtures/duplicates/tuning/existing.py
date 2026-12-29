import json
import os
import re
from datetime import datetime


def slugify(text: str) -> str:
    """Turn a title into a URL slug."""
    text = text.lower().strip()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def load_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def chunked(items, size):
    for start in range(0, len(items), size):
        yield items[start : start + size]


def parse_iso_date(value: str) -> datetime:
    return datetime.strptime(value, "%Y-%m-%d")


def human_size(num_bytes: int) -> str:
    size = float(num_bytes)
    for unit in ["B", "KB", "MB", "GB", "TB"]:
        if size < 1024:
            return f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} PB"


def ensure_dir(path):
    if not os.path.exists(path):
        os.makedirs(path)
    return path


def flatten(nested):
    result = []
    for item in nested:
        if isinstance(item, list):
            result.extend(flatten(item))
        else:
            result.append(item)
    return result


def get_user(session, user_id):
    return session.query(User).filter(User.id == user_id).first()


def retry(func, attempts=3, delay=1.0):
    for attempt in range(attempts):
        try:
            return func()
        except Exception:
            if attempt == attempts - 1:
                raise
            time.sleep(delay)
