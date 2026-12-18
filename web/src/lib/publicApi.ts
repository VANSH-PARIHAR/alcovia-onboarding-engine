// Public + student-app API client.

export type FormStatus = "valid" | "expired" | "used" | "invalid";

export interface FormInfo {
  status: FormStatus;
  studentFirstName?: string;
  expiresAt?: string;
}

export interface FormSubmission {
  studentPhone?: string;
  school: string;
  city: string;
  examPrep: boolean;
  interests: string[];
  consent: true;
}

export type QuestionType = "single" | "multi" | "text" | "scale";

export interface Question {
  id: string;
  prompt: string;
  help?: string;
  type: QuestionType;
  options?: { value: string; label: string }[];
}

export type Answer = string | string[] | number;

export interface OnboardingState {
  done: boolean;
  question?: Question;
  progress: { answered: number; total: number };
  answered: { questionId: string; prompt: string; answer: unknown }[];
}

export interface StudentMe {
  firstName: string;
  stage: string;
  onboardingDone: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}, session?: string): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (session) headers.Authorization = `Bearer ${session}`;
  const res = await fetch(`/api${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) } });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = (body as { error?: string } | null)?.error ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return body as T;
}

const post = <T>(path: string, data: unknown, session?: string) =>
  request<T>(path, { method: "POST", body: JSON.stringify(data ?? {}) }, session);

// ---------- parent form ----------
export const getForm = (token: string) => request<FormInfo>(`/form/${encodeURIComponent(token)}`);
export const submitForm = (token: string, data: FormSubmission) =>
  post<{ ok: true }>(`/form/${encodeURIComponent(token)}`, data);
export const resendForm = (token: string) => post<{ ok: true }>(`/form/${encodeURIComponent(token)}/resend`, {});

// ---------- student app ----------
export const studentLogin = (apkToken: string) =>
  post<{ sessionToken: string; student: { firstName: string } }>(`/student/login`, { apkToken });
export const getMe = (session: string) => request<StudentMe>(`/student/me`, {}, session);
export const getOnboarding = (session: string) => request<OnboardingState>(`/student/onboarding`, {}, session);
export const answerQuestion = (session: string, questionId: string, answer: Answer) =>
  post<OnboardingState>(`/student/onboarding/answer`, { questionId, answer }, session);
export const logStudy = (session: string, note?: string) => post<{ ok: boolean }>(`/student/study-log`, { note }, session);

/** Formats a stored answer for display, using the question's option labels when we have them. */
export function answerText(answer: unknown): string {
  if (Array.isArray(answer)) return answer.map(String).join(", ");
  if (answer === null || answer === undefined) return "";
  return String(answer);
}
