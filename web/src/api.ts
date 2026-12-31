export type Severity = "HIGH" | "MEDIUM" | "LOW";

export interface Rule {
  id: string;
  name: string;
  severity: Severity;
  fix: string;
  code?: string;
  query: string;
}

export interface Finding {
  policyId: string;
  policy: string;
  severity: Severity;
  address: string;
  reason: string;
  fix: string;
  status: "new" | "old" | "fixed"; // compared with the cloud before the change
}

export type Action = "create" | "update" | "replace" | "delete" | "keep";

// Item is one resource on the map.
export interface Item {
  address: string;
  type: string;
  action: Action;
  access?: string; // what the internet can reach, for example "port 22"
}

export interface QueryResult {
  columns: string[];
  rows: string[][];
  more: boolean;
}

// Plan is a plan file that stays in the browser, so that the editor can use it.
export interface Plan {
  name: string;
  text: string;
}

export interface Counts {
  high: number;
  medium: number;
  low: number;
}

export interface CheckSummary extends Counts {
  id: number;
  createdAt: string;
  plan: string;
}

// Sample is one example plan that comes with PlanWarden.
export interface Sample extends Counts {
  id: string;
  title: string;
  area: string;
  about: string;
  resources: number;
}

export interface Report extends CheckSummary {
  resources: number;
  policies: number;
  findings: Finding[];
  fixed: Finding[]; // problems that the change removes
  items: Item[];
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

export const checkPlan = (plan: Plan) =>
  request<Report>(`/api/checks?name=${encodeURIComponent(plan.name)}`, { method: "POST", body: plan.text });

// Review is what the GitHub action would say about a plan.
export interface Review {
  stop: boolean;
  report: Report;
}

export const reviewPlan = (plan: Plan, failOn: Severity) =>
  request<Review>(`/api/review?failOn=${failOn}&name=${encodeURIComponent(plan.name)}`, { method: "POST", body: plan.text });

// The plan is already JSON text, so it is put into the body as it is.
export const tryQuery = (sql: string, plan: Plan) =>
  request<QueryResult>("/api/query", { method: "POST", body: `{"sql": ${JSON.stringify(sql)}, "plan": ${plan.text}}` });

export const getSamples = () => request<Sample[]>("/api/samples");

export const sampleName = (id: string) => `${id}.json`;

export async function loadSample(id: string): Promise<Plan> {
  const response = await fetch(`/samples/${id}/plan.json`);
  if (!response.ok) throw new Error("The sample plan could not be loaded.");
  return { name: sampleName(id), text: await response.text() };
}
