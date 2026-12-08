/* ------------------------------------------------------------------ */
/* Supabase CMS backend — real auth, Postgres tables, Storage.         */
/*                                                                     */
/* Satisfies the same CmsBackend interface as the mock, so no          */
/* component changes are needed. Read methods return in-memory caches  */
/* that are refreshed on load and after each mutation (and pushed to   */
/* React via subscribe()).                                             */
/*                                                                     */
/* Requires the schema in supabase/schema.sql to be applied first.     */
/* ------------------------------------------------------------------ */

import { supabase, BUCKETS } from './supabaseClient';
import type {
  CallbackInput,
  CallbackRecord,
  CallbackStatus,
  EmailStatus,
  ClientOnboardingInput,
  CmsArticle,
  CmsBackend,
  CmsDocument,
  CmsSession,
  NewArticleInput,
  NewDocumentInput,
  UpdateDocumentInput,
  NewStrategyNavInput,
  StrategyNavSeries,
  NewStrategyPerformanceInput,
  StrategyPerformance,
  OnboardingRecord,
  TeamUser,
  TeamRole,
  NewTeamUserInput,
  StrategyNote,
  NewStrategyNoteInput,
  AuditLogEntry,
  NewAuditInput,
} from './types';
import { normalizeRole, FIVE_YEAR_RANGE_NOTE_ID, PMS_RANKINGS_NOTE_ID } from './types';
import { STRATEGIES } from '../../data/content';

/* eslint-disable @typescript-eslint/no-explicit-any */

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;

const safeName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, '_');

/** Human-readable strategy name for audit summaries ("multicap" → "ACE Multicap"). */
const strategyName = (id: string) =>
  id === FIVE_YEAR_RANGE_NOTE_ID
    ? '5-yr annualised return'
    : id === PMS_RANKINGS_NOTE_ID
      ? 'PMS Bazaar rankings'
      : STRATEGIES.find((s) => s.id === id)?.name ?? id;

function mapSession(session: any): CmsSession | null {
  if (!session?.user) return null;
  const u = session.user;
  return {
    user: {
      id: u.id,
      email: u.email ?? '',
      name: u.user_metadata?.full_name || u.user_metadata?.name || u.email || 'Team member',
      role: normalizeRole(u.app_metadata?.role),
    },
    token: session.access_token,
  };
}

const docPublicUrl = (path: string) =>
  supabase.storage.from(BUCKETS.documents).getPublicUrl(path).data.publicUrl;

function mapDocument(row: any): CmsDocument {
  const fileUrl = row.file_path ? docPublicUrl(row.file_path) : undefined;
  const history = Array.isArray(row.file_history)
    ? row.file_history.map((h: any) => ({
        fileName: h.fileName ?? 'file',
        fileType: h.fileType ?? undefined,
        fileUrl: h.path ? docPublicUrl(h.path) : undefined,
        uploadedBy: h.uploadedBy ?? 'Team',
        uploadedAt: h.uploadedAt ?? row.created_at,
      }))
    : [];
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    strategy: row.strategy ?? undefined,
    fileName: row.file_name ?? undefined,
    fileType: row.file_type ?? undefined,
    fileUrl,
    uploadedBy: row.uploaded_by ?? 'Team',
    uploadedAt: row.file_uploaded_at ?? row.created_at,
    seeded: row.seeded ?? false,
    history,
  };
}

function mapArticle(row: any): CmsArticle {
  return {
    id: row.id,
    kind: row.kind,
    category: row.category,
    title: row.title,
    summary: row.summary,
    body: row.body ?? undefined,
    readTime: row.read_time ?? undefined,
    link: row.link ?? undefined,
    publishedBy: row.published_by ?? 'ACE PMS Desk',
    publishedAt: row.created_at,
    seeded: row.seeded ?? false,
  };
}

