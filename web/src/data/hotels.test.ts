import { describe, expect, it } from "vitest";
import { HOTELS, REGIONS, SETTINGS, findHotel, findRoom } from "./hotels";

describe("hotel data", () => {
  it("has a unique, URL-safe slug for every hotel", () => {
    const slugs = HOTELS.map((hotel) => hotel.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^requies-[a-z]+(-[a-z]+)*$/);
  });

  it.each(HOTELS)("$name is complete", (hotel) => {
    expect(REGIONS).toContain(hotel.region);
    expect(SETTINGS).toContain(hotel.setting);
    for (const text of [hotel.name, hotel.location, hotel.tagline, hotel.bestSeason]) {
      expect(text.trim()).not.toBe("");
    }

    for (const list of [hotel.rooms, hotel.dining, hotel.wellness]) {
      expect(list.length).toBeGreaterThan(0);
      const names = list.map((item) => item.name.toLowerCase());
      expect(new Set(names).size).toBe(names.length);
      for (const item of list) {
        expect(item.name.trim()).not.toBe("");
        expect(item.description.trim()).not.toBe("");
      }
    }

    for (const room of hotel.rooms) {
      expect(Number.isInteger(room.sleeps)).toBe(true);
      expect(room.sleeps).toBeGreaterThan(0);
    }
  });
});

describe("lookups", () => {
  it("finds a hotel by slug", () => {
    expect(findHotel("requies-obudu")?.name).toBe("Requies Obudu");
    expect(findHotel("constructor")).toBeUndefined();
  });

  it("finds a room whatever its case or spacing", () => {
    const hotel = findHotel("requies-obudu")!;
    expect(findRoom(hotel, "  mist cottage ")?.name).toBe("Mist Cottage");
    expect(findRoom(hotel, "Moon Palace")).toBeUndefined();
  });
});
