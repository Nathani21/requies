import {
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from "livekit-client";
import { parseConciergeUIEvent, type ConciergeUIEvent } from "../contracts/events";

export type ConciergeConnectionState =
  | "disconnected"
  | "connecting"
  | "reconnecting"
  | "connected";

export interface TokenResponse {
  url: string;
  room: string;
  token: string;
}

export interface ConciergeClientOptions {
  tokenEndpoint?: string;
  roomName?: string;
  identity?: string;
  topic?: string;
  videoContainer?: HTMLElement | null;
  audioContainer?: HTMLElement | null;
  onStateChange?: (state: ConciergeConnectionState, detail?: string) => void;
  onUIEvent?: (event: ConciergeUIEvent) => void;
  onInvalidPayload?: (rawText: string, topic?: string) => void;
}

interface ResolvedClientConfig {
  tokenEndpoint: string;
  roomName: string;
  identity: string;
  topic: string | undefined;
}

function createFatalUtf8Decoder(): TextDecoder {
  return new TextDecoder("utf-8", { fatal: true });
}

export function decodeDataChannelPayload(
  payload: Uint8Array,
  decoder = createFatalUtf8Decoder()
): unknown | null {
  try {
    const text = decoder.decode(payload);
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export function parseDataChannelEvent(
  payload: Uint8Array,
  decoder = createFatalUtf8Decoder()
): { event: ConciergeUIEvent | null; rawText: string } {
  let rawText = "";
  try {
    rawText = decoder.decode(payload);
    const parsed: unknown = JSON.parse(rawText);
    return { event: parseConciergeUIEvent(parsed), rawText };
  } catch {
    return { event: null, rawText };
  }
}

export class ConciergeClient {
  private room: Room | null = null;
  private attemptId = 0;
  private readonly decoder = createFatalUtf8Decoder();
  private readonly config: ResolvedClientConfig;
  private readonly options: ConciergeClientOptions;

  constructor(options: ConciergeClientOptions = {}) {
    this.options = options;
    this.config = {
      tokenEndpoint: options.tokenEndpoint ?? "/token",
      roomName: options.roomName ?? "requies-demo",
      identity: options.identity ?? `guest-${crypto.randomUUID().slice(0, 8)}`,
      topic: "topic" in options ? options.topic : "requies.ui",
    };
  }

  async connect(enableMic = true): Promise<void> {
    const attempt = ++this.attemptId;

    // Tear down any active or superseded room before starting a new attempt.
    await this.teardownRoom(this.room);
    this.room = null;
    this.clearAttachedMedia();

    if (attempt !== this.attemptId) {
      return;
    }

    this.options.onStateChange?.("connecting", "Requesting room token");

    let room: Room | null = null;

    try {
      const res = await fetch(this.config.tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room: this.config.roomName,
          identity: this.config.identity,
        }),
      });

      if (attempt !== this.attemptId) {
        return;
      }

      if (!res.ok) {
        throw new Error(`Failed to fetch LiveKit token: HTTP ${res.status}`);
      }

      const session = (await res.json()) as TokenResponse;

      if (attempt !== this.attemptId) {
        return;
      }

      if (!session.url || !session.token) {
        throw new Error("Token response missing url or token");
      }

      room = new Room({ adaptiveStream: true });

      room.on(RoomEvent.Reconnecting, () => {
        if (attempt !== this.attemptId || this.room !== room) return;
        this.options.onStateChange?.("reconnecting", "Signal reconnecting");
      });

      room.on(RoomEvent.Reconnected, () => {
        if (attempt !== this.attemptId || this.room !== room) return;
        this.options.onStateChange?.("connected", `Reconnected to ${session.room}`);
      });

      room.on(RoomEvent.Disconnected, () => {
        if (attempt !== this.attemptId || this.room !== room) return;
        this.room = null;
        this.clearAttachedMedia();
        this.options.onStateChange?.("disconnected", "Disconnected from room");
      });

      room.on(
        RoomEvent.TrackSubscribed,
        (
          track: RemoteTrack,
          _publication: RemoteTrackPublication,
          _participant: RemoteParticipant
        ) => {
          if (attempt !== this.attemptId || this.room !== room) return;
          this.attachTrack(track);
        }
      );

      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        if (attempt !== this.attemptId || this.room !== room) return;
        this.detachTrack(track);
      });

      room.on(
        RoomEvent.DataReceived,
        (
          payload: Uint8Array,
          _participant: RemoteParticipant | undefined,
          _kind: unknown,
          topic?: string
        ) => {
          if (attempt !== this.attemptId || this.room !== room) return;
          if (this.config.topic !== undefined && topic !== this.config.topic) {
            return;
          }

          const { event, rawText } = parseDataChannelEvent(payload, this.decoder);
          if (event) {
            this.options.onUIEvent?.(event);
          } else {
            this.options.onInvalidPayload?.(rawText, topic);
          }
        }
      );

      this.room = room;
      await room.connect(session.url, session.token);

      if (attempt !== this.attemptId || this.room !== room) {
        await this.teardownRoom(room);
        return;
      }

      if (enableMic) {
        await room.localParticipant.setMicrophoneEnabled(true);
      }

      if (attempt !== this.attemptId || this.room !== room) {
        await this.teardownRoom(room);
        return;
      }

      this.options.onStateChange?.("connected", `Connected to ${session.room}`);
    } catch (err) {
      const ownsCurrentRoom = room !== null && this.room === room;
      if (ownsCurrentRoom) {
        this.room = null;
      }

      if (room) {
        try {
          await this.teardownRoom(room);
        } catch {
          // Preserve the original startup error.
        }
      }

      if (attempt === this.attemptId && (ownsCurrentRoom || room === null)) {
        this.clearAttachedMedia();
        const detail = err instanceof Error ? err.message : "Connection failed";
        this.options.onStateChange?.("disconnected", detail);
      }

      throw err;
    }
  }

  async setMicrophoneEnabled(enabled: boolean): Promise<void> {
    if (!this.room) return;
    await this.room.localParticipant.setMicrophoneEnabled(enabled);
  }

  async disconnect(): Promise<void> {
    const attempt = ++this.attemptId;
    const active = this.room;
    this.room = null;
    this.clearAttachedMedia();

    if (active) {
      await this.teardownRoom(active);
    }

    if (attempt === this.attemptId) {
      this.options.onStateChange?.("disconnected");
    }
  }

  private async teardownRoom(room: Room | null): Promise<void> {
    if (!room) return;
    room.removeAllListeners();
    await room.disconnect();
  }

  private attachTrack(track: RemoteTrack): void {
    if (track.kind === Track.Kind.Video && this.options.videoContainer) {
      const el = track.attach();
      el.classList.add("avatar-video");
      this.options.videoContainer.replaceChildren(el);
    } else if (track.kind === Track.Kind.Audio && this.options.audioContainer) {
      const el = track.attach();
      this.options.audioContainer.replaceChildren(el);
    }
  }

  private detachTrack(track: RemoteTrack): void {
    const elements = track.detach();
    for (const el of elements) {
      el.remove();
    }
  }

  private clearAttachedMedia(): void {
    this.options.videoContainer?.replaceChildren();
    this.options.audioContainer?.replaceChildren();
  }
}