/**
 * The learner model the harness keeps: what there is to know (knowledge
 * points, grouped into topics that hang on note pages) and what this person
 * knows of it (mastery, built from evidence). Plugins read and add to it
 * through the learner API; none of them owns it.
 */

/** One concept plus the claim the learner must be able to state. Shared by everyone in the workspace. */
export interface KnowledgePoint {
  /** Stable, generated once; never derived from the name. */
  id: string
  /** Canonical name; two points with the same normalised name are the same. */
  name: string
  aliases: string[]
  /** What a correct answer must say. */
  statement: string
  detail?: string
  /** Topic ids (heading paths) this point belongs to — many-to-many. */
  topics: string[]
  /**
   * Ids of the points one has to understand first (Multi-Head Attention needs
   * Self-Attention). When the learner is stuck here, look there.
   */
  prerequisites?: string[]
  createdAt: string
}

export const KNOWLEDGE_KEYS = ['id', 'name', 'aliases', 'statement', 'detail', 'topics', 'prerequisites', 'createdAt'] as const

/** A heading of a note page that groups knowledge points. */
export interface StoredTopic {
  /**
   * Stable identity: page + heading text. Moving the heading under another
   * parent keeps the key, so the change can be reported instead of looking new.
   */
  key: string
  /** Slug of the full path; changes when the heading moves. */
  id: string
  path: string[]
  level: number
  pageRel: string
  importedAt: string
  /** Cross-scope grouping label (e.g. "python"); optional. */
  concept?: string
  /** Position among siblings (same parent). Missing = last. */
  order?: number
}

/** How well one person knows one point. */
export interface Mastery {
  /** 0–1, a moving average of scores. */
  mastery: number
  /** How many pieces of evidence it rests on. */
  evidence: number
  lastSeenAt: string | null
}

export const EMPTY_MASTERY: Mastery = { mastery: 0, evidence: 0, lastSeenAt: null }

/**
 * One observation of the learner on one point: an answer in a review, a
 * judgement accepted from a chat. Mastery is computed from these.
 */
export interface Evidence {
  pointId: string
  /** 0–5. */
  score: number
  at: string
  /** Who saw it: a plugin id (`learn`), or `chat`. */
  source: string
  /** Short free text (the question, the feedback). */
  detail?: string
  /** Id in the source's own records (a question id). */
  ref?: string
}

/** A point worth working on now, and why. */
export interface WeakPoint {
  pointId: string
  name: string
  mastery: number
  reasons: ('low-mastery' | 'recent-mistakes' | 'misconception')[]
  /** Its prerequisites that are weak or never seen: maybe the real gap. */
  shakyPrerequisites?: { pointId: string; name: string; mastery: number | null }[]
}

export interface LearnerUser {
  id: string
  name: string
}

/** Another person whose progress is stored in this workspace. */
export interface OtherLearner {
  id: string
  name: string
  points: number
  evidence: number
}

/** Normalise a name for identity comparison (" Self-Attention " → "self attention"). */
export function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
}

/** What the learner store needs from storage. */
export interface DataPort {
  /** Top-level files, or the entries of `dir` when given. */
  list(dir?: string): Promise<string[]>
  read(file: string): Promise<string | null>
  write(file: string, contents: string): Promise<void>
  remove?(file: string): Promise<void>
}
