import "./style.css";
import { HOTELS, findHotel, type Hotel } from "./data/hotels";
import { parseConciergeUIEvent, type ConciergeUIEvent } from "./contracts/events";
import {
  ConciergeClient,
  type ConciergeConnectionState,
} from "./livekit/client";

interface InquiryDraft {
  slug: string;
  roomType: string;
  checkIn?: string;
  nights?: number;
  guests: number;
  notes?: string;
}

interface AppState {
  visibleSlugs: string[];
  focusedSlug: string | null;
  focusedSection: string | null;
  compareSlugs: string[];
  inquiryDraft: InquiryDraft | null;
  lastStatus: string;
  connectionState: ConciergeConnectionState;
  connectionDetail: string;
  micEnabled: boolean;
  invalidPayloadCount: number;
  hasRemoteVideo: boolean;
}

const state: AppState = {
  visibleSlugs: HOTELS.map((p) => p.slug),
  focusedSlug: null,
  focusedSection: null,
  compareSlugs: [],
  inquiryDraft: null,
  lastStatus: "Concierge ready (local simulator active)",
  connectionState: "disconnected",
  connectionDetail: "Not connected",
  micEnabled: true,
  invalidPayloadCount: 0,
  hasRemoteVideo: false,
};

let sessionId = 0;
let connectAttempt = 0;
let micToggleAttempt = 0;
let isDisconnecting = false;
let pendingSessionFocus = false;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) {
  throw new Error("Missing #app root element");
}

// Persistent shell so WebRTC media elements survive UI state re-renders.
app.innerHTML = `
  <div class="layout">
    <section id="gallery-pane" class="main-pane"></section>
    <aside class="concierge-pane">
      <div class="avatar-frame">
        <div id="avatar-video" aria-label="Interactive avatar video"></div>
        <div id="avatar-placeholder">
          <strong>Interactive Avatar Slot</strong>
          <div class="notice" style="margin-top: 0.4rem;">
            LiveKit + Synthesia WebRTC stream mounts here
          </div>
        </div>
      </div>
      <div id="avatar-audio" hidden></div>
      <div id="concierge-controls"></div>
    </aside>
  </div>
`;

const galleryPane = document.getElementById("gallery-pane")!;
const avatarVideoEl = document.getElementById("avatar-video")!;
const avatarAudioEl = document.getElementById("avatar-audio")!;
const avatarPlaceholderEl = document.getElementById("avatar-placeholder")!;
const controlsPane = document.getElementById("concierge-controls")!;

function syncAvatarPlaceholder(): void {
  const hasVideo = avatarVideoEl.querySelector("video, canvas") !== null;
  state.hasRemoteVideo = hasVideo;
  avatarPlaceholderEl.hidden = hasVideo;
}

const videoObserver = new MutationObserver(() => {
  syncAvatarPlaceholder();
});
videoObserver.observe(avatarVideoEl, { childList: true, subtree: true });
syncAvatarPlaceholder();

const livekitClient = new ConciergeClient({
  tokenEndpoint: "/token",
  roomName: "requies-demo",
  topic: "requies.ui",
  videoContainer: avatarVideoEl,
  audioContainer: avatarAudioEl,
  onStateChange: (nextState, detail) => {
    if (nextState === "connecting" || nextState === "reconnecting" || nextState === "connected") {
      isDisconnecting = false;
    }
    state.connectionState = nextState;
    state.connectionDetail = detail ?? nextState;
    if (nextState === "disconnected") {
      isDisconnecting = false;
      syncAvatarPlaceholder();
    }
    render();
  },
  onUIEvent: (event) => {
    applyValidatedUIEvent(event);
  },
  onInvalidPayload: (_rawText, topic) => {
    state.invalidPayloadCount += 1;
    const suffix = topic ? ` on ${escapeHtml(topic)}` : "";
    state.lastStatus = `Ignored invalid payload${suffix} (${state.invalidPayloadCount})`;
    render();
  },
});

function applyValidatedUIEvent(event: ConciergeUIEvent): void {
  switch (event.type) {
    case "curate": {
      state.visibleSlugs =
        event.slugs.length > 0 ? event.slugs : HOTELS.map((hotel) => hotel.slug);
      state.lastStatus = `Curated ${state.visibleSlugs.length} hotels`;
      break;
    }
    case "focus": {
      state.focusedSlug = event.slug;
      state.focusedSection = event.section ?? "overview";
      if (!state.visibleSlugs.includes(event.slug)) {
        state.visibleSlugs = [...state.visibleSlugs, event.slug];
      }
      state.lastStatus = `Focused ${event.slug} (${state.focusedSection})`;
      break;
    }
    case "compare": {
      state.compareSlugs = event.slugs;
      state.lastStatus = `Comparing ${event.slugs.length} hotels`;
      break;
    }
    case "stage_inquiry": {
      state.inquiryDraft = {
        slug: event.slug,
        roomType: event.roomType,
        checkIn: event.checkIn,
        nights: event.nights,
        guests: event.guests,
        notes: event.notes,
      };
      state.focusedSlug = event.slug;
      state.lastStatus = `Staged inquiry for ${event.slug} (awaiting confirmation)`;
      break;
    }
  }

  render();
}

