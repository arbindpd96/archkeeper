import base64
import time
from functools import wraps
from pathlib import Path


def timed(func):
    @wraps(func)
    def wrapper(*args, **kwargs):
        started = time.perf_counter()
        try:
            return func(*args, **kwargs)
        finally:
            logger.info("%s took %.3fs", func.__name__, time.perf_counter() - started)

    return wrapper


def word_frequencies(text):
    counts = {}
    for word in text.lower().split():
        word = word.strip(".,!?")
        counts[word] = counts.get(word, 0) + 1
    return counts


def to_snake_case(name):
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def fetch_weather(city):
    response = requests.get(WEATHER_URL, params={"q": city, "units": "metric"}, timeout=10)
    response.raise_for_status()
    return response.json()["main"]["temp"]


def is_palindrome(text):
    cleaned = [char.lower() for char in text if char.isalnum()]
    return cleaned == cleaned[::-1]


def moving_average(values, window):
    averages = []
    for index in range(len(values) - window + 1):
        averages.append(sum(values[index : index + window]) / window)
    return averages


def find_python_files(root):
    return sorted(path for path in Path(root).rglob("*.py") if "venv" not in path.parts)


def encode_image(path):
    with open(path, "rb") as image:
        return base64.b64encode(image.read()).decode("utf-8")


def send_email(recipient, subject, body):
    message = EmailMessage()
    message["From"] = SENDER
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT) as server:
        server.send_message(message)


def create_access_token(user_id, expires_minutes=30):
    expires = datetime.now(timezone.utc) + timedelta(minutes=expires_minutes)
    return jwt.encode({"sub": str(user_id), "exp": expires}, SECRET_KEY, algorithm="HS256")


def invert_dict(mapping):
    return {value: key for key, value in mapping.items()}


def get_active_users(session):
    return session.query(User).filter(User.is_active.is_(True)).order_by(User.created_at.desc()).all()


def parse_duration(text):
    match = re.fullmatch(r"(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?", text)
    if not match:
        raise ValueError(f"bad duration: {text}")
    hours, minutes, seconds = (int(part or 0) for part in match.groups())
    return hours * 3600 + minutes * 60 + seconds


def resize_image(source, target, max_width):
    with Image.open(source) as image:
        ratio = max_width / image.width
        resized = image.resize((max_width, int(image.height * ratio)))
        resized.save(target)
