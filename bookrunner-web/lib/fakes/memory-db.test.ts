import { describe } from "vitest";
import { describeDbContract } from "../db/db-contract";
import { createMemoryDb, createMemoryStore } from "./memory-db";

describe("fakes › memory db passes the same Db contract tests as the real db", () => {
  describeDbContract(async () => {
    const store = createMemoryStore();
    return {
      db: createMemoryDb({ store, userId: "user-a" }),
      otherUserDb: createMemoryDb({ store, userId: "user-b" }),
    };
  });
});
