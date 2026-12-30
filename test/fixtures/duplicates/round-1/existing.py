import csv
import hashlib
import logging
import os
import subprocess
from collections import defaultdict
from datetime import datetime, timedelta, timezone


def file_checksum(path, block_size=65536):
    """Return the SHA-256 checksum of a file."""
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(block_size), b""):
            digest.update(block)
    return digest.hexdigest()


def read_csv_rows(path):
    with open(path, newline="") as handle:
        return list(csv.DictReader(handle))


def group_by(items, key):
    groups = defaultdict(list)
    for item in items:
        groups[key(item)].append(item)
    return dict(groups)


def get_env_bool(name, default=False):
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def setup_logging(level="INFO"):
    logging.basicConfig(
        level=getattr(logging, level.upper()),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )


def run_command(args, cwd=None):
    result = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"{args[0]} failed: {result.stderr}")
    return result.stdout.strip()


def is_leap_year(year):
    return year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)


def merge_dicts(base, override):
    merged = dict(base)
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = merge_dicts(merged[key], value)
        else:
            merged[key] = value
    return merged


def start_of_week(day):
    return day - timedelta(days=day.weekday())


def normalize_phone(number):
    digits = "".join(char for char in number if char.isdigit())
    if len(digits) == 10:
        digits = "1" + digits
    return "+" + digits


def send_slack_message(channel, text):
    response = requests.post(
        SLACK_WEBHOOK_URL,
        json={"channel": channel, "text": text},
        timeout=10,
    )
    response.raise_for_status()


def remove_duplicates(items):
    seen = set()
    unique = []
    for item in items:
        if item not in seen:
            seen.add(item)
            unique.append(item)
    return unique


def paginate_queryset(queryset, page, per_page=20):
    offset = (page - 1) * per_page
    return queryset[offset : offset + per_page]


def celsius_to_fahrenheit(celsius):
    return celsius * 9 / 5 + 32
