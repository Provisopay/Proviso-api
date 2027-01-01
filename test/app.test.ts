import { expect, it } from "vitest";
import { buildApp } from "../src/app.ts";

it("reports healthy", async () => {
  const response = await buildApp().inject("/v1/health");
  expect(response.statusCode).toBe(200);
});

it("says so when a route is not built", async () => {
  const response = await buildApp().inject("/v1/me/tasks");
  expect(response.statusCode).toBe(501);
});
