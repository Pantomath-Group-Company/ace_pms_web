/* ------------------------------------------------------------------ */
/* CMS domain types — shared by every backend implementation.          */
/* The mock (localStorage) backend and the future Supabase backend     */
/* both satisfy the CmsBackend interface, so swapping is a one-line     */
/* change in backend.ts.                                               */
/* ------------------------------------------------------------------ */

export const DOC_CATEGORIES = [
  'Product decks',
  'Monthly factsheets',
  'Compliance & disclosures',
  'Forms',
] as const;

export type DocCategory = (typeof DOC_CATEGORIES)[number];

export const ARTICLE_KINDS = ['Article', 'Blog', 'Media'] as const;
export type ArticleKind = (typeof ARTICLE_KINDS)[number];

/**
 * Console roles.
 *  - system_admin: everything an admin can do, plus add/remove team users,
 *    change roles and read the audit log.
 *  - admin: manages site content only.
 * Accounts with no role recorded are treated as 'admin'.
 */
export const TEAM_ROLES = ['system_admin', 'admin'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const ROLE_LABELS: Record<TeamRole, string> = {
  system_admin: 'System Admin',
  admin: 'Admin',
};

export const normalizeRole = (r: unknown): TeamRole =>
  r === 'system_admin' ? 'system_admin' : 'admin';

/** A signed-in internal PMS team member. */
export interface CmsUser {
  id: string;
  email: string;
  name: string;
  role: TeamRole;
}

export interface CmsSession {
  user: CmsUser;
  /** Opaque token — a fake JWT in mock mode, a real Supabase access token later. */
  token: string;
}

/** A file previously attached to a document, kept when it was replaced. */
export interface DocumentFileVersion {
  fileName: string;
  fileType?: string;
  /** Download link; absent in mock mode (old files aren't kept in localStorage). */
  fileUrl?: string;
  uploadedBy: string;
  uploadedAt: string; // ISO timestamp
}

/** A downloadable document surfaced on the Resources page. */
export interface CmsDocument {
  id: string;
  title: string;
  category: DocCategory;
  /** Optional strategy tag (e.g. "ACE Multicap") for factsheets/decks. */
  strategy?: string;
  fileName?: string;
  fileType?: string;
  /**
   * In mock mode this is a base64 data URL held in localStorage.
   * In Supabase mode it becomes a Storage public/signed URL.
   */
  fileUrl?: string;
  uploadedBy: string;
  uploadedAt: string; // ISO timestamp
  /** Seeded placeholder from the original site copy (no real file attached). */
  seeded?: boolean;
  /**
   * Earlier files replaced by the current one, newest first (Console only —
   * the public site always serves the current file).
   */
  history?: DocumentFileVersion[];
}

/** An article / blog / media item surfaced on the Insights page. */
export interface CmsArticle {
  id: string;
  kind: ArticleKind;
  category: string; // e.g. "Strategy commentary", "In the media"
  title: string;
  summary: string;
  body?: string;
  readTime?: string;
  coverUrl?: string;
  /** External link for press/media items. */
  link?: string;
  publishedBy: string;
  publishedAt: string; // ISO timestamp
  seeded?: boolean;
}

export interface NewDocumentInput {
  title: string;
  category: DocCategory;
  strategy?: string;
  /** The chosen file — mock reads it to a data URL, Supabase streams to Storage. */
  file?: File;
}

/** Edit an existing document (Console). Category is fixed; file is optional. */
export interface UpdateDocumentInput {
  id: string;
  title: string;
  strategy?: string;
  /** A replacement file. When omitted the existing file (if any) is kept. */
  file?: File;
}

/**
 * A per-strategy month-end NAV series driving the "growth of ₹1 crore" chart.
 * `points` is [strategyRebased, benchmarkRebased][], both rebased to 1 at
 * inception. Uploaded via the Console (parsed from an Excel workbook); when a
 * strategy has no uploaded series the chart falls back to the committed
 * strategyNav.json baked in at build time.
 */
export interface StrategyNavSeries {
  strategyId: string;
  since: string; // ISO date (YYYY-MM-DD)
  asOf: string; // ISO date (YYYY-MM-DD)
  labels: string[];
  points: number[][];
  uploadedBy: string;
  uploadedAt: string; // ISO timestamp
}

/** Parsed NAV series ready to persist (no audit fields yet). */
export interface NewStrategyNavInput {
  strategyId: string;
  since: string;
  asOf: string;
  labels: string[];
  points: number[][];
}

/**
 * Per-strategy horizon-returns row for the Performance page (and the returns
 * grid in the strategy showcase). Each array is [1Y, 3Y, 5Y, Since-Inception]
 * TWRR %. Alpha is derived (portfolio − benchmark). Uploaded via the Console.
 */
export interface StrategyPerformance {
  strategyId: string;
  portfolio: number[];
  benchmark: number[];
  uploadedBy: string;
  uploadedAt: string; // ISO timestamp
}

export interface NewStrategyPerformanceInput {
  strategyId: string;
  portfolio: number[];
  benchmark: number[];
}

/** The six KYC documents required to onboard an individual client. */
export const ONBOARDING_DOCS = [
  { key: 'pan', label: 'PAN Card' },
  { key: 'aadhaar', label: 'Aadhaar Card' },
  { key: 'bank', label: 'Bank Proof (personalised cancelled cheque)' },
  { key: 'nominee', label: 'Nominee ID proof' },
  { key: 'signature', label: 'Signature (white background)' },
  { key: 'photo', label: 'Passport-size photograph' },
] as const;

export type OnboardingDocKey = (typeof ONBOARDING_DOCS)[number]['key'];

export interface OnboardingFile {
  key: string;
  label: string;
  file: File;
}

export interface ClientOnboardingInput {
  fullName: string;
  email: string;
  mobile: string;
  pan: string;
  notes?: string;
  files: OnboardingFile[];
}

/** A stored onboarding submission (team-only view). */
export interface OnboardingRecord {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  pan: string;
  notes?: string;
  status: string;
  createdAt: string;
  documents: { key: string; label: string; path?: string; fileName: string }[];
}

/** A "Request a callback" enquiry from the public Contact page. */
export interface CallbackInput {
  name: string;
  mobile: string;
  email: string;
  corpus?: string;
  visitorType?: string;
  city?: string;
  message?: string;
}

/** 'new' = still an enquiry; 'lead' = converted to a qualified lead. */
export type CallbackStatus = 'new' | 'lead';

/** Outcome of the desk notification email; undefined = submitted before tracking. */
export type EmailStatus = 'pending' | 'sent' | 'failed';

export interface CallbackRecord extends CallbackInput {
  id: string;
  createdAt: string;
  status: CallbackStatus;
  emailStatus?: EmailStatus;
  emailError?: string;
  convertedAt?: string;
  convertedBy?: string;
}

/** A team member account (Access screen). */
export interface TeamUser {
  id: string;
  email: string;
  name?: string;
  role: TeamRole;
  createdAt?: string;
  lastSignInAt?: string;
}

/** System Admin: provision a new team account. */
export interface NewTeamUserInput {
  email: string;
  password: string;
  name?: string;
  role: TeamRole;
}

/**
 * Per-strategy editable copy (Console → Track Record). Overrides the
 * `trackRecord` banner hard-coded in content.ts for that strategy; an empty
 * string hides the banner. Deleting the row reverts to the built-in text.
 */
export interface StrategyNote {
  strategyId: string;
  trackRecord: string;
  updatedBy: string;
  updatedAt: string; // ISO timestamp
}

/**
 * Reserved strategy_notes key holding a manual override of the Home page
 * "5-yr annualised return" range (e.g. "17-21" or "20"). No row = computed.
 */
export const FIVE_YEAR_RANGE_NOTE_ID = '__five_year_range__';

/**
 * Reserved strategy_notes key holding the Home page PMS Bazaar rankings as JSON
 * ({ rows: PmsRankingRow[], footnote: string }). No row = content.ts defaults.
 */
export const PMS_RANKINGS_NOTE_ID = '__pms_rankings__';

export interface PmsRankingRow {
  strategy: string;
  category: string;
  period: string;
  rank: string;
}

export interface PmsRankingsData {
  rows: PmsRankingRow[];
  footnote: string;
}

export interface NewStrategyNoteInput {
  strategyId: string;
  trackRecord: string;
}

export type AuditAction = 'create' | 'update' | 'delete' | 'upload' | 'reset';

export type AuditEntity =
  | 'document'
  | 'article'
  | 'strategy_nav'
  | 'strategy_performance'
  | 'strategy_note'
  | 'callback'
  | 'user';

/** One immutable record of a change made from the Console (System Admin only). */
export interface AuditLogEntry {
  id: string;
  actorId?: string;
  actorEmail: string;
  actorName?: string;
  action: AuditAction;
  entity: AuditEntity;
  entityId?: string;
  summary: string;
  details?: Record<string, unknown>;
  createdAt: string; // ISO timestamp
}

/** What a backend records for each Console mutation (actor + time added). */
export interface NewAuditInput {
  action: AuditAction;
  entity: AuditEntity;
  entityId?: string;
  summary: string;
  details?: Record<string, unknown>;
}

export interface NewArticleInput {
  kind: ArticleKind;
  category: string;
  title: string;
  summary: string;
  body?: string;
  readTime?: string;
  coverUrl?: string;
  link?: string;
}

/**
 * The contract every backend implements. Read methods are synchronous
 * (data is cached in memory and mirrored to the store); mutations are
 * async so the Supabase implementation can await the network.
 */
export interface CmsBackend {
  readonly mode: 'mock' | 'supabase';

  getSession(): CmsSession | null;
  signIn(email: string, password: string): Promise<CmsSession>;
  /** Self-service registration gated by a shared team access code. */
  registerTeamMember(email: string, password: string, code: string): Promise<void>;
  signOut(): Promise<void>;

  listDocuments(): CmsDocument[];
  addDocument(input: NewDocumentInput): Promise<CmsDocument>;
  updateDocument(input: UpdateDocumentInput): Promise<CmsDocument>;
  deleteDocument(id: string): Promise<void>;

  listArticles(): CmsArticle[];
  addArticle(input: NewArticleInput): Promise<CmsArticle>;
  deleteArticle(id: string): Promise<void>;

  /** Per-strategy NAV series driving the growth chart (Console-uploaded). */
  listStrategyNav(): StrategyNavSeries[];
  saveStrategyNav(input: NewStrategyNavInput): Promise<StrategyNavSeries>;
  deleteStrategyNav(strategyId: string): Promise<void>;

  /** Per-strategy horizon returns driving the Performance page (Console-uploaded). */
  listPerformance(): StrategyPerformance[];
  savePerformance(input: NewStrategyPerformanceInput): Promise<StrategyPerformance>;
  deletePerformance(strategyId: string): Promise<void>;

  /** Public: an individual client submits their onboarding pack. */
  submitOnboarding(input: ClientOnboardingInput): Promise<void>;

  /** Public: a "request a callback" enquiry from the Contact page. */
  submitCallback(input: CallbackInput): Promise<void>;
  /** Team: read callback enquiries. */
  listCallbacks(): Promise<CallbackRecord[]>;
  /** Team: move an enquiry to Leads ('lead') or back to Enquiries ('new'). */
  setCallbackStatus(id: string, status: CallbackStatus): Promise<void>;

  /** Team: read onboarding submissions and mint short-lived file links. */
  listOnboarding(): Promise<OnboardingRecord[]>;
  signOnboardingFile(path: string): Promise<string | null>;

  /** System Admin: list team accounts (Access screen). */
  listTeamUsers(): Promise<TeamUser[]>;
  /** System Admin: create a pre-confirmed team account with a role. */
  addTeamUser(input: NewTeamUserInput): Promise<void>;
  /** System Admin: delete a team account (not yourself, not the last System Admin). */
  removeTeamUser(id: string): Promise<void>;
  /** System Admin: change a team account's role. */
  setTeamUserRole(id: string, role: TeamRole): Promise<void>;

  /** Per-strategy editable notes (track-record banner on the Strategies page). */
  listStrategyNotes(): StrategyNote[];
  saveStrategyNote(input: NewStrategyNoteInput): Promise<StrategyNote>;
  deleteStrategyNote(strategyId: string): Promise<void>;

  /** System Admin: read the Console audit log, newest first. */
  listAuditLogs(): Promise<AuditLogEntry[]>;

  /** Subscribe to any data/session change; returns an unsubscribe fn. */
  subscribe(cb: () => void): () => void;
}
