import { authHeaders } from "@/app/api";
import type { ConsoleErrorResponse } from "@/app/api/types.generated";

// transcribeAudio uploads a recorded clip to the webui /api/transcribe route and
// returns the recognised text. The daemon hands the audio to its configured STT
// backend (the same one `agt transcribe` and the OpenAI-API surface use). Throws
// with the server's message on failure — notably a clear "not configured" when no
// STT endpoint is set, so the caller can tell the user voice isn't set up.
export async function transcribeAudio(blob: Blob, name = "clip"): Promise<string> {
  // Services read the format off the name, and Safari records mp4, not webm.
  const kind = /^audio\/([a-z0-9]+)/.exec(blob.type)?.[1] ?? "webm";
  const filename = `${name}.${kind === "mp4" ? "m4a" : kind}`;
  const form = new FormData();
  form.append("file", blob, filename);
  // No explicit Content-Type: the browser sets multipart/form-data with the
  // boundary. Auth uses a bearer header like other fetch-based webui calls.
  const res = await fetch("/api/transcribe", { method: "POST", headers: authHeaders(), body: form });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      // The console's error envelope: the console's OWN row, from the
      // generated catalogue — this view names no field of it by hand.
      const j = (await res.json()) as ConsoleErrorResponse;
      if (j?.error) msg = String(j.error);
    } catch {
      /* no JSON body */
    }
    throw new Error(msg);
  }
  const j = await res.json();
  return String(j?.text ?? "");
}
