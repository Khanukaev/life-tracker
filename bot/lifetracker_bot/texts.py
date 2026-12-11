"""Message texts and keyboards. Pure functions: easy to test without Telegram."""

from datetime import date, time
from html import escape

from aiogram.filters.callback_data import CallbackData
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

from lifetracker.domain.dates import MONTHS, fmt_date
from lifetracker.services.reminders import Evening, HabitReminder, Morning, TaskReminder

MAX_HABIT_BUTTONS = 12  # a longer list is better marked in the app itself


class Mark(CallbackData, prefix="m"):
    """✅/❌ under a habit. Fits Telegram's 64-byte limit: m:<32 hex>:<yyyymmdd>:<0|1>."""

    habit: str  # UUID hex
    day: str  # yyyymmdd — the logical day of the reminder, not the day of the tap
    done: int


class TaskDone(CallbackData, prefix="t"):
    """«Сделано» under a task reminder: t:<32 hex>."""

    task: str


class HabitDone(CallbackData, prefix="h"):
    """«Сделано» under a habit reminder: h:<32 hex>:<yyyymmdd> (fills a count's norm)."""

    habit: str
    day: str


def day_key(d: date) -> str:
    return d.strftime("%Y%m%d")


def parse_day(s: str) -> date:
    return date(int(s[:4]), int(s[4:6]), int(s[6:]))


def open_app_kb(url: str, label: str = "Открыть Keel") -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[[InlineKeyboardButton(text=label, web_app=WebAppInfo(url=url))]]
    )


def start_text(first_name: str) -> str:
    return (
        f"Привет, {escape(first_name)}! 👋\n\n"
        "Keel — твой день в одном месте: привычки, дела и сон. "
        "Отмечай одним касанием, смотри энергию и итоги недели. "
        "Данные видишь только ты.\n\n"
        "Открой приложение кнопкой ниже — первая отметка займёт минуту. "
        "Напоминания приходят сюда, отмечать можно прямо из них.\n\n"
        "Чтобы поставить задачу, напиши сюда, например: «Помыть посуду завтра в 18:00».\n\n"
        "/info — что умеет Keel\n"
        "/connect — подключить Claude"
    )


def info_text() -> str:
    return (
        "<b>Что умеет Keel</b>\n\n"
        "• <b>Задачи прямо из чата.</b> Напиши «Помыть посуду завтра в 18:00». "
        "Keel поставит задачу и напомнит о ней в 18:00.\n"
        "• <b>Привычки и сон.</b> Отмечай привычки, веди счёт воды или других повторений, "
        "записывай время сна и подъёма.\n"
        "• <b>Напоминания.</b> Отмечай задачи и привычки кнопкой «Сделано» прямо в чате.\n"
        "• <b>План и итоги.</b> Посмотри, что впереди, и как меняются привычки, задачи и сон "
        "за неделю или месяц.\n"
        "• <b>Claude.</b> Он может посмотреть твои дела, предложить план и сделать разбор. "
        "Для подключения отправь /connect."
    )


def _score_line(e: Evening) -> str:
    if e.score is None:
        return "Рейтинг дня пока не посчитать — добавь привычки или задачи."
    line = f"Рейтинг дня: <b>{e.score}%</b>"
    if e.delta:
        line += f" ({'+' if e.delta > 0 else '−'}{abs(e.delta)} ко вчера)"
    return line


def evening_text(e: Evening) -> str:
    parts = [f"🌙 <b>День подходит к концу</b> · {fmt_date(e.day)}", _score_line(e)]
    if e.total_habits:
        parts.append(f"Привычки: {e.done_habits} из {e.total_habits}")
    if e.habits:
        parts.append("\nНе отмечено — отметь кнопками:")
    elif e.total_habits:
        parts.append("\nВсе привычки отмечены 👌")
    if e.important:
        tasks = "\n".join(f"• {escape(t)}" for t in e.important)
        parts.append(f"\nВажное, что ещё не сделано:\n{tasks}")
    return "\n".join(parts)


