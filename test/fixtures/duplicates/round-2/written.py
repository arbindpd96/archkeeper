# again: timed
def log_execution_time(fn):
    @wraps(fn)
    def inner(*args, **kwargs):
        start = time.perf_counter()
        result = fn(*args, **kwargs)
        logger.info("%s finished in %.2fs", fn.__name__, time.perf_counter() - start)
        return result

    return inner


# again: word_frequencies
def count_words(content: str) -> dict[str, int]:
    frequencies = defaultdict(int)
    for token in content.lower().split():
        frequencies[token.strip(".,!?")] += 1
    return dict(frequencies)


# again: to_snake_case
def camel_to_snake(value: str) -> str:
    spaced = re.sub(r"(.)([A-Z][a-z]+)", r"\1_\2", value)
    return re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", spaced).lower()


# again: fetch_weather
def get_current_temperature(location):
    resp = requests.get(WEATHER_URL, params={"q": location, "units": "metric"})
    if resp.status_code != 200:
        raise RuntimeError("weather request failed")
    data = resp.json()
    return data["main"]["temp"]


# again: is_palindrome
def check_palindrome(s):
    s = "".join(c for c in s.lower() if c.isalnum())
    return s == s[::-1]


# again: moving_average
def rolling_mean(series, size):
    return [sum(series[i : i + size]) / size for i in range(len(series) - size + 1)]


# again: find_python_files
def list_py_files(directory):
    files = []
    for path in Path(directory).rglob("*.py"):
        if "venv" not in path.parts:
            files.append(path)
    return files


# again: encode_image
def image_to_base64(image_path: str) -> str:
    data = Path(image_path).read_bytes()
    return base64.b64encode(data).decode("utf-8")


# again: send_email
def send_mail(to, subject, text):
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = SENDER
    msg["To"] = to
    msg.set_content(text)
    smtp = smtplib.SMTP(SMTP_HOST, SMTP_PORT)
    smtp.send_message(msg)
    smtp.quit()


# again: create_access_token
def generate_jwt(subject, lifetime=timedelta(minutes=30)):
    payload = {"sub": str(subject), "exp": datetime.now(timezone.utc) + lifetime}
    return jwt.encode(payload, SECRET_KEY, algorithm="HS256")


# again: invert_dict
def reverse_mapping(d):
    result = {}
    for k, v in d.items():
        result[v] = k
    return result


# again: get_active_users
def list_active_users(db):
    query = db.query(User).filter(User.is_active == True)
    return query.order_by(User.created_at.desc()).all()


# again: parse_duration
def duration_to_seconds(value):
    total = 0
    for amount, unit in re.findall(r"(\d+)([hms])", value):
        total += int(amount) * {"h": 3600, "m": 60, "s": 1}[unit]
    return total


# again: resize_image
def make_thumbnail(input_path, output_path, width=200):
    img = Image.open(input_path)
    height = int(img.height * width / img.width)
    img.resize((width, height)).save(output_path)


# new
def to_kebab_case(name):
    return name.replace("_", "-").replace(" ", "-").lower()


# new
def fetch_forecast(city, days):
    response = requests.get(FORECAST_URL, params={"q": city, "cnt": days}, timeout=10)
    response.raise_for_status()
    return [entry["temp"]["day"] for entry in response.json()["list"]]


# new
def decode_access_token(token):
    try:
        claims = jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        return None
    return int(claims["sub"])


# new
def deactivate_user(session, user_id):
    user = session.get(User, user_id)
    user.is_active = False
    session.commit()


# new
def format_duration(seconds):
    hours, rest = divmod(seconds, 3600)
    minutes, seconds = divmod(rest, 60)
    return f"{hours}h{minutes}m{seconds}s"


# new
def median(values):
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[middle]
    return (ordered[middle - 1] + ordered[middle]) / 2


# new
def count_python_lines(root):
    return sum(len(path.read_text().splitlines()) for path in Path(root).rglob("*.py"))
