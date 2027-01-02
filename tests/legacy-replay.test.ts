import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {legacyReplayContract} from "../scripts/replay_contract.ts";

test("legacy recordings: 78 cases match the pre-refactor and V8 main commits (physics, inputs, codec)",()=>{
  const expected: unknown = JSON.parse(readFileSync(new URL("./fixtures/legacy-replays.json",import.meta.url),"utf8"));
  assert.deepEqual(legacyReplayContract(), expected);
});
