import type { InputState } from "./types.ts";

export type DriveKey = keyof Pick<InputState, "left" | "right" | "brake">;
export const blankInput = (): InputState => ({left: false, right: false, brake: false});

const KEY_BINDINGS: Readonly<Record<string, DriveKey | undefined>> = {
  arrowleft: "left", a: "left",
  arrowdown: "brake", s: "brake",
  arrowright: "right", d: "right",
};

export function driveKey(key: string): DriveKey | undefined {
  return KEY_BINDINGS[key.toLowerCase()];
}

export const PADDLES = [
  {key: "left", label: "◄ STEER", accessible: "Steer Left", practice: "Practice left"},
  {key: "brake", label: "BRAKE", accessible: "Brake", practice: "Practice brake"},
  {key: "right", label: "STEER ►", accessible: "Steer Right", practice: "Practice right"},
] satisfies readonly {key: DriveKey; label: string; accessible: string; practice: string}[];