function mapStrategyNav(row: any): StrategyNavSeries {
  return {
    strategyId: row.strategy_id,
    since: row.since,
    asOf: row.as_of,
    labels: Array.isArray(row.labels) ? row.labels : [],
    points: Array.isArray(row.points) ? row.points : [],
    uploadedBy: row.uploaded_by ?? 'Team',
    uploadedAt: row.updated_at ?? row.created_at,
  };
}

function mapPerformance(row: any): StrategyPerformance {
  return {
    strategyId: row.strategy_id,
    portfolio: Array.isArray(row.portfolio) ? row.portfolio : [],
    benchmark: Array.isArray(row.benchmark) ? row.benchmark : [],
    uploadedBy: row.uploaded_by ?? 'Team',
    uploadedAt: row.updated_at ?? row.created_at,
  };
}

function mapStrategyNote(row: any): StrategyNote {
  return {
    strategyId: row.strategy_id,
    trackRecord: row.track_record ?? '',
    updatedBy: row.updated_by ?? 'Team',
    updatedAt: row.updated_at ?? row.created_at,
  };
}

function mapAudit(row: any): AuditLogEntry {
  return {
    id: row.id,
    actorId: row.actor_id ?? undefined,
    actorEmail: row.actor_email ?? '',
    actorName: row.actor_name ?? undefined,
    action: row.action,
    entity: row.entity,
    entityId: row.entity_id ?? undefined,
    summary: row.summary,
    details: row.details ?? undefined,
    createdAt: row.created_at,
  };
}

/** Invoke the team-users Edge Function and unwrap its { ok, error } envelope. */
/**
 * Email a form submission to the PMS desk via our own server route
 * (api/notify.ts — Vercel function in prod, Vite middleware in dev). SMTP
 * settings live only in server-side env vars; the recipient is fixed there.
 */
