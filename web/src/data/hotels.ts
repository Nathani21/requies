import hotelData from "../../../shared/hotels.json";

export const REGIONS = ["Africa", "Americas", "Asia", "Europe"] as const;
export type Region = (typeof REGIONS)[number];

export const SETTINGS = [
  "city",
  "coast",
  "desert",
  "forest",
  "island",
  "mountain",
] as const;
export type Setting = (typeof SETTINGS)[number];

export interface HotelFeature {
  name: string;
  description: string;
}

export interface HotelRoom extends HotelFeature {
  sleeps: number;
}

export interface Hotel {
  slug: string;
  name: string;
  location: string;
  region: Region;
  setting: Setting;
  tagline: string;
  bestSeason: string;
  rooms: HotelRoom[];
  dining: HotelFeature[];
  wellness: HotelFeature[];
}

/** Fictional hotels, shared with the Python agent. hotels.test.ts checks the file's contents. */
export const HOTELS = hotelData as Hotel[];

const HOTELS_BY_SLUG = new Map(HOTELS.map((hotel) => [hotel.slug, hotel]));

export function findHotel(slug: string): Hotel | undefined {
  return HOTELS_BY_SLUG.get(slug);
}

/** Finds a room by name, ignoring case and spaces around it. */
export function findRoom(hotel: Hotel, name: string): HotelRoom | undefined {
  const wanted = name.trim().toLowerCase();
  return hotel.rooms.find((room) => room.name.toLowerCase() === wanted);
}
