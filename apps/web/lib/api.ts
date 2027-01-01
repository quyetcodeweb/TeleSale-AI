import type { components } from "@tsai/contracts";
import { z } from "zod";

export type Profile = components["schemas"]["Profile"];
export type Credentials = components["schemas"]["LoginInput"];
const profile = z.object({ loginName: z.string() });
const challenge = z.object({ csrfToken: z.string() });
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfter = 60,
  ) {
    super(message);
  }
}
async function request(path: string, options: RequestInit = {}) {
  const response = await fetch("/api/v1" + path, {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(path === "/sync/push" ? 45000 : 10000),
    ...options,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new ApiFailure(
      response.status,
      error?.message ?? "Máy chủ chưa sẵn sàng.",
      Math.max(1, Number(response.headers.get("Retry-After")) || 60),
    );
  }
  return response;
}
export const downloadContacts = () =>
  spreadsheet("/contacts/export", "khach-hang.xlsx", { confirmed: true });
export const downloadReport = (filters: object) =>
  spreadsheet("/reports/export", "bao-cao.xlsx", {
    ...filters,
    includeContactDetails: false,
  });
async function spreadsheet(path: string, filename: string, body: object) {
  const { csrfToken } = challenge.parse(await call("/auth/csrf"));
  const response = await request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  if (!response.headers.get("content-type")?.includes("spreadsheetml.sheet"))
    throw Error();
  const blob = await response.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
export async function call(path: string, options: RequestInit = {}) {
  const response = await request(path, options);
  return response.status === 204 ? null : response.json();
}
export async function dashboard(): Promise<components["schemas"]["Demo"]> {
  return z
    .object({
      leads: z.number(),
      crmRetentionDays: z.number().int().positive().nullable(),
      privateCrm: z.boolean(),
      visits: z.number(),
      pending: z.number(),
      appointments: z.array(
        z.object({
          id: z.string(),
          leadId: z.string(),
          version: z.number(),
          dueAt: z.string(),
          time: z.string(),
          title: z.string(),
          detail: z.string(),
          done: z.boolean(),
        }),
      ),
    })
    .parse(await call("/dashboard"));
}
export async function current(): Promise<Profile | null> {
  try {
    return profile.parse(await call("/auth/me"));
  } catch (error) {
    if (error instanceof ApiFailure && error.status === 401) return null;
    throw error;
  }
}
export async function write(path: string, body?: object, method = "POST") {
  const { csrfToken } = challenge.parse(await call("/auth/csrf"));
  return call(path, {
    method,
    headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken },
    body: JSON.stringify(body ?? {}),
  });
}
export async function signIn(input: Credentials) {
  return profile.parse(await write("/auth/login", input));
}
export async function signOut() {
  await write("/auth/logout");
}
export function feedback(error: unknown) {
  return error instanceof ApiFailure
    ? error.message
    : "Chưa kết nối được máy chủ. Kiểm tra mạng và thử lại.";
}
