import { describe, expect, it } from "vitest";
import { columnsByMaster, moveMasterBlock, moveWithinMaster } from "./grid-master";

const owners: Record<string, string | undefined> = {
  Id: undefined,
  FirstName: undefined,
  "Orders.Id": "Orders",
  "Orders.Status": "Orders",
  "Orders.Count()": "Orders",
  "Address.City": "Address",
};
const ownerOf = (column: string) => owners[column];

describe("master ordering", () => {
  it("keeps one contiguous block per master, placed where its first column was", () => {
    const interleaved = ["Orders.Id", "Id", "Address.City", "Orders.Status", "FirstName"];
    expect(columnsByMaster(interleaved, ownerOf)).toEqual(["Orders.Id", "Orders.Status", "Id", "FirstName", "Address.City"]);
  });

  it("refuses to move a field out of its master, and reorders inside it", () => {
    const columns = ["Id", "Orders.Id", "Orders.Status", "Orders.Count()"];
    expect(moveWithinMaster(columns, ownerOf, "Orders.Status", "Id")).toBeNull();
    expect(moveWithinMaster(columns, ownerOf, "Orders.Count()", "Orders.Id")).toEqual(["Id", "Orders.Count()", "Orders.Id", "Orders.Status"]);
  });

  it("moves a whole master block to another master's position", () => {
    const columns = ["Id", "FirstName", "Orders.Id", "Orders.Status", "Address.City"];
    expect(moveMasterBlock(columns, ownerOf, "Orders", undefined)).toEqual(["Orders.Id", "Orders.Status", "Id", "FirstName", "Address.City"]);
    expect(moveMasterBlock(columns, ownerOf, "Address", "Orders")).toEqual(["Id", "FirstName", "Address.City", "Orders.Id", "Orders.Status"]);
  });
});
