import { expect, it } from "vitest";
import { slotKey } from "../playground/ordering/ten-slot-feasibility/slotKey";

it("实验十槽位封顶不越入相邻逻辑层，零和负层保留", () => {
  expect([slotKey(-1, 0), slotKey(0, 0), slotKey(2, 9), slotKey(2, 10), slotKey(2, 27), slotKey(3, 0)])
    .toEqual([-10, 0, 29, 29, 29, 30]);
});
