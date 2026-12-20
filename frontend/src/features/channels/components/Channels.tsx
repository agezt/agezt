// Channels.tsx — re-exports the page + the shared channel types and constants.
// V2-3g-3 moved the view types and POPULAR_CHANNELS UP to `lib/channels.ts`
// (the V2 surface and the legacy page read the same copy); the public surface
// is preserved so consumers (nav.tsx, tests) don't change.

export { Channels } from "./page";
export { POPULAR_CHANNELS } from "@/lib/channels";
export type {
  ChannelField,
  ChannelAccount,
  ChannelRow,
  MediaCaps,
  ChannelProbe,
} from "@/lib/channels";