async function sendNotification(body: { type: string; submission: Record<string, unknown> }) {
  const res = await fetch('/api/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || `notify HTTP ${res.status}`);
}

async function teamUsersCall(body: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke('team-users', { body });
  if (error) {
    // Non-2xx (401/403/500) — try to surface the function's own message.
    let msg = 'User management is unavailable — deploy the team-users function.';
    try {
      const ctx = (error as any).context;
      const payload = ctx && typeof ctx.json === 'function' ? await ctx.json() : null;
      if (payload?.error) msg = payload.error;
    } catch {
      /* keep default */
    }
    throw new Error(msg);
  }
  if (data?.ok) return data;
  if (data?.error) throw new Error(data.error);
  // Older deployed versions of the function return a bare `{ users }` (list only)
  // and ignore `action` — accept that for listing, but never for mutations.
  if (body.action === 'list' && Array.isArray(data?.users)) return data;
  throw new Error(
    'The deployed team-users function is out of date — run `supabase functions deploy team-users`.',
  );
}

class SupabaseBackend implements CmsBackend {
  readonly mode = 'supabase' as const;

  private session: CmsSession | null = null;
  private documents: CmsDocument[] = [];
  private articles: CmsArticle[] = [];
  private strategyNav: StrategyNavSeries[] = [];
  private performance: StrategyPerformance[] = [];
  private strategyNotes: StrategyNote[] = [];
  private listeners = new Set<() => void>();

  constructor() {
    supabase.auth.getSession().then(({ data }) => {
      this.session = mapSession(data.session);
      this.emit();
    });
    supabase.auth.onAuthStateChange((_event, session) => {
      this.session = mapSession(session);
      this.emit();
    });
    void this.refreshDocuments();
    void this.refreshArticles();
    void this.refreshStrategyNav();
    void this.refreshPerformance();
    void this.refreshStrategyNotes();
  }

  /**
   * Record a Console change in the audit log. Best-effort: a logging failure
   * never blocks the content change itself (it is reported to the console).
   */
  private async audit(entry: NewAuditInput) {
    const u = this.session?.user;
    if (!u) return;
    const { error } = await supabase.from('audit_logs').insert({
      actor_id: u.id,
      actor_email: u.email,
      actor_name: u.name,
      action: entry.action,
      entity: entry.entity,
      entity_id: entry.entityId ?? null,
      summary: entry.summary,
      details: entry.details ?? null,
    });
    if (error) console.warn('[audit] could not record change:', error.message);
  }

  private emit() {
    this.listeners.forEach((cb) => cb());
  }

  subscribe(cb: () => void) {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private async refreshDocuments() {
    const { data, error } = await supabase
      .from('documents')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && data) {
      this.documents = data.map(mapDocument);
      this.emit();
    }
  }

  private async refreshArticles() {
    const { data, error } = await supabase
      .from('articles')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && data) {
      this.articles = data.map(mapArticle);
      this.emit();
    }
  }

  private async refreshStrategyNav() {
    const { data, error } = await supabase
      .from('strategy_nav')
      .select('*')
      .order('updated_at', { ascending: false });
    if (!error && data) {
      this.strategyNav = data.map(mapStrategyNav);
      this.emit();
    }
  }

  private async refreshPerformance() {
    const { data, error } = await supabase
      .from('strategy_performance')
      .select('*')
      .order('updated_at', { ascending: false });
    if (!error && data) {
      this.performance = data.map(mapPerformance);
      this.emit();
    }
  }

  private async refreshStrategyNotes() {
    const { data, error } = await supabase.from('strategy_notes').select('*');
    if (!error && data) {
      this.strategyNotes = data.map(mapStrategyNote);
      this.emit();
    }
  }

  /* ---- auth ---- */

  getSession() {
    return this.session;
  }

  async signIn(email: string, password: string): Promise<CmsSession> {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw new Error(error.message);
    const session = mapSession(data.session);
    if (!session) throw new Error('Sign-in failed — no session returned.');
    this.session = session;
    this.emit();
    return session;
  }

  async registerTeamMember(email: string, password: string, code: string) {
    const { data, error } = await supabase.functions.invoke('team-signup', {
      body: { email: email.trim(), password, code },
    });
    if (error) {
      throw new Error('Sign-up service is unavailable — deploy the team-signup function.');
    }
    if (!data?.ok) {
      throw new Error(data?.error || 'Sign-up failed.');
    }
    await this.signIn(email, password);
  }

  async signOut() {
    await supabase.auth.signOut();
    this.session = null;
    this.emit();
  }

  /* ---- documents ---- */

  listDocuments() {
    return this.documents;
  }

  async addDocument(input: NewDocumentInput): Promise<CmsDocument> {
    let filePath: string | undefined;
    let fileName: string | undefined;
    let fileType: string | undefined;

    if (input.file) {
      fileName = input.file.name;
      fileType = input.file.type || 'application/octet-stream';
      filePath = `docs/${uid()}-${safeName(input.file.name)}`;
      const { error: upErr } = await supabase.storage
        .from(BUCKETS.documents)
        .upload(filePath, input.file, { upsert: false, contentType: fileType });
      if (upErr) throw new Error(`Upload failed: ${upErr.message}`);
    }

    const { data, error } = await supabase
      .from('documents')
      .insert({
        title: input.title,
        category: input.category,
        strategy: input.strategy ?? null,
        file_path: filePath ?? null,
        file_name: fileName ?? null,
        file_type: fileType ?? null,
        uploaded_by: this.session?.user.name ?? 'Team',
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await this.audit({
      action: 'create',
      entity: 'document',
      entityId: data.id,
      summary: `Published "${input.title}" in ${input.category}`,
      details: { title: input.title, category: input.category, strategy: input.strategy, fileName },
    });
    await this.refreshDocuments();
    return mapDocument(data);
  }

  async updateDocument(input: UpdateDocumentInput): Promise<CmsDocument> {
    const current = this.documents.find((d) => d.id === input.id);
    const patch: any = {
      title: input.title,
      strategy: input.strategy ?? null,
    };

    let oldPath: string | undefined;
    if (input.file) {
      // Raw row: we need the current storage path and the history so far.
      const { data: row } = await supabase.from('documents').select('*').eq('id', input.id).single();
      // `file_history` is undefined until the upload-history migration is applied.
      const keepsHistory = !!row && row.file_history !== undefined;
      const fileType = input.file.type || 'application/octet-stream';
      const filePath = `docs/${uid()}-${safeName(input.file.name)}`;
      const { error: upErr } = await supabase.storage
        .from(BUCKETS.documents)
        .upload(filePath, input.file, { upsert: false, contentType: fileType });
      if (upErr) throw new Error(`Upload failed: ${upErr.message}`);
      patch.file_path = filePath;
      patch.file_name = input.file.name;
      patch.file_type = fileType;
      if (keepsHistory) {
        // Keep the replaced file in storage and log it in the upload history.
        const previous = Array.isArray(row.file_history) ? row.file_history : [];
        patch.file_history = row.file_path
          ? [
              {
                path: row.file_path,
                fileName: row.file_name ?? 'file',
                fileType: row.file_type ?? null,
                uploadedBy: row.uploaded_by ?? 'Team',
                uploadedAt: row.file_uploaded_at ?? row.created_at,
              },
              ...previous,
            ]
          : previous;
        patch.file_uploaded_at = new Date().toISOString();
        patch.uploaded_by = this.session?.user.name ?? 'Team';
      } else if (current?.fileUrl) {
        // No history column yet — old behaviour: clean up the replaced file.
        const marker = `/${BUCKETS.documents}/`;
        const idx = current.fileUrl.indexOf(marker);
        if (idx >= 0) oldPath = decodeURIComponent(current.fileUrl.slice(idx + marker.length));
      }
    }

    const { data, error } = await supabase
      .from('documents')
      .update(patch)
      .eq('id', input.id)
      .select()
      .single();
    if (error) throw new Error(error.message);

    if (oldPath) {
      await supabase.storage.from(BUCKETS.documents).remove([oldPath]);
    }

    await this.audit({
      action: 'update',
      entity: 'document',
      entityId: input.id,
      summary: `Edited "${input.title}"${input.file ? ' (file replaced)' : ''}`,
      details: {
        before: current
          ? { title: current.title, strategy: current.strategy, fileName: current.fileName }
          : undefined,
        after: {
          title: input.title,
          strategy: input.strategy,
          fileName: input.file?.name ?? current?.fileName,
        },
      },
    });
    await this.refreshDocuments();
    return mapDocument(data);
  }

  async deleteDocument(id: string) {
    const doc = this.documents.find((d) => d.id === id);
    // Raw row first: storage paths of the current file and every earlier version.
    const { data: row } = await supabase.from('documents').select('*').eq('id', id).single();
    const { error } = await supabase.from('documents').delete().eq('id', id);
    if (error) throw new Error(error.message);
    // Best-effort storage cleanup.
    const paths: string[] = [
      row?.file_path,
      ...(Array.isArray(row?.file_history) ? row.file_history.map((h: any) => h?.path) : []),
    ].filter((p): p is string => typeof p === 'string' && p.length > 0);
    if (paths.length > 0) {
      await supabase.storage.from(BUCKETS.documents).remove(paths);
    }
    await this.audit({
      action: 'delete',
      entity: 'document',
      entityId: id,
      summary: `Deleted "${doc?.title ?? id}"${doc ? ` from ${doc.category}` : ''}`,
      details: doc ? { title: doc.title, category: doc.category, fileName: doc.fileName } : undefined,
    });
    await this.refreshDocuments();
  }

  /* ---- articles ---- */

  listArticles() {
    return this.articles;
  }

  async addArticle(input: NewArticleInput): Promise<CmsArticle> {
    const { data, error } = await supabase
      .from('articles')
      .insert({
        kind: input.kind,
        category: input.category,
        title: input.title,
        summary: input.summary,
        body: input.body ?? null,
        read_time: input.readTime ?? null,
        link: input.link ?? null,
        published_by: this.session?.user.name ?? 'ACE PMS Desk',
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    await this.audit({
      action: 'create',
      entity: 'article',
      entityId: data.id,
      summary: `Published ${input.kind.toLowerCase()} "${input.title}"`,
      details: { kind: input.kind, category: input.category, title: input.title },
    });
    await this.refreshArticles();
    return mapArticle(data);
  }

  async deleteArticle(id: string) {
    const art = this.articles.find((a) => a.id === id);
    const { error } = await supabase.from('articles').delete().eq('id', id);
    if (error) throw new Error(error.message);
    await this.audit({
      action: 'delete',
      entity: 'article',
      entityId: id,
      summary: `Deleted article "${art?.title ?? id}"`,
      details: art ? { kind: art.kind, category: art.category, title: art.title } : undefined,
    });
    await this.refreshArticles();
  }

  /* ---- strategy NAV ---- */

  listStrategyNav() {
    return this.strategyNav;
  }

  async saveStrategyNav(input: NewStrategyNavInput): Promise<StrategyNavSeries> {
    // One row per strategy — upsert on the strategy_id unique key.
    const { data, error } = await supabase
      .from('strategy_nav')
      .upsert(
        {
          strategy_id: input.strategyId,
          since: input.since,
          as_of: input.asOf,
          labels: input.labels,
          points: input.points,
          uploaded_by: this.session?.user.name ?? 'Team',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'strategy_id' },
      )
      .select()
      .single();
    if (error) throw new Error(error.message);
    await this.audit({
      action: 'upload',
      entity: 'strategy_nav',
      entityId: input.strategyId,
      summary: `Uploaded NAV series for ${strategyName(input.strategyId)} (${input.labels[0]} – ${input.labels[input.labels.length - 1]})`,
      details: { since: input.since, asOf: input.asOf, months: input.labels.length },
    });
    await this.refreshStrategyNav();
    return mapStrategyNav(data);
  }

  async deleteStrategyNav(strategyId: string) {
    const { error } = await supabase.from('strategy_nav').delete().eq('strategy_id', strategyId);
    if (error) throw new Error(error.message);
    await this.audit({
      action: 'reset',
      entity: 'strategy_nav',
      entityId: strategyId,
      summary: `Reset NAV series for ${strategyName(strategyId)} to built-in data`,
    });
    await this.refreshStrategyNav();
  }

  /* ---- strategy performance (horizon returns) ---- */

  listPerformance() {
    return this.performance;
  }

  async savePerformance(input: NewStrategyPerformanceInput): Promise<StrategyPerformance> {
    const before = this.performance.find((p) => p.strategyId === input.strategyId);
    const { data, error } = await supabase
      .from('strategy_performance')
      .upsert(
        {
          strategy_id: input.strategyId,
          portfolio: input.portfolio,
          benchmark: input.benchmark,
          uploaded_by: this.session?.user.name ?? 'Team',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'strategy_id' },
      )
      .select()
      .single();
    if (error) throw new Error(error.message);
    await this.audit({
      action: 'upload',
      entity: 'strategy_performance',
      entityId: input.strategyId,
      summary: `Uploaded horizon returns for ${strategyName(input.strategyId)}`,
      details: {
        before: before ? { portfolio: before.portfolio, benchmark: before.benchmark } : undefined,
        after: { portfolio: input.portfolio, benchmark: input.benchmark },
      },
    });
    await this.refreshPerformance();
    return mapPerformance(data);
  }

  async deletePerformance(strategyId: string) {
    const { error } = await supabase
      .from('strategy_performance')
      .delete()
      .eq('strategy_id', strategyId);
    if (error) throw new Error(error.message);
    await this.audit({
      action: 'reset',
      entity: 'strategy_performance',
      entityId: strategyId,
      summary: `Reset horizon returns for ${strategyName(strategyId)} to built-in figures`,
    });
    await this.refreshPerformance();
  }

  /* ---- strategy notes (track-record banner) ---- */

  listStrategyNotes() {
    return this.strategyNotes;
  }

  async saveStrategyNote(input: NewStrategyNoteInput): Promise<StrategyNote> {
    const before = this.strategyNotes.find((n) => n.strategyId === input.strategyId);
    const { data, error } = await supabase
      .from('strategy_notes')
      .upsert(
        {
          strategy_id: input.strategyId,
          track_record: input.trackRecord,
          updated_by: this.session?.user.name ?? 'Team',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'strategy_id' },
      )
      .select()
      .single();
    if (error) throw new Error(error.message);
    await this.audit({
      action: 'update',
      entity: 'strategy_note',
      entityId: input.strategyId,
      summary: `Updated track-record note for ${strategyName(input.strategyId)}`,
      details: { before: before?.trackRecord, after: input.trackRecord },
    });
    await this.refreshStrategyNotes();
    return mapStrategyNote(data);
  }

  async deleteStrategyNote(strategyId: string) {
    const before = this.strategyNotes.find((n) => n.strategyId === strategyId);
    const { error } = await supabase.from('strategy_notes').delete().eq('strategy_id', strategyId);
    if (error) throw new Error(error.message);
    await this.audit({
      action: 'reset',
      entity: 'strategy_note',
      entityId: strategyId,
      summary: `Reset track-record note for ${strategyName(strategyId)} to built-in text`,
      details: { before: before?.trackRecord },
    });
    await this.refreshStrategyNotes();
  }

  /* ---- onboarding ---- */

  async submitOnboarding(input: ClientOnboardingInput) {
    const folder = `${safeName(input.pan || input.fullName || 'client')}-${uid()}`;
    const documents: Array<{ key: string; label: string; path: string; fileName: string }> = [];

    for (const item of input.files) {
      const path = `${folder}/${item.key}-${safeName(item.file.name)}`;
      const { error: upErr } = await supabase.storage
        .from(BUCKETS.onboarding)
        .upload(path, item.file, { upsert: false, contentType: item.file.type || undefined });
      if (upErr) throw new Error(`Could not upload ${item.label}: ${upErr.message}`);
      documents.push({ key: item.key, label: item.label, path, fileName: item.file.name });
    }

    const { error } = await supabase.from('client_onboarding').insert({
      full_name: input.fullName,
      email: input.email,
      mobile: input.mobile,
      pan: input.pan,
      notes: input.notes ?? null,
      documents,
    });
    if (error) throw new Error(error.message);

    // Fire the email notification. Non-fatal: the record is already stored.
    try {
      await sendNotification({
        type: 'client_onboarding',
        submission: {
          fullName: input.fullName,
          email: input.email,
          mobile: input.mobile,
          pan: input.pan,
          notes: input.notes,
          documents: documents.map((d) => ({ label: d.label, fileName: d.fileName })),
        },
      });
    } catch (err) {
      // Submission is safe in the DB even if the email fails.
      console.warn('Onboarding email not sent:', err);
    }
  }

  async submitCallback(input: CallbackInput) {
    // Client-side id: the public can insert but not read back, and we need the
    // id to record the email outcome afterwards.
    const id = uid();
    const fields = {
      id,
      name: input.name,
      mobile: input.mobile,
      email: input.email,
      corpus: input.corpus ?? null,
      visitor_type: input.visitorType ?? null,
      city: input.city ?? null,
      message: input.message ?? null,
    };
    let { error } = await supabase.from('callbacks').insert({ ...fields, email_status: 'pending' });
    if (error && /email_status/i.test(error.message)) {
      // Database not migrated yet (no email_status column) — never lose the enquiry.
      ({ error } = await supabase.from('callbacks').insert(fields));
    }
    if (error) throw new Error(error.message);

    // Fire the email notification. Non-fatal: the enquiry is already stored.
    try {
      await sendNotification({
        type: 'callback',
        submission: {
          fullName: input.name,
          email: input.email,
          mobile: input.mobile,
          visitorType: input.visitorType,
          corpus: input.corpus,
          city: input.city,
          message: input.message,
        },
      });
      await this.recordCallbackEmail(id, 'sent');
    } catch (err) {
      // Enquiry is safe in the DB even if the email fails.
      console.warn('Callback email not sent:', err);
      await this.recordCallbackEmail(id, 'failed', err instanceof Error ? err.message : String(err));
    }
  }

  private async recordCallbackEmail(id: string, status: EmailStatus, message?: string) {
    const { error } = await supabase.rpc('set_callback_email_status', {
      p_id: id,
      p_status: status,
      p_error: message ?? null,
    });
    if (error) console.warn('Could not record callback email status:', error.message);
  }

  async setCallbackStatus(id: string, status: CallbackStatus) {
    const converting = status === 'lead';
    const { data, error } = await supabase
      .from('callbacks')
      .update({
        status,
        converted_at: converting ? new Date().toISOString() : null,
        converted_by: converting ? (this.session?.user.name ?? 'Team') : null,
      })
      .eq('id', id)
      .select('name')
      .single();
    if (error) throw new Error(error.message);
    await this.audit({
      action: 'update',
      entity: 'callback',
      entityId: id,
      summary: converting
        ? `Converted enquiry from ${data?.name ?? 'unknown'} to a qualified lead`
        : `Moved lead ${data?.name ?? 'unknown'} back to enquiries`,
      details: { status },
    });
  }

  async listCallbacks(): Promise<CallbackRecord[]> {
    const { data, error } = await supabase
      .from('callbacks')
      .select('*')
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return data.map((r: any) => ({
      id: r.id,
      name: r.name,
      mobile: r.mobile,
      email: r.email,
      corpus: r.corpus ?? undefined,
      visitorType: r.visitor_type ?? undefined,
      city: r.city ?? undefined,
      message: r.message ?? undefined,
      createdAt: r.created_at,
      status: r.status === 'lead' ? 'lead' : 'new',
      emailStatus: r.email_status ?? undefined,
      emailError: r.email_error ?? undefined,
      convertedAt: r.converted_at ?? undefined,
      convertedBy: r.converted_by ?? undefined,
    }));
  }

  async listOnboarding(): Promise<OnboardingRecord[]> {
    const { data, error } = await supabase
      .from('client_onboarding')
      .select('*')
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return data.map((r: any) => ({
      id: r.id,
      fullName: r.full_name,
      email: r.email,
      mobile: r.mobile,
      pan: r.pan,
      notes: r.notes ?? undefined,
      status: r.status ?? 'new',
      createdAt: r.created_at,
      documents: Array.isArray(r.documents) ? r.documents : [],
    }));
  }

  async signOnboardingFile(path: string): Promise<string | null> {
    const { data, error } = await supabase.storage
      .from(BUCKETS.onboarding)
      .createSignedUrl(path, 3600);
    if (error || !data) return null;
    return data.signedUrl;
  }

  async listTeamUsers(): Promise<TeamUser[]> {
    // Listing auth users requires service_role, so it runs in an Edge Function
    // (which only answers System Admins).
    const data = await teamUsersCall({ action: 'list' });
    return (data.users as any[]).map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name ?? u.user_metadata?.full_name ?? undefined,
      role: normalizeRole(u.role ?? u.app_metadata?.role),
      createdAt: u.created_at ?? u.createdAt,
      lastSignInAt: u.last_sign_in_at ?? u.lastSignInAt,
    }));
  }

  // User-management audit entries are written server-side by the function.
  async addTeamUser(input: NewTeamUserInput) {
    await teamUsersCall({ action: 'create', ...input, email: input.email.trim() });
  }

  async removeTeamUser(id: string) {
    await teamUsersCall({ action: 'delete', userId: id });
  }

  async setTeamUserRole(id: string, role: TeamRole) {
    await teamUsersCall({ action: 'setRole', userId: id, role });
  }

  /* ---- audit log ---- */

  async listAuditLogs(): Promise<AuditLogEntry[]> {
    // RLS returns rows only to System Admins (public.is_system_admin()).
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1000);
    if (error) throw new Error(error.message);
    return (data ?? []).map(mapAudit);
  }
}

export const supabaseBackend = new SupabaseBackend();
