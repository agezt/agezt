// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";

afterEach(cleanup);

describe("Table", () => {
  it("names itself with a caption and scopes its column headers", () => {
    render(
      <Table caption="Standing orders">
        <TableHead>
          <TableHeaderRow>
            <TableHeaderCell>Status</TableHeaderCell>
          </TableHeaderRow>
        </TableHead>
        <TableBody>
          <TableRow>
            <TableCell>active</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(screen.getByRole("table", { name: "Standing orders" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Status" }).getAttribute("scope")).toBe("col");
  });

  it("wraps the table in a positioned horizontal scroll frame", () => {
    render(
      <Table caption="Framed">
        <TableBody>
          <TableRow>
            <TableCell>a</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    const frame = screen.getByRole("table", { name: "Framed" }).parentElement!;
    expect(frame.tagName).toBe("DIV");
    expect(frame.className).toContain("relative");
    expect(frame.className).toContain("overflow-x-auto");
  });
});
