/** `/api/v1` as a test calls it: signed in, JSON in and out. */

import fs from "node:fs";
import path from "node:path";
import { expect, type APIRequestContext } from "@playwright/test";
import { API_USER } from "./seed";

export async function client(
  request: APIRequestContext,
  { email, password }: { email: string; password: string } = API_USER,
) {
  const res = await request.post("/api/v1/session", {
    data: { email, password },
  });
  expect(res.status(), await res.text()).toBe(200);
  const headers = { Authorization: `Bearer ${(await res.json()).token}` };
  const call =
    (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE") =>
    async (path: string, data?: object) => {
      const r = await request.fetch(`/api/v1${path}`, {
        method,
        headers,
        data,
      });
      const text = await r.text();
      return { status: r.status(), body: text ? JSON.parse(text) : null };
    };
  return {
    get: call("GET"),
    post: call("POST"),
    patch: call("PATCH"),
    put: call("PUT"),
    delete: call("DELETE"),
  };
}

type Schema = {
  $ref?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
};

/** Every object in `value` has exactly the keys the contract declares. */
export function expectContract(name: string, value: unknown) {
  const schemas = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "docs/api-v1.openapi.json"),
      "utf8",
    ),
  ).components.schemas as Record<string, Schema>;

  const visit = (schema: Schema, at: unknown, where: string): void => {
    if (schema.$ref) {
      return visit(schemas[schema.$ref.split("/").at(-1)!], at, where);
    }
    if (at === null) return;
    if (schema.items) {
      (at as unknown[]).forEach((x, i) =>
        visit(schema.items!, x, `${where}[${i}]`),
      );
    }
    if (schema.properties) {
      expect(Object.keys(at as object).sort(), where).toEqual(
        [...schema.required!].sort(),
      );
      for (const [key, s] of Object.entries(schema.properties)) {
        visit(s, (at as Record<string, unknown>)[key], `${where}.${key}`);
      }
    }
  };
  visit({ $ref: name }, value, name);
}
