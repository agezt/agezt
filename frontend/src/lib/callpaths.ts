/** The files a call names when it reads several at once (`paths`), as one line. */
export function callPaths(args: unknown): string {
  const input = args as { path?: unknown; paths?: unknown } | null | undefined;
  if (!Array.isArray(input?.paths)) return "";
  return [input.path, ...input.paths].filter((p) => typeof p === "string" && p.trim()).join(", ");
}
