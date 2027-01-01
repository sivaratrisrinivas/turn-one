import {getLeagueMode} from "./league.ts";
import type { GameMode, InputState, LaunchQuality, TrackId } from "./types.ts";
import { CHAMPIONSHIP_TRACK_IDS, getDailyMode, getFreePracticeMode, getPracticeMode } from "./tracks.ts";

const CODEC_V1 = 1;
const CODEC_V2 = 2;
const CODEC_V3 = 3;
const CODEC_V4 = 4;
const DATE_EPOCH_UTC = Date.UTC(2020, 0, 1);
const LEGACY_MAX_TICKS = 1200;
const MAX_TICKS = 3600; // A full three-turn course at minimum speed is under 60 seconds.

const V1_TRACK_TABLE: TrackId[] = ["monza-t1", "spa-la-source", "singapore-wet"];

const LAUNCH_TO_CODE: Record<LaunchQuality, number> = {
  normal: 0,
  perfect: 1,
  bog: 2,
};

const CODE_TO_LAUNCH: LaunchQuality[] = ["normal", "perfect", "bog"];

export function packInput(input: InputState): number {
  let bits = 0;
  if (input.left) bits |= 1;
  if (input.right) bits |= 2;
  if (input.brake) bits |= 4;
  if (input.throttle) bits |= 8;
  return bits;
}

export function unpackInput(bits: number): InputState {
  return {
    left: (bits & 1) !== 0,
    right: (bits & 2) !== 0,
    brake: (bits & 4) !== 0,
    throttle: (bits & 8) !== 0,
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
  return b64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(str: string): Uint8Array | null {
  if (!str || str.length > 5000 || !/^[A-Za-z0-9_-]+$/.test(str)) {
    return null;
  }
  const padLen = (4 - (str.length % 4)) % 4;
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  try {
    if (typeof atob === "function") {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, "base64"));
  } catch {
    return null;
  }
}

export function rleEncodeInputs(inputs: number[]): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < inputs.length) {
    const val = inputs[i] & 0x0f;
    let count = 1;
    while (i + count < inputs.length && (inputs[i + count] & 0x0f) === val && count < 16) {
      count += 1;
    }
    out.push(((count - 1) << 4) | val);
    i += count;
  }
  return new Uint8Array(out);
}

export function rleDecodeInputs(bytes: Uint8Array, expectedTicks?: number): number[] | null {
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    const val = b & 0x0f;
    const count = ((b >> 4) & 0x0f) + 1;
    if (out.length + count > MAX_TICKS) return null;
    for (let k = 0; k < count; k++) {
      out.push(val);
    }
  }
  if (expectedTicks !== undefined && out.length !== expectedTicks) {
    return null;
  }
  return out;
}

export function encodeInputStream(inputs: number[]): string {
  return bytesToBase64Url(rleEncodeInputs(inputs));
}

export function decodeInputStream(encoded: string): number[] | null {
  const bytes = base64UrlToBytes(encoded);
  if (!bytes) return null;
  return rleDecodeInputs(bytes);
}

function dateStrToDays(dateStr: string): number {
  const parts = dateStr.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  const utc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.max(0, Math.min(65535, Math.floor((utc - DATE_EPOCH_UTC) / 86400000)));
}

