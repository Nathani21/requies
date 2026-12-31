import { findHotel, findRoom } from "../data/hotels";

export type SectionName = "overview" | "rooms" | "dining" | "wellness";

export type ConciergeUIEvent =
  | { type: "curate"; region?: string; setting?: string; slugs: string[] }
  | { type: "focus"; slug: string; section?: SectionName }
  | { type: "compare"; slugs: string[] }
  | {
      type: "stage_inquiry";
      slug: string;
      roomType: string;
      checkIn?: string;
      nights?: number;
      guests: number;
      notes?: string;
    };

const VALID_SECTIONS = new Set<SectionName>(["overview", "rooms", "dining", "wellness"]);

const MAX_COMPARED = 3;
const MAX_GUESTS = 12;
const MAX_NIGHTS = 60;
const MAX_NOTES_LENGTH = 400;

/** Keeps known hotels only, each one once, in the order given. */
function knownSlugs(raw: unknown[]): string[] {
  const known = raw.filter(
    (slug): slug is string => typeof slug === "string" && findHotel(slug) !== undefined
  );
  return [...new Set(known)];
}

/**
 * Checks an untrusted message. Returns null unless it is a known event about
 * hotels and rooms that exist. The rules match build_ui_event in agent/events.py.
 */
export function parseConciergeUIEvent(raw: unknown): ConciergeUIEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;

  if (e.type === "curate" && Array.isArray(e.slugs)) {
    const slugs = knownSlugs(e.slugs);
    // An empty list means "show every hotel"; a list of unknown hotels is a mistake.
    if (e.slugs.length > 0 && slugs.length === 0) return null;
    return {
      type: "curate",
      region: typeof e.region === "string" ? e.region : undefined,
      setting: typeof e.setting === "string" ? e.setting : undefined,
      slugs,
    };
  }

  if (e.type === "focus" && typeof e.slug === "string" && findHotel(e.slug)) {
    const section =
      typeof e.section === "string" && VALID_SECTIONS.has(e.section as SectionName)
        ? (e.section as SectionName)
        : undefined;
    return { type: "focus", slug: e.slug, section };
  }

  if (e.type === "compare" && Array.isArray(e.slugs)) {
    const slugs = knownSlugs(e.slugs);
    if (slugs.length < 2) return null;
    return { type: "compare", slugs: slugs.slice(0, MAX_COMPARED) };
  }

  if (
    e.type === "stage_inquiry" &&
    typeof e.slug === "string" &&
    typeof e.roomType === "string" &&
    typeof e.guests === "number" &&
    Number.isInteger(e.guests) &&
    e.guests >= 1
  ) {
    const hotel = findHotel(e.slug);
    const room = hotel && findRoom(hotel, e.roomType);
    if (!room) return null;
    return {
      type: "stage_inquiry",
      slug: e.slug,
      roomType: room.name,
      checkIn: typeof e.checkIn === "string" ? e.checkIn : undefined,
      nights:
        typeof e.nights === "number" && Number.isInteger(e.nights) && e.nights >= 1
          ? Math.min(e.nights, MAX_NIGHTS)
          : undefined,
      guests: Math.min(e.guests, MAX_GUESTS),
      // Array.from counts characters as Python does, so an emoji is never cut in half.
      notes:
        typeof e.notes === "string"
          ? Array.from(e.notes).slice(0, MAX_NOTES_LENGTH).join("")
          : undefined,
    };
  }

  return null;
}
