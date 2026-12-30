export type Severity = "HIGH" | "MEDIUM" | "LOW";

export interface Rule {
  id: string;
  name: string;
  severity: Severity;
  fix: string;
  query: string;
}

export interface Finding {
  policyId: string;
  policy: string;
  severity: Severity;
  address: string;
  reason: string;
  fix: string;
}

interface Counts {
  high: number;
  medium: number;
  low: number;
}

export interface CheckSummary extends Counts {
  id: number;
  createdAt: string;
  plan: string;
}

export interface Report extends CheckSummary {
  resources: number;
  policies: number;
  findings: Finding[];
}

// request sends a call to the Go server and turns an error answer into an exception.
async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error("The server does not answer. Is PlanWarden still running?");
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? `The server answered with ${response.status}.`);
  return body as T;
}

export const getRules = () => request<Rule[]>("/api/rules");
export const getChecks = () => request<CheckSummary[]>("/api/checks");
export const getCheck = (id: number) => request<Report>(`/api/checks/${id}`);
export const deleteCheck = (id: number) => request<void>(`/api/checks/${id}`, { method: "DELETE" });

export const checkPlan = (name: string, plan: Blob) =>
  request<Report>(`/api/checks?name=${encodeURIComponent(name)}`, { method: "POST", body: plan });

export async function checkSample(name: string): Promise<Report> {
  const response = await fetch(`/samples/${name}`);
  if (!response.ok) throw new Error("The sample plan could not be loaded.");
  return checkPlan(name, await response.blob());
}