function daysToDateStr(days: number): string {
  const d = new Date(DATE_EPOCH_UTC + days * 86400000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export interface DecodedGhostChallenge {
  mode: GameMode;
  finishTimeMs: number;
  launchQuality: LaunchQuality;
  inputs: number[];
}

export function encodeGhostChallenge(
  mode: GameMode,
  finishTimeSeconds: number,
  inputs: number[],
  launchQuality: LaunchQuality = "normal"
): string {
  const clippedInputs = inputs.slice(0, MAX_TICKS);
  const rle = rleEncodeInputs(clippedInputs);
  const isPractice = mode.kind !== "daily";
  const trackIdx = Math.max(0, CHAMPIONSHIP_TRACK_IDS.indexOf(mode.trackId));
  const launchCode = LAUNCH_TO_CODE[launchQuality] ?? 0;
  // Byte 1: bit 0 = isPractice, bits 1..4 = trackIdx (0..15), bits 5..6 = launchCode (0..2)
  const isNew = mode.kind === "free-practice" || (mode.kind === "daily" && mode.route === "three-turn");
  const flags = (isPractice ? 1 : 0) | ((trackIdx & 0x0f) << 1) | ((launchCode & 0x03) << 5) | (mode.kind === "free-practice" ? 0x80 : 0);
  const finishMs = Math.max(0, Math.min(65535, Math.round(finishTimeSeconds * 1000)));
  const totalTicks = clippedInputs.length;

  const headerLen = mode.kind==="league" ? 7 : isPractice ? 6 : 8;
  const buf = new Uint8Array(headerLen + rle.length);
  let offset = 0;

  buf[offset++] = mode.kind==="league" ? CODEC_V4 : isNew ? CODEC_V3 : CODEC_V2;
  buf[offset++] = flags;
  buf[offset++] = (finishMs >> 8) & 0xff;
  buf[offset++] = finishMs & 0xff;

  if (mode.kind==="league")buf[offset++]=mode.chapter;
  if (mode.kind === "daily") {
    const days = dateStrToDays(mode.dateStr);
    buf[offset++] = (days >> 8) & 0xff;
    buf[offset++] = days & 0xff;
  }

  buf[offset++] = (totalTicks >> 8) & 0xff;
  buf[offset++] = totalTicks & 0xff;

  buf.set(rle, offset);
  return bytesToBase64Url(buf);
}

export function decodeGhostChallenge(encoded: string): DecodedGhostChallenge | null {
  const bytes = base64UrlToBytes(encoded);
  if (!bytes || bytes.length < 7) return null;

  let offset = 0;
  const version = bytes[offset++];
  if (version !== CODEC_V1 && version !== CODEC_V2 && version !== CODEC_V3 && version !== CODEC_V4) return null;

  const flags = bytes[offset++];
  const isPractice = (flags & 1) === 1;
  const freePractice=version===CODEC_V3 && Boolean(flags & 0x80);
  if (freePractice && !isPractice) return null;
  if (version===CODEC_V3 && isPractice && !freePractice) return null;

  let trackId: TrackId | undefined;
  let launchQuality: LaunchQuality = "normal";

  if (version === CODEC_V1) {
    const trackIdx = (flags >> 1) & 0x07;
    trackId = V1_TRACK_TABLE[trackIdx];
  } else {
    const trackIdx = (flags >> 1) & 0x0f;
    trackId = CHAMPIONSHIP_TRACK_IDS[trackIdx];
    const launchCode = (flags >> 5) & 0x03;
    launchQuality = CODE_TO_LAUNCH[launchCode] ?? "normal";
  }

  if (!trackId) return null;

  const finishTimeMs = (bytes[offset++] << 8) | bytes[offset++];

  let mode: GameMode;
  if(version===CODEC_V4){
    if(!isPractice || (flags&0x80) || bytes.length<8)return null;
    const chapter=getLeagueMode(bytes[offset++]);
    if(!chapter || chapter.trackId!==trackId)return null;
    mode=chapter;
  } else if (isPractice) {
    mode = freePractice ? getFreePracticeMode(trackId) : getPracticeMode(trackId);
  } else {
    if (bytes.length < 9) return null;
    const days = (bytes[offset++] << 8) | bytes[offset++];
    const dateStr = daysToDateStr(days);
    mode = getDailyMode(dateStr,version===CODEC_V3?"three-turn":"classic");
    if (version===CODEC_V3 && mode.trackId!==trackId) return null;
  }

  const totalTicks = (bytes[offset++] << 8) | bytes[offset++];
  if (totalTicks <= 0 || totalTicks > (version >= CODEC_V3 ? MAX_TICKS : LEGACY_MAX_TICKS)) return null;

  const rleSlice = bytes.subarray(offset);
  const inputs = rleDecodeInputs(rleSlice, totalTicks);
  if (!inputs) return null;

  return {
    mode,
    finishTimeMs,
    launchQuality,
    inputs,
  };
}
