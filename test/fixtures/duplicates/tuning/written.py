# again: slugify
def make_slug(title):
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower())
    return slug.strip("-")


# again: load_json
def read_json_file(filename: str) -> dict:
    with open(filename, "r") as f:
        data = json.load(f)
    return data


# again: chunked
def chunk_list(lst, n):
    """Split a list into chunks."""
    return [lst[i : i + n] for i in range(0, len(lst), n)]


# again: parse_iso_date
def parse_date(date_string):
    return datetime.strptime(date_string, "%Y-%m-%d").date()


# again: human_size
def format_file_size(size_in_bytes):
    units = ["B", "KB", "MB", "GB", "TB"]
    index = 0
    while size_in_bytes >= 1024 and index < len(units) - 1:
        size_in_bytes /= 1024
        index += 1
    return f"{size_in_bytes:.1f} {units[index]}"


# again: ensure_dir
def ensure_directory_exists(directory):
    os.makedirs(directory, exist_ok=True)
    return directory


# again: flatten
def flatten_list(values):
    flat = []
    for value in values:
        if isinstance(value, (list, tuple)):
            flat.extend(flatten_list(value))
        else:
            flat.append(value)
    return flat


# again: get_user
def find_user_by_id(db, id):
    return db.query(User).filter(User.id == id).one_or_none()


# again: retry
def with_retries(fn, max_attempts=5, wait=0.5):
    last_error = None
    for _ in range(max_attempts):
        try:
            return fn()
        except Exception as error:
            last_error = error
            time.sleep(wait)
    raise last_error


# new
def dump_json(path, data):
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2)


# new
def get_order(session, order_id):
    return session.query(Order).filter(Order.number == order_id).first()


# new
def remove_dir(path):
    if os.path.exists(path):
        shutil.rmtree(path)


# new
def count_words(text):
    words = re.findall(r"\w+", text.lower())
    return Counter(words)