function applyUIEvent(raw: unknown): void {
  const event: ConciergeUIEvent | null = parseConciergeUIEvent(raw);
  if (!event) {
    state.lastStatus = "Ignored malformed UI event";
    render();
    return;
  }
  applyValidatedUIEvent(event);
}

/** Lists what a focused hotel offers in one section; the overview adds nothing. */
function sectionHtml(hotel: Hotel, section: string | null): string {
  if (section !== "rooms" && section !== "dining" && section !== "wellness") return "";
  const items = hotel[section]
    .map(
      (item) =>
        `<li><strong>${escapeHtml(item.name)}</strong>: ${escapeHtml(item.description)}</li>`
    )
    .join("");
  return `<ul class="notice">${items}</ul>`;
}

function render(): void {
  const activeId =
    document.activeElement instanceof HTMLElement ? document.activeElement.id : null;

  const visible = HOTELS.filter((p) => state.visibleSlugs.includes(p.slug));
  const compared = state.compareSlugs
    .map(findHotel)
    .filter((p): p is Hotel => Boolean(p));

  const draftHotel = state.inquiryDraft
    ? findHotel(state.inquiryDraft.slug)
    : undefined;

  galleryPane.innerHTML = `
    <div class="eyebrow">Fictional hotels, for demonstration only</div>
    <h1>Requies</h1>
    <p class="subtitle">
      Interactive voice-and-avatar UI prototype. Commands arrive over a typed LiveKit
      data channel and can only curate, focus, compare, or stage an inquiry draft.
    </p>

    <div class="grid">
      ${visible
        .map((p) => {
          const isFocused = state.focusedSlug === p.slug;
          const sectionNote = isFocused ? sectionHtml(p, state.focusedSection) : "";
          return `
            <article class="card ${isFocused ? "is-focused" : ""}" data-slug="${escapeHtml(p.slug)}">
              <div class="eyebrow">${escapeHtml(p.region)} · ${escapeHtml(p.setting)}</div>
              <h2>${escapeHtml(p.name)}</h2>
              <div class="meta">${escapeHtml(p.location)} · Best: ${escapeHtml(p.bestSeason)}</div>
              <p>${escapeHtml(p.tagline)}</p>
              ${sectionNote}
            </article>
          `;
        })
        .join("")}
    </div>

    ${
      compared.length > 0
        ? `
      <section class="compare-strip">
        <div class="eyebrow">Side-by-Side Comparison</div>
        <div class="grid" style="margin-top: 0.75rem;">
          ${compared
            .map(
              (p) => `
            <div class="card">
              <strong>${escapeHtml(p.name)}</strong>
              <div class="meta">${escapeHtml(p.location)}</div>
              <div class="notice">Rooms: ${escapeHtml(p.rooms.map((room) => room.name).join(", "))}</div>
            </div>
          `
            )
            .join("")}
        </div>
      </section>
    `
        : ""
    }
  `;

  const isLive = state.connectionState === "connected" && !isDisconnecting;
  const isBusy =
    state.connectionState === "connecting" ||
    state.connectionState === "reconnecting" ||
    isDisconnecting;

  const draft = state.inquiryDraft;
  const draftHtml = draft
    ? `
        <p style="margin: 0.5rem 0;">
          <strong>${escapeHtml(draftHotel?.name ?? draft.slug)}</strong><br />
          ${escapeHtml(draft.roomType)} · ${draft.guests} guests
          ${draft.nights ? `· ${draft.nights} nights` : ""}
        </p>
        ${draft.notes ? `<div class="notice">Notes: ${escapeHtml(draft.notes)}</div>` : ""}
        <button id="confirm-inquiry" class="primary" style="margin-top: 0.75rem; width: 100%;">
          Review & Request Concierge Callback
        </button>
      `
    : `<p class="notice">No itinerary staged yet.</p>`;

  controlsPane.innerHTML = `
    <div class="sim-controls">
      <div class="eyebrow">LiveKit Session · ${escapeHtml(state.connectionState)}</div>
      <div class="notice">${escapeHtml(state.connectionDetail)}</div>
      ${
        isLive || isBusy
          ? `<button id="lk-disconnect" data-session-action="true" ${isDisconnecting ? "disabled" : ""}>Disconnect</button>`
          : `<button id="lk-connect" class="primary" data-session-action="true">Connect Concierge</button>`
      }
      <button id="lk-mic" ${!isLive ? "disabled" : ""}>
        ${state.micEnabled ? "Mute Microphone" : "Unmute Microphone"}
      </button>
    </div>

    <div class="notice" style="margin-top: 1rem;">${escapeHtml(state.lastStatus)}</div>

    <div class="sim-controls" style="margin-top: 1rem;">
      <div class="eyebrow">Offline Simulator</div>
      <button id="sim-curate">Show Asia (Yakushima & Raja Ampat)</button>
      <button id="sim-focus">Focus Atacama (Rooms)</button>
      <button id="sim-compare">Compare Yakushima, Obudu & Lofoten</button>
      <button id="sim-stage" class="primary">Draft an Obudu Inquiry</button>
      <button id="sim-reset">Show All Hotels</button>
    </div>

    <div class="drawer" style="margin-top: 1rem;">
      <div class="eyebrow">Staged Inquiry (Human Approval Required)</div>
      ${draftHtml}
    </div>
  `;

  document.getElementById("lk-connect")?.addEventListener("click", () => {
    isDisconnecting = false;
    sessionId += 1;
    const currentSession = sessionId;
    const attempt = ++connectAttempt;
    pendingSessionFocus = true;
    void livekitClient.connect(state.micEnabled).catch((err) => {
      if (currentSession !== sessionId || attempt !== connectAttempt) return;
      state.lastStatus = err instanceof Error ? err.message : "Failed to connect";
      render();
    });
  });

  document.getElementById("lk-disconnect")?.addEventListener("click", () => {
    if (isDisconnecting) return;
    isDisconnecting = true;
    sessionId += 1;
    connectAttempt += 1;
    state.connectionState = "disconnected";
    state.connectionDetail = "Disconnecting...";
    pendingSessionFocus = true;
    render();
    void livekitClient.disconnect().finally(() => {
      isDisconnecting = false;
      render();
    });
  });

  document.getElementById("lk-mic")?.addEventListener("click", () => {
    if (isDisconnecting || state.connectionState !== "connected") return;
    const currentSession = sessionId;
    const attempt = ++micToggleAttempt;
    const next = !state.micEnabled;
    void livekitClient
      .setMicrophoneEnabled(next)
      .then(() => {
        if (isDisconnecting || currentSession !== sessionId || attempt !== micToggleAttempt) {
          return;
        }
        state.micEnabled = next;
        state.lastStatus = next ? "Microphone enabled" : "Microphone muted";
        render();
      })
      .catch((err) => {
        if (isDisconnecting || currentSession !== sessionId || attempt !== micToggleAttempt) {
          return;
        }
        state.lastStatus =
          err instanceof Error ? err.message : "Failed to update microphone";
        render();
      });
  });

  document.getElementById("sim-curate")?.addEventListener("click", () => {
    applyUIEvent({
      type: "curate",
      region: "Asia",
      slugs: ["requies-yakushima", "requies-raja-ampat"],
    });
  });

  document.getElementById("sim-focus")?.addEventListener("click", () => {
    applyUIEvent({
      type: "focus",
      slug: "requies-atacama",
      section: "rooms",
    });
  });

  document.getElementById("sim-compare")?.addEventListener("click", () => {
    applyUIEvent({
      type: "compare",
      slugs: ["requies-yakushima", "requies-obudu", "requies-lofoten"],
    });
  });

  document.getElementById("sim-stage")?.addEventListener("click", () => {
    applyUIEvent({
      type: "stage_inquiry",
      slug: "requies-obudu",
      roomType: "Mist Cottage",
      nights: 4,
      guests: 2,
      notes: "Transfer from Calabar, late check-out",
    });
  });

  document.getElementById("sim-reset")?.addEventListener("click", () => {
    state.visibleSlugs = HOTELS.map((p) => p.slug);
    state.focusedSlug = null;
    state.focusedSection = null;
    state.compareSlugs = [];
    state.lastStatus = "Reset gallery";
    render();
  });

  document.getElementById("confirm-inquiry")?.addEventListener("click", () => {
    state.lastStatus = "Callback request queued locally (no external booking sent)";
    render();
  });

  if (pendingSessionFocus) {
    const sessionBtn = controlsPane.querySelector<HTMLButtonElement>(
      "[data-session-action='true']"
    );
    if (sessionBtn && !sessionBtn.disabled) {
      pendingSessionFocus = false;
      sessionBtn.focus();
    }
  } else if (activeId) {
    document.getElementById(activeId)?.focus();
  }
}

render();