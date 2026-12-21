import { describe, expect, it } from "vitest";
import {
  ACP_COPY_COMMAND_TITLE,
  ACP_COPY_INSTALL_TITLE,
  ACP_DEFAULT_TITLE,
  ACP_DESCRIPTION,
  ACP_DOCS_LABEL,
  ACP_DOCS_TITLE,
  ACP_EMPTY_HINT,
  ACP_EMPTY_TITLE,
  ACP_HOST_DEFAULT_PREFIX,
  ACP_HOST_HINT,
  ACP_HOST_NO_DEFAULT_HINT,
  ACP_HOST_NO_DEFAULT_SUFFIX,
  ACP_HOST_TITLE,
  ACP_INSTALLED_LABEL,
  ACP_MISSING_LABEL,
  ACP_REFRESH_TITLE,
  ACP_STAT_CATALOG,
  ACP_STAT_INSTALLED,
  ACP_STAT_MISSING,
  ACP_TITLE,
  acpCensus,
  acpCopiedToast,
  acpHostSummary,
  acpInstalledTone,
  acpMissingTone,
  acpUsageHint,
  type ACPInventory,
} from "@/lib/acp";

const inv: ACPInventory = {
  os: "linux",
  agents: [
    { slug: "codex", name: "Codex", bin: "codex", command: "codex", description: "", installed: true, active: true },
    { slug: "gemini", name: "Gemini", bin: "gemini", command: "gemini", description: "", installed: false, active: false },
  ],
  installed_count: 1,
  missing_count: 1,
};

describe("acp helpers", () => {
  it("counts installed and missing agents", () => {
    expect(acpCensus(inv)).toEqual({ total: 2, installed: 1, missing: 1 });
    expect(
      acpCensus({
        ...inv,
        agents: [
          ...inv.agents,
          { slug: "claude", name: "Claude", bin: "claude", command: "claude", description: "", installed: false, active: false },
        ],
      }),
    ).toEqual({ total: 3, installed: 1, missing: 2 });
    expect(acpCensus(null)).toEqual({ total: 0, installed: 0, missing: 0 });
  });

  it("explains active, installed, and missing usage", () => {
    expect(acpUsageHint({ slug: "codex", name: "Codex", bin: "codex", command: "codex", description: "", installed: true, active: true })).toContain("Default ACP agent");
    expect(acpUsageHint({ slug: "gemini", name: "Gemini", bin: "gemini", command: "gemini", description: "", installed: true, active: false })).toContain('agent="gemini"');
    expect(acpUsageHint({ slug: "claude", name: "Claude", bin: "claude", command: "claude", description: "", installed: false, active: false, install: "npm i -g claude" })).toBe("Install: npm i -g claude");
  });
});

describe("the acp display rules (V2-3g-4)", () => {
  it("carries the one-copy words both shells read", () => {
    expect(ACP_TITLE).toBe("ACP Agents");
    expect(ACP_DESCRIPTION).toContain("Agent Client Protocol");
    expect(ACP_REFRESH_TITLE).toBe("Re-scan host");
    expect(ACP_EMPTY_TITLE).toBe("No ACP agents in the catalog");
    expect(ACP_EMPTY_HINT).toBe("The catalog is empty.");
    expect(ACP_DEFAULT_TITLE).toBe("Configured default ACP agent");
    expect(ACP_INSTALLED_LABEL).toBe("installed");
    expect(ACP_MISSING_LABEL).toBe("missing");
    expect(ACP_COPY_COMMAND_TITLE).toBe("Copy launch command");
    expect(ACP_COPY_INSTALL_TITLE).toBe("Copy install command");
    expect(ACP_DOCS_LABEL).toBe("docs");
    expect(ACP_DOCS_TITLE).toBe("Open docs");
    expect(ACP_STAT_CATALOG).toBe("catalog");
    expect(ACP_STAT_INSTALLED).toBe("installed");
    expect(ACP_STAT_MISSING).toBe("missing");
    expect(ACP_HOST_TITLE).toBe("Host & usage");
    expect(ACP_HOST_DEFAULT_PREFIX).toBe("default: ");
    expect(ACP_HOST_NO_DEFAULT_HINT).toContain("AGEZT_ACP_AGENT_CMD");
    expect(ACP_HOST_HINT).toContain("AGEZT_ACP_AGENT_CMD");
    expect(ACP_HOST_HINT).toContain('acp_agent agent="<slug>"');
  });

  it("toasts what was copied", () => {
    expect(acpCopiedToast("command")).toBe("command copied");
    expect(acpCopiedToast("install command")).toBe("install command copied");
  });

  it("summarises the host disclosure and flags a missing default", () => {
    expect(acpHostSummary(null)).toBe("Host & usage");
    expect(acpHostSummary({ ...inv, active_command: "" })).toBe(
      `Host & usage${ACP_HOST_NO_DEFAULT_SUFFIX}`,
    );
    expect(acpHostSummary({ ...inv, active_command: "gemini --acp" })).toBe("Host & usage");
    expect(ACP_HOST_NO_DEFAULT_SUFFIX).toBe(" · no default agent configured");
  });

  it("tones the installed and missing tiles from their counts", () => {
    expect(acpInstalledTone(0)).toBe("muted");
    expect(acpInstalledTone(1)).toBe("good");
    expect(acpMissingTone(0)).toBe("muted");
    expect(acpMissingTone(1)).toBe("bad");
  });

  it("says Not installed when a missing agent carries no install command", () => {
    const a = { slug: "x", name: "X", bin: "", command: "", description: "", installed: false, active: false };
    expect(acpUsageHint(a)).toBe("Not installed on this host.");
    expect(acpCensus({ ...inv, agents: [] })).toEqual({ total: 0, installed: 0, missing: 0 });
  });
});
