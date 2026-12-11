export type EmailConfidence = "listed" | "pattern" | "unknown";

export interface EducationEntry {
  school: string;
  degree?: string;
  years?: string;
}

export interface ExperienceEntry {
  company: string;
  title: string;
  years?: string;
}

export interface CompanyFundingSignal {
  round: string;
  amount?: string;
  date: string; // YYYY-MM
  source: string;
}

export interface CompanyHiringSignal {
  roles: string[];
  source: string;
}

export interface CompanyNewsSignal {
  title: string;
  date: string; // YYYY-MM or YYYY
  source: string;
}

export interface CompanySignals {
  funding?: CompanyFundingSignal;
  hiring?: CompanyHiringSignal;
  news?: CompanyNewsSignal;
}

export interface Company {
  id: string;
  name: string;
  website: string;
  city: string;
  sector: string;
  stage: string;
  foundedYear: number;
  oneLiner: string;
  whyWanted: string;
  source: string;
  sources: string[];
  verifiedAt: string;
  signals?: CompanySignals;
}

export interface Person {
  id: string;
  companyId: string;
  name: string;
  role: string;
  location: string;
  education: EducationEntry[];
  experience: ExperienceEntry[];
  interests: string[];
  publicLinks: string[];
  email?: string | null;
  emailConfidence: EmailConfidence;
  emailSource: string | null;
  verified: boolean;
}

export type FactKind =
  | "education"
  | "company"
  | "skill"
  | "interest"
  | "location"
  | "other";

export type FactSource = "cv" | "answer" | "manual";

export interface ExtractedFact {
  kind: FactKind;
  value: string;
  source: "cv" | "answer";
}

export interface ProfileAnswers {
  hometown: string;
  collegeCity: string;
  activities: string;
  interests: string;
  targetSectors: string[];
}

export type PreferredStage = "early" | "growth" | "late";

export interface ProfilePreferences {
  targetRoles?: string[];
  preferredStage?: PreferredStage | "";
  workMode?: string;
  preferredTone?: DraftTone;
}

export interface Fact {
  id: string;
  userId: string;
  personId: string | null;
  companyId: string | null;
  label: string;
  value: string;
  source: string;
  verified: boolean;
  createdAt: string;
}

export interface Snippet {
  id: string;
  label: string;
  text: string;
  updatedAt: string;
}

export interface Profile {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  headline: string;
  summary: string;
  skills: string[];
  targetSectors: string[];
  targetCities: string[];
  proofOfWork: string;
  cvFileName: string | null;
  cvText?: string;
  answers?: ProfileAnswers;
  preferences?: ProfilePreferences;
  snippets?: Snippet[];
  updatedAt: string;
}

export type MatchReasonKind =
  | "education"
  | "company"
  | "skill"
  | "location"
  | "interest"
  | "sector";

export interface MatchReason {
  kind: MatchReasonKind;
  userFact: string;
  personFact: string;
  label: string;
  weight: number;
  source: string;
}

export interface Match {
  id: string;
  userId: string;
  personId: string;
  companyId: string;
  score: number;
  reasons: MatchReason[];
  sharedPoints: string[];
  computedAt: string;
}

export type DraftStatus = "draft" | "approved" | "sent" | "replied";

export type DraftTone = "short" | "warm" | "bold";

export type DraftEngine = "template" | "gemini" | "meta" | "rules";

export interface DraftSentence {
  text: string;
  factIds: string[];
  neutral: boolean;
}

export interface Draft {
  id: string;
  userId: string;
  personId: string;
  companyId: string;
  toEmail?: string | null;
  subject: string;
  body: string;
  status: DraftStatus;
  tone?: DraftTone;
  engine?: DraftEngine;
  seed?: number;
  generatedSubject?: string;
  generatedBody?: string;
  generatedSentences?: DraftSentence[];
  sentAt?: string | null;
  repliedAt?: string | null;
  providerMessageId?: string | null;
  followUpOfDraftId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type OutreachEventStatus =
  | "drafted"
  | "scheduled"
  | "sent"
  | "replied"
  | "bounced"
  | "note"
  | "followup_drafted"
  | "meeting_booked";

export interface OutreachEvent {
  id: string;
  userId: string;
  draftId: string | null;
  personId: string;
  companyId: string;
  status: OutreachEventStatus;
  note: string;
  occurredAt: string;
}

export interface StartupDatasetMeta {
  generatedAt: string;
  signalsCheckedAt: string;
  note: string;
  count: number;
}

export interface StartupDatasetCompany extends Company {
  founders: Person[];
}

export interface StartupDataset {
  meta: StartupDatasetMeta;
  startups: StartupDatasetCompany[];
}

export type IntegrationProvider = "google";

export type IntegrationStatus = "connected" | "revoked";

export interface UserIntegration {
  id: string;
  userId: string;
  provider: IntegrationProvider;
  grantedScopes: string[];
  accessTokenEncrypted: string;
  refreshTokenEncrypted: string | null;
  expiresAt: string | null;
  googleEmail: string | null;
  status: IntegrationStatus;
  createdAt: string;
  updatedAt: string;
}

export type AgentMode = "ask" | "auto";

export interface UserSettings {
  userId: string;
  openTracking: boolean;
  autoCalendar: boolean;
  agentMode: AgentMode;
  lastReplySyncAt: string | null;
  updatedAt: string;
}

export type ApiTokenScope = "read" | "draft" | "send" | "calendar";

export type ApiTokenStatus = "active" | "revoked" | "expired";

export interface ApiToken {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  hash: string;
  scopes: ApiTokenScope[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface SanitizedApiToken {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  scopes: ApiTokenScope[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  status: ApiTokenStatus;
}

export type PendingSendStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "sent"
  | "failed";

export interface PendingSend {
  id: string;
  userId: string;
  draftId: string;
  to: string;
  subject: string;
  createdAt: string;
  status: PendingSendStatus;
  tokenId: string;
  idempotencyKey?: string | null;
  resolvedAt?: string | null;
  errorMessage?: string | null;
  gmailMessageId?: string | null;
}

export type TaskKind = "followup_day3" | "followup_day7" | "custom";

export type TaskStatus = "open" | "done";

export interface Task {
  id: string;
  userId: string;
  draftId: string | null;
  personId: string | null;
  title: string;
  notes: string;
  dueAt: string;
  kind: TaskKind;
  status: TaskStatus;
  calendarEventId: string | null;
  calendarSyncedAt: string | null;
  createdAt: string;
}

export type DoNotContactKind = "email" | "domain";

export interface DoNotContactEntry {
  id: string;
  userId: string;
  entry: string;
  kind: DoNotContactKind;
  reason?: string | null;
  createdAt: string;
}

export interface SentEmailRecord {
  id: string;
  userId: string;
  draftId: string;
  gmailMessageId: string;
  threadId: string;
  toEmail: string;
  fromEmail: string;
  subject: string;
  idempotencyKey: string;
  openToken: string | null;
  sentAt: string;
  repliedAt: string | null;
  replyFrom: string | null;
}

export interface EmailOpenRecord {
  id: string;
  userId: string;
  sentEmailId: string;
  draftId: string;
  openedAt: string;
  userAgent: string | null;
}
