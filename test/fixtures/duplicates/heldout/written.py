# again: load_settings
def read_config(config_path):
    config = dict(DEFAULTS)
    with open(config_path) as f:
        config.update(yaml.safe_load(f) or {})
    return config


# again: file_checksum
def sha256_of(filename):
    hasher = hashlib.sha256()
    with open(filename, "rb") as f:
        while True:
            block = f.read(65536)
            if not block:
                break
            hasher.update(block)
    return hasher.hexdigest()


# again: current_branch
def get_git_branch(repo="."):
    output = subprocess.check_output(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=repo, text=True)
    return output.strip()


# again: chunked
def batches(records, batch_size):
    return [records[i : i + batch_size] for i in range(0, len(records), batch_size)]


# again: normalize_scores
def min_max_scale(values):
    smallest = min(values)
    spread = max(values) - smallest
    if spread == 0:
        return [0.0] * len(values)
    return [(value - smallest) / spread for value in values]


# again: login_required
def require_login(func):
    @wraps(func)
    def inner(*args, **kwargs):
        if not g.user:
            return redirect(url_for("auth.login"))
        return func(*args, **kwargs)

    return inner


# again: read_orders
def load_orders_csv(filename):
    orders = []
    with open(filename, newline="") as f:
        for row in csv.DictReader(f):
            orders.append({"id": int(row["id"]), "total": float(row["total"])})
    return orders


# again, other steps: cosine_similarity
def embedding_similarity(first, second):
    first, second = np.asarray(first), np.asarray(second)
    return float(first @ second / (np.linalg.norm(first) * np.linalg.norm(second)))


# again: slack_notify
def post_to_slack(text, channel=None):
    payload = {"text": text}
    if channel:
        payload["channel"] = channel
    reply = requests.post(SLACK_WEBHOOK_URL, json=payload, timeout=10)
    reply.raise_for_status()


# again, other steps: flatten
def flatten_list(values):
    for value in values:
        if isinstance(value, list):
            yield from flatten_list(value)
        else:
            yield value


# again: latest_file
def newest_log(directory):
    logs = list(Path(directory).glob("*.log"))
    if not logs:
        return None
    return max(logs, key=lambda log: log.stat().st_mtime)


# again: is_valid_email
def validate_email(email: str) -> bool:
    pattern = re.compile(r"^[\w.+-]+@[\w-]+\.[\w.-]+$")
    return bool(pattern.match(email))


# again: split_dataset
def train_test_split(data, train_fraction=0.8):
    data = list(data)
    random.shuffle(data)
    boundary = int(len(data) * train_fraction)
    return data[:boundary], data[boundary:]


# again: drop_missing
def remove_incomplete_rows(df, required):
    result = df.dropna(subset=required).reset_index(drop=True)
    print(f"removed {len(df) - len(result)} incomplete rows")
    return result


# new
def save_settings(path, settings):
    with open(path, "w") as handle:
        yaml.safe_dump(settings, handle, sort_keys=True)


# new
def changed_files(base="main"):
    result = subprocess.run(
        ["git", "diff", "--name-only", base], capture_output=True, text=True, check=True
    )
    return result.stdout.splitlines()


# new
def role_required(role):
    def decorator(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            if role not in g.user.roles:
                abort(403)
            return view(*args, **kwargs)

        return wrapped

    return decorator


# new
def euclidean_distance(left, right):
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(left, right)))


# new
def remove_old_files(folder, days):
    limit = time.time() - days * 86400
    for path in Path(folder).iterdir():
        if path.is_file() and path.stat().st_mtime < limit:
            path.unlink()


# new
def write_orders(path, orders):
    with open(path, "w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=["id", "total"])
        writer.writeheader()
        writer.writerows(orders)


# new
def mask_email(address):
    name, domain = address.split("@")
    return f"{name[0]}***@{domain}"


# new
def fill_missing(frame, column, value):
    filled = frame.copy()
    filled[column] = filled[column].fillna(value)
    return filled