def evening_kb(e: Evening, app_url: str) -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    key = day_key(e.day)
    for h in e.habits[:MAX_HABIT_BUTTONS]:
        hid = h.id.hex
        name = h.name if len(h.name) <= 24 else h.name[:23] + "…"
        rows.append(
            [
                InlineKeyboardButton(
                    text=name, callback_data=Mark(habit=hid, day=key, done=1).pack()
                ),
                InlineKeyboardButton(
                    text="✅", callback_data=Mark(habit=hid, day=key, done=1).pack()
                ),
                InlineKeyboardButton(
                    text="❌", callback_data=Mark(habit=hid, day=key, done=0).pack()
                ),
            ]
        )
    rows.append([InlineKeyboardButton(text="Открыть день", web_app=WebAppInfo(url=app_url))])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def morning_text(m: Morning) -> str:
    parts = [f"☀️ Доброе утро, {escape(m.first_name)}!"]
    if m.plan:
        lines = "\n".join(f"• {escape(x)}" for x in m.plan)
        parts.append(f"\n<b>План на сегодня</b> от Claude:\n{lines}")
    if m.tasks:
        word = "дело" if m.tasks % 10 == 1 and m.tasks % 100 != 11 else "дел"
        if 2 <= m.tasks % 10 <= 4 and not 12 <= m.tasks % 100 <= 14:
            word = "дела"
        parts.append(f"\nНа сегодня {m.tasks} {word}.")
    if m.important:
        parts.append("Важное: " + ", ".join(f"«{escape(t)}»" for t in m.important[:3]) + ".")
    if not m.sleep_logged:
        parts.append("\nКак спал? Отметь сон — от него считается энергия на день.")
    return "\n".join(parts)


def morning_kb(m: Morning, app_url: str) -> InlineKeyboardMarkup:
    if not m.sleep_logged:
        return open_app_kb(app_url + "?open=sleep", "Отметить сон")
    return open_app_kb(app_url, "Открыть день")


def week_note_text(first_name: str) -> str:
    return (
        f"🗓 {escape(first_name)}, неделя почти закончилась.\n"
        "Как она прошла? Пара фраз своими словами — Claude учтёт их в разборе недели."
    )


def week_note_kb(app_url: str) -> InlineKeyboardMarkup:
    return open_app_kb(app_url + "?open=note", "Написать о неделе")


def task_text(t: TaskReminder) -> str:
    at = f" · {t.start}" if t.start else ""
    return f"⏰ <b>{escape(t.title)}</b>{at}"


def task_added_text(title: str, day: date | None, start: time | None, today: date) -> str:
    text = f"Поставил задачу «{escape(title)}»"
    if day is None:
        return f"{text} без даты."
    text += f" на {day.day} {MONTHS[day.month - 1]}"
    if day.year != today.year:
        text += f" {day.year} года"
    if start is not None:
        text += f" в {start:%H:%M}"
    return f"{text}."


def task_kb(t: TaskReminder, app_url: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="✅ Сделано", callback_data=TaskDone(task=t.id.hex).pack()
                ),
                InlineKeyboardButton(text="Открыть", web_app=WebAppInfo(url=app_url)),
            ]
        ]
    )


def habit_text(h: HabitReminder) -> str:
    progress = f" — {h.value} из {h.norm}" if h.norm is not None else ""
    return f"⏰ <b>{escape(h.name)}</b>{progress}"


def habit_kb(h: HabitReminder, day: date, app_url: str) -> InlineKeyboardMarkup:
    done = HabitDone(habit=h.id.hex, day=day_key(day)).pack()
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(text="✅ Сделано", callback_data=done),
                InlineKeyboardButton(text="Открыть", web_app=WebAppInfo(url=app_url)),
            ]
        ]
    )


def connect_text(token: str, mcp_url: str, replaced: bool) -> str:
    old = "Старый токен больше не работает.\n\n" if replaced else ""
    return (
        "🔑 <b>Ключ доступа для Claude</b>\n\n"
        f"<code>Bearer {escape(token)}</code>\n\n"
        "Ключ показывается один раз. Вставь его в Claude целиком.\n\n"
        f"{old}"
        f"Адрес MCP-сервера: <code>{escape(mcp_url)}</code>\n\n"
        "1. В Claude открой «Коннекторы» → «Создать пользовательский коннектор». "
        "Введи имя Keel и вставь адрес MCP.\n"
        "2. В разделе «Аутентификация» выбери «Без входа».\n"
        "3. Нажми «Добавить заголовок». Имя — <code>authorization</code>. "
        "В поле «Значение» вставь ключ доступа целиком.\n"
        "4. Нажми «Добавить» и включи Keel в чате Claude."
    )
