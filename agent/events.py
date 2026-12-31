from __future__ import annotations

import json
from pathlib import Path
from typing import Any

UI_TOPIC = "requies.ui"
MAX_COMPARED = 3
MAX_GUESTS = 12
MAX_NIGHTS = 60
MAX_NOTES_LENGTH = 400

# Fictional hotels, shared with the website.
HOTELS_FILE = Path(__file__).resolve().parent.parent / "shared" / "hotels.json"
HOTELS: dict[str, dict[str, Any]] = {
    hotel["slug"]: hotel for hotel in json.loads(HOTELS_FILE.read_text(encoding="utf-8"))
}

ALLOWED_SECTIONS = ("overview", "rooms", "dining", "wellness")


def describe_hotels() -> str:
    """List every hotel, with its rooms, dining and wellness, for the agent's instructions."""
    lines = []
    for hotel in HOTELS.values():
        lines.append(
            f"- {hotel['slug']}: {hotel['name']}, {hotel['location']} "
            f"({hotel['region']}, {hotel['setting']}). {hotel['tagline']} "
            f"Best season: {hotel['bestSeason']}."
        )
        rooms = [
            f"{room['name']} (sleeps {room['sleeps']}): {room['description']}"
            for room in hotel["rooms"]
        ]
        lines.append(f"  Rooms: {' '.join(rooms)}")
        for section in ("dining", "wellness"):
            items = [f"{item['name']}: {item['description']}" for item in hotel[section]]
            lines.append(f"  {section.capitalize()}: {' '.join(items)}")
    return "\n".join(lines)


def _require_hotel(slug: Any) -> dict[str, Any]:
    if not isinstance(slug, str) or slug not in HOTELS:
        raise ValueError(f"Unknown hotel slug: {slug!r}. Choose from: {', '.join(HOTELS)}.")
    return HOTELS[slug]


def _require_room(hotel: dict[str, Any], name: Any) -> str:
    wanted = name.strip().lower() if isinstance(name, str) else ""
    for room in hotel["rooms"]:
        if room["name"].lower() == wanted:
            return room["name"]
    options = ", ".join(room["name"] for room in hotel["rooms"])
    raise ValueError(f"{hotel['name']} has no room called {name!r}. Choose from: {options}.")


def _known_slugs(raw: Any) -> list[str]:
    """Keep known hotels only, each one once, in the order given."""
    known = [slug for slug in raw or [] if isinstance(slug, str) and slug in HOTELS]
    return list(dict.fromkeys(known))


def _is_whole_number(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def build_ui_event(event_type: str, **payload: Any) -> dict[str, Any]:
    """Build an event for the website. Raises ValueError if it names something that doesn't exist.

    The rules match parseConciergeUIEvent in web/src/contracts/events.ts.
    """
    if event_type == "curate":
        requested = payload.get("slugs") or []
        slugs = _known_slugs(requested)
        if requested and not slugs:
            raise ValueError(f"No known hotel in that list. Choose from: {', '.join(HOTELS)}.")
        event: dict[str, Any] = {"type": "curate", "slugs": slugs or list(HOTELS)}
        region = payload.get("region")
        if isinstance(region, str) and region.strip():
            event["region"] = region.strip()
        return event

    if event_type == "focus":
        hotel = _require_hotel(payload.get("slug"))
        section = payload.get("section")
        if section not in ALLOWED_SECTIONS:
            section = "overview"
        return {"type": "focus", "slug": hotel["slug"], "section": section}

    if event_type == "compare":
        slugs = _known_slugs(payload.get("slugs"))
        if len(slugs) < 2:
            raise ValueError("Compare needs at least two different hotels.")
        return {"type": "compare", "slugs": slugs[:MAX_COMPARED]}

    if event_type == "stage_inquiry":
        hotel = _require_hotel(payload.get("slug"))
        room = _require_room(hotel, payload.get("roomType"))
        guests = payload.get("guests", 2)
        if not _is_whole_number(guests):
            raise ValueError("guests must be a whole number.")
        event = {
            "type": "stage_inquiry",
            "slug": hotel["slug"],
            "roomType": room,
            "guests": max(1, min(MAX_GUESTS, guests)),
        }
        nights = payload.get("nights")
        if _is_whole_number(nights) and nights > 0:
            event["nights"] = min(MAX_NIGHTS, nights)
        check_in = payload.get("checkIn")
        if isinstance(check_in, str) and check_in.strip():
            event["checkIn"] = check_in.strip()
        notes = payload.get("notes")
        if isinstance(notes, str) and notes.strip():
            event["notes"] = notes.strip()[:MAX_NOTES_LENGTH]
        return event

    raise ValueError(f"Unsupported event type: {event_type!r}")
