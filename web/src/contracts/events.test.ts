import { describe, it, expect } from "vitest";
import { parseConciergeUIEvent } from "./events";

describe("parseConciergeUIEvent", () => {
  it("parses a curate event, dropping unknown and repeated hotels", () => {
    const ev = parseConciergeUIEvent({
      type: "curate",
      region: "Asia",
      slugs: ["requies-yakushima", "not-a-hotel", "requies-yakushima", "requies-raja-ampat"],
    });
    expect(ev).toEqual({
      type: "curate",
      region: "Asia",
      setting: undefined,
      slugs: ["requies-yakushima", "requies-raja-ampat"],
    });
  });

  it("allows an empty curate list but rejects one with only unknown hotels", () => {
    expect(parseConciergeUIEvent({ type: "curate", slugs: [] })).not.toBeNull();
    expect(parseConciergeUIEvent({ type: "curate", slugs: ["not-a-hotel"] })).toBeNull();
  });

  it("rejects a focus event for an unknown hotel", () => {
    expect(parseConciergeUIEvent({ type: "focus", slug: "not-a-hotel" })).toBeNull();
    expect(
      parseConciergeUIEvent({ type: "focus", slug: "requies-obudu", section: "rooms" })
    ).toEqual({ type: "focus", slug: "requies-obudu", section: "rooms" });
  });

  it("caps a comparison at 3 hotels", () => {
    const ev = parseConciergeUIEvent({
      type: "compare",
      slugs: ["requies-yakushima", "requies-obudu", "requies-atacama", "requies-lofoten"],
    });
    expect(ev).toEqual({
      type: "compare",
      slugs: ["requies-yakushima", "requies-obudu", "requies-atacama"],
    });
  });

  it("rejects a comparison of one hotel with itself", () => {
    expect(
      parseConciergeUIEvent({ type: "compare", slugs: ["requies-obudu", "requies-obudu"] })
    ).toBeNull();
  });

  it("accepts an inquiry only for a room the hotel has", () => {
    const inquiry = { type: "stage_inquiry", slug: "requies-obudu", guests: 2 };
    expect(parseConciergeUIEvent({ ...inquiry, roomType: "mist cottage" })).toMatchObject({
      roomType: "Mist Cottage",
    });
    expect(parseConciergeUIEvent({ ...inquiry, roomType: "Moon Palace" })).toBeNull();
    // A real room, but at another hotel.
    expect(parseConciergeUIEvent({ ...inquiry, roomType: "Star Room" })).toBeNull();
  });

  it("applies the same number and length limits as the agent", () => {
    const inquiry = {
      type: "stage_inquiry",
      slug: "requies-obudu",
      roomType: "Mist Cottage",
      guests: 2,
    };
    expect(parseConciergeUIEvent(inquiry)).toMatchObject({ guests: 2 });
    expect(parseConciergeUIEvent({ ...inquiry, guests: 2.5 })).toBeNull();
    expect(parseConciergeUIEvent({ ...inquiry, nights: 2.5 })).toMatchObject({
      nights: undefined,
    });
    expect(
      parseConciergeUIEvent({ ...inquiry, guests: 99, nights: 99, notes: "x".repeat(500) })
    ).toMatchObject({ guests: 12, nights: 60, notes: "x".repeat(400) });
    // An emoji counts as one character, as in Python, and is never cut in half.
    const emojiAtLimit = "x".repeat(399) + "😀";
    expect(parseConciergeUIEvent({ ...inquiry, notes: emojiAtLimit + "x" })).toMatchObject({
      notes: emojiAtLimit,
    });
  });

  it("rejects unknown or malformed payloads", () => {
    expect(parseConciergeUIEvent({ type: "delete_all" })).toBeNull();
    expect(parseConciergeUIEvent(null)).toBeNull();
    expect(
      parseConciergeUIEvent({
        type: "stage_inquiry",
        slug: "requies-obudu",
        roomType: "Mist Cottage",
        guests: 0,
      })
    ).toBeNull();
  });
});
