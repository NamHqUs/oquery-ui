import { describe, expect, it } from "vitest";
import { extractStatement } from "./langgraph-chat-adapter";

describe("extractStatement", () => {
  it("returns the block labelled for the current mode when several blocks exist", () => {
    const reply = "Example:\n```sql\nSELECT 1\n```\nOQuery version:\n```oquery\nProducts: Id\n```";

    expect(extractStatement(reply, "oquery")).toBe("Products: Id");
    expect(extractStatement(reply, "sql")).toBe("SELECT 1");
  });

  it("does not apply a block labelled for the other mode", () => {
    expect(extractStatement("```sql\nSELECT 1\n```", "oquery")).toBeNull();
  });

  it("returns null when the reply has no code block, such as a connection error message", () => {
    expect(extractStatement("The AI assistant could not reach the language model", "sql")).toBeNull();
  });
});
