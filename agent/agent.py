from __future__ import annotations

import json
import logging
import os
from typing import Any

from dotenv import load_dotenv
from livekit import agents, rtc
from livekit.agents import Agent, AgentServer, AgentSession, RunContext, ToolError, function_tool
from livekit.plugins import openai, synthesia

from events import HOTELS, UI_TOPIC, build_ui_event, describe_hotels

load_dotenv()

logger = logging.getLogger("requies-agent")


async def publish_ui_event(room: rtc.Room, event: dict[str, Any]) -> None:
    encoded = json.dumps(event, separators=(",", ":")).encode("utf-8")
    await room.local_participant.publish_data(
        encoded,
        reliable=True,
        topic=UI_TOPIC,
    )


def _build_event(event_type: str, **payload: Any) -> dict[str, Any]:
    """Build an event, telling the model what was wrong so it can correct itself."""
    try:
        return build_ui_event(event_type, **payload)
    except ValueError as exc:
        raise ToolError(str(exc)) from exc


def _parse_avatar_ids() -> list[str]:
    raw = os.getenv("SYNTHESIA_AVATAR_IDS", "")
    ids = [part.strip() for part in raw.split(",") if part.strip()]
    if not ids:
        fallback = os.getenv("SYNTHESIA_AVATAR_ID", "").strip()
        if fallback:
            ids = [fallback]
    if not ids:
        raise RuntimeError(
            "Set SYNTHESIA_AVATAR_IDS (comma-separated, 1-5 IDs) or SYNTHESIA_AVATAR_ID."
        )
    if len(ids) > 5:
        raise ValueError("Synthesia AvatarConfig accepts at most 5 avatar IDs.")
    return ids


class ConciergeAgent(Agent):
    """Read-only hotel concierge; never executes bookings or payments."""

    def __init__(self, room: rtc.Room) -> None:
        super().__init__(
            instructions=(
                "You are the concierge for Requies, a fictional hotel group in a demonstration "
                "website. Speak calmly and briefly. If asked, say plainly that Requies is "
                "fictional and nothing can be booked. Never promise a reservation, a price or a "
                "payment. Use only the hotels, rooms, dining and wellness listed below; if "
                "something is not listed, say you don't know. Use your tools to filter, focus, "
                "compare, or draft an inquiry for the guest to review.\n\n"
                f"Hotels:\n{describe_hotels()}"
            )
        )
        self._room = room

    @function_tool
    async def curate_hotels(
        self,
        context: RunContext,
        slugs: list[str],
        region: str | None = None,
    ) -> str:
        """Show only the hotels with these slugs. An empty list shows every hotel."""
        event = _build_event("curate", slugs=slugs, region=region)
        await publish_ui_event(self._room, event)
        names = [HOTELS[s]["name"] for s in event["slugs"]]
        return f"Updated gallery to show: {', '.join(names)}."

    @function_tool
    async def focus_hotel(
        self,
        context: RunContext,
        slug: str,
        section: str = "overview",
    ) -> str:
        """Highlight one hotel. Section is overview, rooms, dining or wellness."""
        event = _build_event("focus", slug=slug, section=section)
        await publish_ui_event(self._room, event)
        return f"Focused {HOTELS[slug]['name']} ({event['section']})."

    @function_tool
    async def compare_hotels(
        self,
        context: RunContext,
        slugs: list[str],
    ) -> str:
        """Compare two or three hotels side by side."""
        event = _build_event("compare", slugs=slugs)
        await publish_ui_event(self._room, event)
        names = [HOTELS[s]["name"] for s in event["slugs"]]
        return f"Comparing: {', '.join(names)}."

    @function_tool
    async def stage_inquiry_draft(
        self,
        context: RunContext,
        slug: str,
        room_type: str,
        guests: int = 2,
        nights: int | None = None,
        check_in: str | None = None,
        notes: str | None = None,
    ) -> str:
        """Draft an inquiry for the guest to review. Does not book or charge.

        room_type must be one of that hotel's rooms.
        """
        event = _build_event(
            "stage_inquiry",
            slug=slug,
            roomType=room_type,
            guests=guests,
            nights=nights,
            checkIn=check_in,
            notes=notes,
        )
        await publish_ui_event(self._room, event)
        return (
            f"Staged inquiry draft for {HOTELS[slug]['name']} "
            f"({event['roomType']}, {event['guests']} guests). Awaiting guest review."
        )


server = AgentServer()


@server.rtc_session()
async def entrypoint(ctx: agents.JobContext) -> None:
    await ctx.connect()

    session = AgentSession(
        llm=openai.LLM(model=os.getenv("OPENAI_LLM_MODEL", "gpt-4o-mini")),
        stt=openai.STT(model=os.getenv("OPENAI_STT_MODEL", "gpt-4o-mini-transcribe")),
        tts=openai.TTS(model=os.getenv("OPENAI_TTS_MODEL", "gpt-4o-mini-tts"), voice="alloy"),
    )

    avatar_ids = _parse_avatar_ids()
    avatar = synthesia.AvatarSession(
        avatar_config=synthesia.AvatarConfig(avatar_ids=avatar_ids),
        api_key=os.getenv("SYNTHESIA_API_KEY"),
        avatar_participant_identity=os.getenv(
            "SYNTHESIA_PARTICIPANT_IDENTITY", "requies-avatar"
        ),
        avatar_participant_name=os.getenv(
            "SYNTHESIA_PARTICIPANT_NAME", "Requies Concierge"
        ),
    )

    # Start Synthesia before AgentSession.start() so audio routes cleanly to the avatar.
    await avatar.start(session, room=ctx.room)
    await session.start(room=ctx.room, agent=ConciergeAgent(ctx.room))
    await session.generate_reply(
        instructions=(
            "Welcome the guest to Requies in one or two sentences, mention that it is a "
            "fictional hotel group, and ask what setting or region they are drawn to."
        )
    )


if __name__ == "__main__":
    agents.cli.run_app(server)
