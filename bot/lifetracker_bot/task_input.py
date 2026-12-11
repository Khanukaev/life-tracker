"""Parse a task from a private Telegram message."""

import re
from datetime import date, time, timedelta

from lifetracker.schemas.tasks import TaskCreate

TOKEN = re.compile(
    r"(?<![\w:/])(?:"
    r"(?:на\s+)?(?P<relative>сегодня|завтра)\b"
    r"|(?:на\s+)?(?P<day>[0-9]{1,2})\.(?P<month>[0-9]{1,2})(?!\w|\.[0-9])"
    r"|(?:в\s+)?(?P<hour>[0-9]{1,2}):(?P<minute>[0-9]{1,2})(?![\w:])"
    r")",
    re.IGNORECASE,
)


def next_date(day: int, month: int, today: date) -> date:
    # Validate in a leap year first. Move to the next valid year for 29 February.
    date(2000, month, day)
    year = today.year + ((month, day) < (today.month, today.day))
    for candidate in range(year, year + 9):
        try:
            return date(candidate, month, day)
        except ValueError:
            continue
    raise ValueError("Укажи существующую дату, например 16.11.")


def parse_task(text: str, today: date) -> TaskCreate:
    day: date | None = None
    start: time | None = None
    parts = []
    end = 0
    for token in TOKEN.finditer(text):
        parts.append(text[end : token.start()])
        end = token.end()
        if token["hour"] is not None:
            if start is not None:
                raise ValueError("Укажи одно время для задачи.")
            try:
                if len(token["minute"]) != 2:
                    raise ValueError
                start = time(int(token["hour"]), int(token["minute"]))
            except ValueError:
                raise ValueError("Укажи время в формате ЧЧ:ММ, например 18:00.") from None
            continue
        if day is not None:
            raise ValueError("Укажи одну дату для задачи.")
        if relative := token["relative"]:
            day = today + timedelta(days=relative.lower() == "завтра")
        else:
            try:
                day = next_date(int(token["day"]), int(token["month"]), today)
            except ValueError:
                raise ValueError("Укажи существующую дату, например 16.11.") from None

    parts.append(text[end:])
    title = re.sub(r"\s+([,.;!?])", r"\1", " ".join(" ".join(parts).split()))
    title = title.strip(" \t,;:–—-")
    if not any(char.isalnum() for char in title):
        raise ValueError("Добавь название задачи, например «Завтра в 18:00 помыть посуду».")
    title = re.sub(r"[^\W\d_]", lambda letter: letter[0].upper(), title, count=1)
    if len(title) > 200:
        raise ValueError("Сократи название задачи до 200 символов.")
    if start is not None and day is None:
        day = today
    return TaskCreate(
        title=title,
        date=day,
        start_time=start,
        remind_at=start if start is not None else time(12) if day is not None else None,
    )
