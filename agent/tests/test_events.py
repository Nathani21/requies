from __future__ import annotations

import pytest

from events import HOTELS, build_ui_event, describe_hotels


def test_curate_drops_unknown_and_repeated_hotels() -> None:
    event = build_ui_event(
        "curate",
        region="Asia",
        slugs=["requies-yakushima", "evil-slug", "requies-yakushima", "requies-raja-ampat"],
    )
    assert event == {
        "type": "curate",
        "region": "Asia",
        "slugs": ["requies-yakushima", "requies-raja-ampat"],
    }


def test_curate_shows_every_hotel_for_an_empty_list() -> None:
    assert build_ui_event("curate", slugs=[])["slugs"] == list(HOTELS)


def test_curate_rejects_a_list_of_only_unknown_hotels() -> None:
    with pytest.raises(ValueError, match="requies-obudu"):
        build_ui_event("curate", slugs=["invalid"])


@pytest.mark.parametrize(
    "section, expected",
    [("rooms", "rooms"), ("wellness", "wellness"), ("location", "overview"), (None, "overview")],
)
def test_focus_defaults_invalid_section_to_overview(section: str | None, expected: str) -> None:
    event = build_ui_event("focus", slug="requies-atacama", section=section)
    assert event == {"type": "focus", "slug": "requies-atacama", "section": expected}


def test_focus_rejects_an_unknown_hotel() -> None:
    with pytest.raises(ValueError, match="Unknown hotel"):
        build_ui_event("focus", slug="not-a-hotel")


@pytest.mark.parametrize(
    "slugs", [["requies-obudu"], ["requies-obudu", "requies-obudu"], ["requies-obudu", "nope"], None]
)
def test_compare_needs_two_different_hotels(slugs: list[str] | None) -> None:
    with pytest.raises(ValueError, match="two different"):
        build_ui_event("compare", slugs=slugs)


def test_compare_caps_at_three_hotels() -> None:
    event = build_ui_event(
        "compare",
        slugs=["requies-yakushima", "requies-obudu", "requies-atacama", "requies-lofoten"],
    )
    assert event["slugs"] == ["requies-yakushima", "requies-obudu", "requies-atacama"]


def test_stage_inquiry_uses_the_room_name_from_the_list() -> None:
    event = build_ui_event("stage_inquiry", slug="requies-obudu", roomType=" mist cottage ")
    assert event["roomType"] == "Mist Cottage"


@pytest.mark.parametrize("room", ["Moon Palace", "Star Room", "   ", None])
def test_stage_inquiry_rejects_a_room_the_hotel_does_not_have(room: str | None) -> None:
    with pytest.raises(ValueError, match="Ridge Room, Mist Cottage, Plateau House"):
        build_ui_event("stage_inquiry", slug="requies-obudu", roomType=room)


@pytest.mark.parametrize("guests", [None, "two", 2.5, True])
def test_stage_inquiry_rejects_guests_that_are_not_a_whole_number(guests: object) -> None:
    with pytest.raises(ValueError, match="whole number"):
        build_ui_event(
            "stage_inquiry", slug="requies-obudu", roomType="Mist Cottage", guests=guests
        )


def test_stage_inquiry_clamps_guests_and_strips_payment_fields() -> None:
    event = build_ui_event(
        "stage_inquiry",
        slug="requies-obudu",
        roomType="Mist Cottage",
        guests=99,
        nights=4,
        notes="Late arrival",
        cardNumber="4111-2222-3333-4444",
    )
    assert event == {
        "type": "stage_inquiry",
        "slug": "requies-obudu",
        "roomType": "Mist Cottage",
        "guests": 12,
        "nights": 4,
        "notes": "Late arrival",
    }


def test_instructions_name_every_hotel_room_and_place() -> None:
    text = describe_hotels()
    for slug, hotel in HOTELS.items():
        assert slug in text
        for section in ("rooms", "dining", "wellness"):
            for item in hotel[section]:
                assert item["name"] in text
