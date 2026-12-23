import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assertCan, can, PERMISSIONS, type Permission } from "./authz";
import { ROLES } from "./context";
import { Forbidden } from "./errors";

/** Row label in SECURITY.md §3.2 → permissions it covers. A new or renamed row fails the test. */
const ROWS: Record<string, Permission[]> = {
  "workspace:manage (settings, delete)": ["workspace:manage"],
  "member:invite / role:change / member:remove": ["member:invite", "role:change", "member:remove"],
  "connector:configure": ["connector:configure"],
  "project:create/update/archive": ["project:create", "project:update", "project:archive"],
  "project:read": ["project:read"],
  "campaign:create/run/cancel": ["campaign:create", "campaign:run", "campaign:cancel"],
  "campaign:read": ["campaign:read"],
  "lead:review (approve/reject/merge)": ["lead:review"],
  "lead:read": ["lead:read"],
  "supplier:create/update": ["supplier:create", "supplier:update"],
  "supplier:delete/archive/merge": ["supplier:delete", "supplier:archive", "supplier:merge"],
  "supplier:read": ["supplier:read"],
  "contact:read (phones/emails visible)": ["contact:read"],
  "interaction/follow_up:create": ["interaction:create", "follow_up:create"],
  "follow_up:update": ["follow_up:update"],
  "pipeline:move": ["pipeline:move"],
  "quote:create/update": ["quote:create", "quote:update"],
  "rating:create": ["rating:create"],
  "import:run": ["import:run"],
  "export:run (with contact data)": ["export:run"],
  "report:read/export": ["report:read", "report:export"],
  "audit:read": ["audit:read"],
  "ai:use / ai:configure": ["ai:use", "ai:configure"],
  "backup:run / workspace-export": ["backup:run", "workspace:export"],
};

function docRows(): string[][] {
  const doc = readFileSync("documentation/SECURITY.md", "utf8");
  const section = doc.split("### 3.2")[1]?.split("### 3.3")[0] ?? "";
  return section
    .split(/\r?\n/)
    .filter((l) => l.startsWith("|") && !l.startsWith("|---") && !l.startsWith("| Permission"))
    .map((l) =>
      l
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim()),
    );
}

describe("permission matrix equals SECURITY.md §3.2", () => {
  const rows = docRows();

  it("maps every documented row and every permission", () => {
    expect(rows.map((r) => r[0])).toEqual(Object.keys(ROWS));
    expect(Object.values(ROWS).flat().sort()).toEqual(Object.keys(PERMISSIONS).sort());
  });

  it("has identical cells", () => {
    for (const [label = "", ...cells] of rows) {
      const permissions = ROWS[label] ?? [];
      permissions.forEach((permission, i) => {
        ROLES.forEach((role, col) => {
          // "ai:use / ai:configure" rows carry one value per permission: "● / —".
          const parts = (cells[col] ?? "").split(" / ");
          const cell = parts.length > 1 ? (parts[i] ?? "") : (parts[0] ?? "");
          const expected = cell.startsWith("○") ? "own" : cell.startsWith("●") ? "yes" : "no";
          const actual = can({ role }, permission, { isOwn: true })
            ? can({ role }, permission)
              ? "yes"
              : "own"
            : "no";
          expect(actual, `${permission} / ${role}`).toBe(expected);
        });
      });
    }
  });

  it("assertCan throws Forbidden", () => {
    expect(() => assertCan({ role: "viewer" }, "supplier:update")).toThrow(Forbidden);
    expect(() => assertCan({ role: "owner" }, "workspace:manage")).not.toThrow();
  });
});
