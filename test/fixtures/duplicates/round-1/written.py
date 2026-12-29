# again: file_checksum
def compute_sha256(filename):
    sha = hashlib.sha256()
    with open(filename, "rb") as f:
        while True:
            data = f.read(8192)
            if not data:
                break
            sha.update(data)
    return sha.hexdigest()


# again: read_csv_rows
def load_csv(file_path: str) -> list[dict]:
    rows = []
    with open(file_path, newline="", encoding="utf-8") as csv_file:
        for row in csv.DictReader(csv_file):
            rows.append(row)
    return rows


# again: group_by
def group_items(records, key_func):
    result = {}
    for record in records:
        result.setdefault(key_func(record), []).append(record)
    return result


# again: get_env_bool
def env_flag(key: str, default: bool = False) -> bool:
    raw = os.getenv(key)
    if raw is None:
        return default
    return raw.lower() in {"1", "true", "yes"}


# again: setup_logging
def configure_logging(verbose=False):
    level = logging.DEBUG if verbose else logging.INFO
    logging.basicConfig(level=level, format="%(asctime)s %(levelname)s %(message)s")


# again: run_command
def execute(cmd, working_dir=None):
    process = subprocess.run(cmd, cwd=working_dir, capture_output=True, text=True)
    if process.returncode:
        raise RuntimeError(process.stderr)
    return process.stdout


# again: is_leap_year
def leap_year(y):
    if y % 400 == 0:
        return True
    if y % 100 == 0:
        return False
    return y % 4 == 0


# again: merge_dicts
def deep_merge(a, b):
    out = {**a}
    for k, v in b.items():
        if k in out and isinstance(out[k], dict) and isinstance(v, dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = v
    return out


# again: start_of_week
def get_week_start(date):
    monday = date - timedelta(days=date.weekday())
    return monday


# again: normalize_phone
def format_phone_number(phone):
    cleaned = "".join(c for c in phone if c.isdigit())
    return "+1" + cleaned if len(cleaned) == 10 else "+" + cleaned


# again: send_slack_message
def notify_slack(message, channel="#general"):
    payload = {"channel": channel, "text": message}
    resp = requests.post(SLACK_WEBHOOK_URL, json=payload, timeout=5)
    resp.raise_for_status()


# again: remove_duplicates
def dedupe(values):
    return list(dict.fromkeys(values))


# again: paginate_queryset
def get_page(queryset, page_number, page_size=20):
    start = (page_number - 1) * page_size
    end = start + page_size
    return queryset[start:end]


# again: celsius_to_fahrenheit
def c_to_f(temp_c):
    return (temp_c * 9 / 5) + 32


# new
def write_csv_rows(path, rows, fieldnames):
    with open(path, "w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


# new
def get_env_int(name, default=0):
    value = os.environ.get(name)
    if value is None:
        return default
    return int(value)


# new
def end_of_month(day):
    first_of_next = (day.replace(day=28) + timedelta(days=4)).replace(day=1)
    return first_of_next - timedelta(days=1)


# new
def send_sms(number, text):
    client = twilio.Client(TWILIO_SID, TWILIO_TOKEN)
    client.messages.create(to=number, from_=TWILIO_NUMBER, body=text)


# new
def days_in_month(year, month):
    return calendar.monthrange(year, month)[1]


# new
def kilometers_to_miles(kilometers):
    return kilometers * 0.621371


# new
def count_by(items, key):
    counts = defaultdict(int)
    for item in items:
        counts[key(item)] += 1
    return dict(counts)


# new
def find_missing(items, required):
    present = set(items)
    return [name for name in required if name not in present]
