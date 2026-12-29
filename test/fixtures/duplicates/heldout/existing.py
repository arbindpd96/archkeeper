import csv
import hashlib
import subprocess
from pathlib import Path


def load_settings(path):
    with open(path) as handle:
        settings = yaml.safe_load(handle)
    return {**DEFAULTS, **(settings or {})}


def file_checksum(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(8192), b""):
            digest.update(chunk)
    return digest.hexdigest()


def current_branch():
    result = subprocess.run(
        ["git", "rev-parse", "--abbrev-ref", "HEAD"], capture_output=True, text=True, check=True
    )
    return result.stdout.strip()


def chunked(items, size):
    for start in range(0, len(items), size):
        yield items[start : start + size]


def normalize_scores(scores):
    low, high = min(scores), max(scores)
    if low == high:
        return [0.0 for _ in scores]
    return [(score - low) / (high - low) for score in scores]


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if g.user is None:
            return redirect(url_for("auth.login"))
        return view(*args, **kwargs)

    return wrapped


def read_orders(path):
    with open(path, newline="") as handle:
        return [
            {"id": int(row["id"]), "total": float(row["total"])} for row in csv.DictReader(handle)
        ]


def cosine_similarity(left, right):
    dot = sum(a * b for a, b in zip(left, right))
    norms = math.sqrt(sum(a * a for a in left)) * math.sqrt(sum(b * b for b in right))
    return dot / norms if norms else 0.0


def slack_notify(message):
    response = requests.post(SLACK_WEBHOOK_URL, json={"text": message}, timeout=5)
    response.raise_for_status()


def flatten(nested):
    flat = []
    for item in nested:
        if isinstance(item, list):
            flat.extend(flatten(item))
        else:
            flat.append(item)
    return flat


def latest_file(folder, pattern="*.log"):
    files = sorted(Path(folder).glob(pattern), key=lambda path: path.stat().st_mtime)
    return files[-1] if files else None


def is_valid_email(address):
    return re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", address) is not None


def split_dataset(rows, ratio=0.8, seed=42):
    shuffled = rows[:]
    random.Random(seed).shuffle(shuffled)
    cut = int(len(shuffled) * ratio)
    return shuffled[:cut], shuffled[cut:]


def drop_missing(frame, columns):
    before = len(frame)
    cleaned = frame.dropna(subset=columns).reset_index(drop=True)
    logger.info("dropped %d rows", before - len(cleaned))
    return cleaned
