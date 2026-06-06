import { expect, test } from "bun:test";
import { SERVER_VERSION } from "../src/index";

test("server package exposes a version constant", () => {
  expect(SERVER_VERSION).toBe("0.1.0");
});
