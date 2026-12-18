import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pdf from 'pdf-parse/lib/pdf-parse.js';
import mammoth from 'mammoth';
import { createWorker } from 'tesseract.js';
import pg from 'pg';
import { verifyWithGemini } from './gemini.js';
import { normalizedRatingVerdict, deriveReviewVerdict, deriveOverallVerdict } from './verdicts.js';
import { TTLCache, createRateLimitMiddleware, shouldFlagForHumanReview } from './resilience.js';
import { claimSpecificCitations } from './evidence.js';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const port = Number(process.env.PORT || 5000);
const configuredMaxMb = Number(process.env.MAX_FILE_MB || 10);
const maxMb = Number.isFinite(configuredMaxMb) ? Math.min(Math.max(configuredMaxMb, 1), 10) : 10;
const maxTextChars = 30000;
const configuredMaxPdfPages = Number(process.env.MAX_PDF_PAGES || 100);
const maxPdfPages = Number.isFinite(configuredMaxPdfPages)
  ? Math.min(Math.max(configuredMaxPdfPages, 1), 500)
  : 100;
const app = express();
const providerCache = new TTLCache({ maxEntries: 500 });
const verifyRateLimit = createRateLimitMiddleware({ windowMs: 15 * 60 * 1000, maxRequests: Number(process.env.RATE_LIMIT_VERIFY_MAX || 8), message: 'Too many verification requests. Please wait before trying again.' });
const uploadRateLimit = createRateLimitMiddleware({ windowMs: 15 * 60 * 1000, maxRequests: Number(process.env.RATE_LIMIT_UPLOAD_MAX || 15), message: 'Too many upload requests. Please wait before trying again.' });
const readRateLimit = createRateLimitMiddleware({ windowMs: 15 * 60 * 1000, maxRequests: 120, message: 'Too many API reads. Please wait before trying again.' });
const reviewRateLimit = createRateLimitMiddleware({ windowMs: 15 * 60 * 1000, maxRequests: 30, message: 'Too many review submissions. Please wait before trying again.' });

if (!process.env.DATABASE_URL) {
  console.error('Startup blocked: DATABASE_URL is missing. Copy .env.example to .env and configure PostgreSQL.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : undefined,
  max: Number(process.env.PG_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  application_name: 'doom-verification'
});

const allowedExtensions = new Set(['.pdf', '.txt', '.md', '.docx', '.png', '.jpg', '.jpeg', '.webp']);
const allowedMimeByExtension = {
  '.pdf': ['application/pdf', 'application/octet-stream'],
  '.txt': ['text/plain', 'application/octet-stream'],
  '.md': ['text/markdown', 'text/plain', 'application/octet-stream'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/octet-stream'],
  '.png': ['image/png', 'application/octet-stream'],
  '.jpg': ['image/jpeg', 'application/octet-stream'],
  '.jpeg': ['image/jpeg', 'application/octet-stream'],
  '.webp': ['image/webp', 'application/octet-stream']
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxMb * 1024 * 1024, files: 1, fields: 5, fieldSize: maxTextChars * 4, parts: 6 },
  fileFilter(_req, file, callback) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!allowedExtensions.has(ext)) {
      return callback(new HttpError(415, 'Unsupported file type. Use PDF, TXT, MD, DOCX, PNG, JPG, JPEG or WEBP.'));
    }
    const allowedMimes = allowedMimeByExtension[ext] || [];
    if (file.mimetype && !allowedMimes.includes(file.mimetype.toLowerCase())) {
      return callback(new HttpError(415, 'The uploaded file extension and content type do not match.'));
    }
    callback(null, true);
  }
});

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  const allowedOrigins = (process.env.CORS_ORIGIN || '').split(',').map(v => v.trim()).filter(Boolean);
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Idempotency-Key');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '1mb' }));

async function initializeDatabase() {
  await pool.query('SELECT 1');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS verifications (
      id BIGSERIAL PRIMARY KEY,
      submitted_text TEXT NOT NULL DEFAULT '',
      extracted_text TEXT NOT NULL DEFAULT '',
      overall_verdict TEXT NOT NULL DEFAULT 'UNVERIFIED',
      claims_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      uploaded_evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      limitations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      provider_status_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      ml_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      gemini_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      model_version TEXT,
      request_hash TEXT,
      needs_review BOOLEAN NOT NULL DEFAULT FALSE,
      review_status TEXT NOT NULL DEFAULT 'none',
      human_verdict TEXT,
      review_notes TEXT,
      reviewed_at TIMESTAMPTZ,
      checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE verifications ADD COLUMN IF NOT EXISTS uploaded_evidence_json JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE verifications ADD COLUMN IF NOT EXISTS gemini_json JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE verifications ADD COLUMN IF NOT EXISTS model_version TEXT;
    ALTER TABLE verifications ADD COLUMN IF NOT EXISTS request_hash TEXT;
    ALTER TABLE verifications ADD COLUMN IF NOT EXISTS needs_review BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE verifications ADD COLUMN IF NOT EXISTS review_status TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE verifications ADD COLUMN IF NOT EXISTS human_verdict TEXT;
    ALTER TABLE verifications ADD COLUMN IF NOT EXISTS review_notes TEXT;
    ALTER TABLE verifications ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

    CREATE INDEX IF NOT EXISTS idx_verifications_created_at ON verifications(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_verifications_verdict ON verifications(overall_verdict);
    CREATE INDEX IF NOT EXISTS idx_verifications_review_queue ON verifications(needs_review, review_status, created_at DESC);

    CREATE TABLE IF NOT EXISTS verification_claims (
      id BIGSERIAL PRIMARY KEY,
      verification_id BIGINT NOT NULL REFERENCES verifications(id) ON DELETE CASCADE,
      claim_text TEXT NOT NULL,
      verdict TEXT NOT NULL,
      explanation TEXT NOT NULL DEFAULT '',
      evidence_strength TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_verification_claims_verification_id ON verification_claims(verification_id);

    CREATE TABLE IF NOT EXISTS ml_predictions (
      verification_id BIGINT PRIMARY KEY REFERENCES verifications(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      prediction TEXT,
      probabilities_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      model_version TEXT,
      model_mode TEXT,
      warning TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS fact_check_results (
      id BIGSERIAL PRIMARY KEY,
      verification_id BIGINT NOT NULL REFERENCES verifications(id) ON DELETE CASCADE,
      evidence_id TEXT NOT NULL,
      claim_text TEXT NOT NULL DEFAULT '',
      publisher TEXT NOT NULL DEFAULT '',
      textual_rating TEXT NOT NULL DEFAULT '',
      normalized_verdict TEXT NOT NULL DEFAULT 'UNVERIFIED',
      review_date TEXT,
      retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_fact_check_results_verification_id ON fact_check_results(verification_id);

    CREATE TABLE IF NOT EXISTS evidence_metadata (
      id BIGSERIAL PRIMARY KEY,
      verification_id BIGINT NOT NULL REFERENCES verifications(id) ON DELETE CASCADE,
      evidence_id TEXT NOT NULL,
      evidence_type TEXT NOT NULL,
      publisher TEXT,
      publisher_site TEXT,
      file_name TEXT,
      mime_type TEXT,
      file_size_bytes BIGINT,
      extracted_characters INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_evidence_metadata_verification_id ON evidence_metadata(verification_id);

    CREATE TABLE IF NOT EXISTS source_references (
      id BIGSERIAL PRIMARY KEY,
      fact_check_result_id BIGINT REFERENCES fact_check_results(id) ON DELETE CASCADE,
      verification_id BIGINT NOT NULL REFERENCES verifications(id) ON DELETE CASCADE,
      evidence_id TEXT NOT NULL,
      source_url TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      review_date TEXT,
      publisher_rating TEXT,
      retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_source_references_verification_id ON source_references(verification_id);
  `);
}

function safeHttpUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function firstSentence(text) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  const match = normalized.match(/^.{1,500}?(?:[.!?](?=\s|$)|$)/);
  return (match?.[0] || normalized.slice(0, 500)).trim().slice(0, 500);
}

async function extractDocumentText(file) {
  if (!file?.buffer?.length) throw new HttpError(400, 'The uploaded file is empty.');
  const ext = path.extname(file.originalname).toLowerCase();
  if (ext === '.txt' || ext === '.md') return file.buffer.toString('utf8');
  if (ext === '.pdf') {
    const result = await pdf(file.buffer);
    const pageCount = Number(result.numpages || 0);
    if (pageCount > maxPdfPages) throw new HttpError(413, `PDF contains ${pageCount} pages; the configured limit is ${maxPdfPages}.`);
    return String(result.text || '');
  }
  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    return String(result.value || '');
  }
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
    const worker = await createWorker('eng');
    try {
      const result = await worker.recognize(file.buffer);
      return String(result.data.text || '');
    } finally {
      await worker.terminate();
    }
  }
  throw new HttpError(415, 'Unsupported file type.');
}

async function searchFactChecks(query) {
  const key = process.env.GOOGLE_FACT_CHECK_API_KEY?.trim();
  if (!key) return { items: [], status: 'not_configured' };
  const cacheKey = `factcheck:${crypto.createHash('sha256').update(`${key}:${String(query || '').toLowerCase().trim()}`).digest('hex')}`;
  const cached = providerCache.get(cacheKey);
  if (cached) return { ...cached, cache: 'hit' };
  const url = new URL('https://factchecktools.googleapis.com/v1alpha1/claims:search');
  url.searchParams.set('query', String(query || '').slice(0, 500));
  url.searchParams.set('pageSize', '10');
  url.searchParams.set('key', key);

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (response.status === 401 || response.status === 403) return { items: [], status: 'unauthorized_or_api_disabled' };
    if (response.status === 429) return { items: [], status: 'quota_exceeded' };
    if (!response.ok) return { items: [], status: `api_error_${response.status}` };
    const data = await response.json();
    const result = { items: Array.isArray(data.claims) ? data.claims : [], status: 'connected' };
    providerCache.set(cacheKey, result, 5 * 60 * 1000);
    return { ...result, cache: 'miss' };
  } catch (error) {
    return { items: [], status: error?.name === 'TimeoutError' ? 'timeout' : 'offline' };
  }
}

async function callMl(text) {
  if (String(text || '').trim().length < 20) {
    return { status: 'skipped_short_text', message: 'The supplementary ML endpoint requires at least 20 characters; Gemini verification still runs.' };
  }
  const base = (process.env.ML_SERVICE_URL || 'http://127.0.0.1:8001').replace(/\/$/, '');
  try {
    const response = await fetch(`${base}/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: String(text).slice(0, maxTextChars) }),
      signal: AbortSignal.timeout(12000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = typeof payload.detail === 'string' ? payload.detail : '';
      if (response.status === 503) return { status: 'model_not_trained', message: detail || 'A genuine trained model is not available.' };
      return { status: `service_error_${response.status}` };
    }
    return { status: 'connected', ...payload };
  } catch (error) {
    return { status: error?.name === 'TimeoutError' ? 'timeout' : 'offline' };
  }
}

async function getMlHealth() {
  const base = (process.env.ML_SERVICE_URL || 'http://127.0.0.1:8001').replace(/\/$/, '');
  try {
    const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(3000) });
    const body = await response.json().catch(() => ({}));
    return { ...body, status: response.ok ? (body.modelTrained ? 'ready' : 'model_not_trained') : 'unavailable' };
  } catch {
    return { status: 'offline' };
  }
}

function mapFactCheckResults(items, query) {
  const evidence = [];
  const reviews = [];
  for (const item of items) {
    const claim = item?.claim || {};
    const claimText = String(claim.text || query);
    for (const review of (Array.isArray(item?.claimReview) ? item.claimReview : [])) {
      const evidenceId = `fc-${evidence.length + 1}`;
      const publisher = String(review?.publisher?.name || 'Unknown publisher');
      const publisherSite = safeHttpUrl(review?.publisher?.site || '');
      const url = safeHttpUrl(review?.url || '');
      const rating = String(review?.textualRating || '');
      const normalizedVerdict = normalizedRatingVerdict(rating);
      const entry = {
        evidenceId,
        claimText,
        title: String(review?.title || claimText || 'Fact-check review'),
        url,
        publisher,
        publisherSite,
        publishedAt: String(review?.reviewDate || ''),
        retrievedAt: new Date().toISOString(),
        publisherRating: rating,
        normalizedVerdict
      };
      evidence.push(entry);
      reviews.push({ evidenceId, claimText, rating, normalizedVerdict, publisher });
    }
  }
  return { evidence, reviews };
}

async function persistVerification(payload) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query(`
      INSERT INTO verifications
        (submitted_text, extracted_text, overall_verdict, claims_json, evidence_json,
         uploaded_evidence_json, limitations_json, provider_status_json, ml_json, gemini_json,
         model_version, request_hash, needs_review, review_status, checked_at)
      VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15::timestamptz)
      RETURNING id
    `, [
      payload.submittedText, payload.documentText, payload.overallVerdict,
      JSON.stringify(payload.claims), JSON.stringify(payload.evidence),
      JSON.stringify(payload.uploadedEvidence), JSON.stringify(payload.limitations),
      JSON.stringify(payload.providerStatus), JSON.stringify(payload.mlClassification), JSON.stringify(payload.geminiAnalysis),
      payload.modelVersion || null, payload.requestHash, payload.needsReview, payload.reviewStatus, payload.checkedAt
    ]);
    const verificationId = inserted.rows[0].id;

    for (const claim of payload.claims) {
      await client.query(`
        INSERT INTO verification_claims
          (verification_id, claim_text, verdict, explanation, evidence_strength)
        VALUES ($1,$2,$3,$4,$5)
      `, [verificationId, claim.claimText, claim.verdict, claim.explanation, claim.evidenceStrength]);
    }

    await client.query(`
      INSERT INTO ml_predictions
        (verification_id, status, prediction, probabilities_json, model_version, model_mode, warning)
      VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7)
    `, [
      verificationId, payload.mlClassification.status || 'unknown',
      payload.mlClassification.prediction || null,
      JSON.stringify(payload.mlClassification.probabilities || {}),
      payload.modelVersion || null,
      payload.mlClassification.modelMode || null,
      payload.mlClassification.warning || null
    ]);

    for (const item of payload.evidence) {
      let factCheckResultId = null;
      if (item.sourceType === 'google_fact_check') {
        const factCheck = await client.query(`
          INSERT INTO fact_check_results
            (verification_id, evidence_id, claim_text, publisher, textual_rating, normalized_verdict, review_date, retrieved_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz)
          RETURNING id
        `, [verificationId, item.evidenceId, item.claimText || '', item.publisher,
          item.publisherRating || '', item.normalizedVerdict || 'UNVERIFIED', item.publishedAt || null, item.retrievedAt]);
        factCheckResultId = factCheck.rows[0].id;
      }

      await client.query(`
        INSERT INTO evidence_metadata
          (verification_id, evidence_id, evidence_type, publisher, publisher_site)
        VALUES ($1,$2,$3,$4,$5)
      `, [verificationId, item.evidenceId, item.sourceType || 'external_source', item.publisher || null, item.publisherSite || null]);

      if (item.url) {
        await client.query(`
          INSERT INTO source_references
            (fact_check_result_id, verification_id, evidence_id, source_url, title, review_date, publisher_rating, retrieved_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz)
        `, [factCheckResultId, verificationId, item.evidenceId, item.url,
          item.title || '', item.publishedAt || null, item.publisherRating || null, item.retrievedAt]);
      }
    }

    for (const item of payload.uploadedEvidence) {
      await client.query(`
        INSERT INTO evidence_metadata
          (verification_id, evidence_id, evidence_type, file_name, mime_type, file_size_bytes, extracted_characters)
        VALUES ($1,$2,'user_upload',$3,$4,$5,$6)
      `, [verificationId, item.evidenceId, item.fileName, item.mimeType, item.fileSizeBytes, item.extractedCharacters]);
    }

    await client.query('COMMIT');
    return verificationId;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Frontend assets are served explicitly; project source files and .env are not exposed.
app.get('/', (_req, res) => res.sendFile(path.join(root, 'index.html')));
app.get('/index.html', (_req, res) => res.sendFile(path.join(root, 'index.html')));
app.get('/style.css', (_req, res) => res.sendFile(path.join(root, 'style.css')));
app.get('/script.js', (_req, res) => res.sendFile(path.join(root, 'script.js')));

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    const ml = await getMlHealth();
    res.json({
      status: 'ok',
      service: 'DOOM verification API',
      database: 'connected',
      databaseType: 'PostgreSQL',
      factCheckConfigured: Boolean(process.env.GOOGLE_FACT_CHECK_API_KEY),
      googleFactCheck: process.env.GOOGLE_FACT_CHECK_API_KEY ? 'configured' : 'not_configured',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      gemini: process.env.GEMINI_API_KEY ? 'configured' : 'not_configured',
      geminiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      mlService: ml.status,
      mlModelTrained: Boolean(ml.modelTrained),
      mlModelVersion: ml.modelVersion || null
    });
  } catch {
    res.status(503).json({ status: 'error', database: 'disconnected', error: 'PostgreSQL connection failed.' });
  }
});


app.get('/api/model-info', readRateLimit, async (_req, res) => {
  const ml = await getMlHealth();
  res.json({
    primaryVerifier: 'Gemini with Google Search grounding',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    googleFactCheckConfigured: Boolean(process.env.GOOGLE_FACT_CHECK_API_KEY),
    supplementaryClassifier: {
      status: ml.status,
      trained: Boolean(ml.modelTrained),
      modelVersion: ml.modelVersion || null,
      warning: 'The optional text classifier is not a fact-check and never determines the final verdict.'
    }
  });
});

app.get('/api/stats', readRateLimit, async (_req, res, next) => {
  try {
    const result = await pool.query(`
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS last_7_days,
             COUNT(*) FILTER (WHERE needs_review AND review_status = 'pending')::int AS pending_reviews,
             COUNT(*) FILTER (WHERE review_status = 'reviewed')::int AS reviewed,
             COUNT(*) FILTER (WHERE review_status = 'reviewed' AND human_verdict = overall_verdict)::int AS reviewer_agreements
      FROM verifications
    `);
    const grouped = await pool.query('SELECT overall_verdict, COUNT(*)::int AS count FROM verifications GROUP BY overall_verdict');
    const row = result.rows[0];
    res.json({
      total: row.total,
      last7Days: row.last_7_days,
      byVerdict: Object.fromEntries(grouped.rows.map(item => [item.overall_verdict, item.count])),
      reviewQueue: {
        pending: row.pending_reviews,
        reviewed: row.reviewed,
        agreementRate: row.reviewed ? Number((row.reviewer_agreements / row.reviewed).toFixed(4)) : null
      },
      cache: providerCache.stats()
    });
  } catch (error) { next(error); }
});

app.get('/api/review', readRateLimit, async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    const [rows, count] = await Promise.all([
      pool.query(`SELECT id, submitted_text, overall_verdict, claims_json, evidence_json, gemini_json,
                         created_at, review_status
                  FROM verifications WHERE needs_review = TRUE AND review_status = 'pending'
                  ORDER BY created_at ASC LIMIT $1 OFFSET $2`, [limit, offset]),
      pool.query("SELECT COUNT(*)::int AS count FROM verifications WHERE needs_review = TRUE AND review_status = 'pending'")
    ]);
    res.json({
      total: count.rows[0].count, limit, offset,
      items: rows.rows.map(row => ({
        id: row.id, submittedText: row.submitted_text, overallVerdict: row.overall_verdict,
        claims: row.claims_json, evidence: row.evidence_json, geminiAnalysis: row.gemini_json || {},
        createdAt: row.created_at, reviewStatus: row.review_status
      }))
    });
  } catch (error) { next(error); }
});

app.post('/api/review/:id', reviewRateLimit, async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) throw new HttpError(400, 'Invalid review ID.');
    const humanVerdict = String(req.body?.humanVerdict || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (!['SUPPORTED', 'REFUTED', 'MIXED', 'UNVERIFIED'].includes(humanVerdict)) {
      throw new HttpError(400, 'humanVerdict must be SUPPORTED, REFUTED, MIXED, or UNVERIFIED.');
    }
    const notes = String(req.body?.notes || '').trim().slice(0, 2000);
    const updated = await pool.query(`
      UPDATE verifications SET human_verdict = $1, review_notes = $2,
        review_status = 'reviewed', reviewed_at = NOW()
      WHERE id = $3 AND needs_review = TRUE
      RETURNING id, overall_verdict, human_verdict, review_notes, review_status, reviewed_at
    `, [humanVerdict, notes || null, req.params.id]);
    if (!updated.rowCount) throw new HttpError(404, 'Pending review item not found.');
    const row = updated.rows[0];
    res.json({
      id: row.id, modelVerdict: row.overall_verdict, humanVerdict: row.human_verdict,
      notes: row.review_notes, reviewStatus: row.review_status, reviewedAt: row.reviewed_at,
      agreesWithModel: row.overall_verdict === row.human_verdict
    });
  } catch (error) { next(error); }
});

app.get('/api/history', readRateLimit, async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    const [rows, count] = await Promise.all([
      pool.query(`
        SELECT id, submitted_text, overall_verdict, claims_json, evidence_json,
               uploaded_evidence_json, provider_status_json, ml_json, gemini_json, model_version,
               needs_review, review_status, human_verdict, review_notes, reviewed_at, checked_at, created_at
        FROM verifications ORDER BY id DESC LIMIT $1 OFFSET $2
      `, [limit, offset]),
      pool.query('SELECT COUNT(*)::bigint AS count FROM verifications')
    ]);
    res.json({
      total: Number(count.rows[0].count), limit, offset,
      items: rows.rows.map(row => ({
        id: row.id,
        submittedText: row.submitted_text,
        overallVerdict: row.overall_verdict,
        claims: row.claims_json,
        evidence: row.evidence_json,
        uploadedEvidence: row.uploaded_evidence_json,
        providerStatus: row.provider_status_json,
        mlClassification: row.ml_json,
        geminiAnalysis: row.gemini_json || {},
        needsReview: row.needs_review, reviewStatus: row.review_status, humanVerdict: row.human_verdict,
        reviewNotes: row.review_notes, reviewedAt: row.reviewed_at,
        modelVersion: row.model_version,
        checkedAt: row.checked_at,
        createdAt: row.created_at
      }))
    });
  } catch (error) { next(error); }
});

app.get('/api/history/:id', readRateLimit, async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) throw new HttpError(400, 'Invalid history ID.');
    const result = await pool.query('SELECT * FROM verifications WHERE id = $1', [req.params.id]);
    if (!result.rowCount) throw new HttpError(404, 'Verification record not found.');
    const row = result.rows[0];
    res.json({
      id: row.id,
      submittedText: row.submitted_text,
      extractedText: row.extracted_text,
      overallVerdict: row.overall_verdict,
      claims: row.claims_json,
      evidence: row.evidence_json,
      uploadedEvidence: row.uploaded_evidence_json,
      limitations: row.limitations_json,
      providerStatus: row.provider_status_json,
      mlClassification: row.ml_json,
      geminiAnalysis: row.gemini_json || {},
      needsReview: row.needs_review, reviewStatus: row.review_status, humanVerdict: row.human_verdict,
      reviewNotes: row.review_notes, reviewedAt: row.reviewed_at,
      modelVersion: row.model_version,
      checkedAt: row.checked_at,
      createdAt: row.created_at
    });
  } catch (error) { next(error); }
});

app.delete('/api/history', reviewRateLimit, async (_req, res, next) => {
  try {
    const result = await pool.query('DELETE FROM verifications');
    res.json({ deleted: result.rowCount });
  } catch (error) { next(error); }
});

app.delete('/api/history/:id', reviewRateLimit, async (req, res, next) => {
  try {
    if (!/^\d+$/.test(req.params.id)) throw new HttpError(400, 'Invalid history ID.');
    const result = await pool.query('DELETE FROM verifications WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rowCount) throw new HttpError(404, 'Verification record not found.');
    res.json({ deleted: true, id: result.rows[0].id });
  } catch (error) { next(error); }
});

app.post('/api/upload', uploadRateLimit, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new HttpError(400, 'Choose a file to upload.');
    const extractedText = (await extractDocumentText(req.file)).replace(/\u0000/g, '').slice(0, maxTextChars);
    res.json({
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      extractedCharacters: extractedText.length,
      extractedText,
      note: 'Uploaded content is user-provided evidence. Its contents are not independently verified.'
    });
  } catch (error) { next(error); }
});

const inFlight = new Set();

// Set GEMINI_USE_SEARCH=false in .env to run Gemini without Google Search
// (needed on free-tier keys where search grounding returns HTTP 429).
const geminiUseSearch = () => String(process.env.GEMINI_USE_SEARCH ?? 'true').trim().toLowerCase() !== 'false';

async function verifyWithGeminiCached(args) {
  const credentialFingerprint = crypto.createHash('sha256').update(String(args.apiKey || '')).digest('hex').slice(0, 16);
  const cacheKey = `gemini:${crypto.createHash('sha256').update(JSON.stringify({
    text: args.text, factCheckReviews: args.factCheckReviews, model: args.model, useSearch: args.useSearch, credentialFingerprint
  })).digest('hex')}`;
  const cached = providerCache.get(cacheKey);
  if (cached) return { ...cached, cache: 'hit' };
  const result = await verifyWithGemini(args);
  if (result.status === 'connected') providerCache.set(cacheKey, result, 3 * 60 * 1000);
  return { ...result, cache: 'miss' };
}

app.post('/api/verify', verifyRateLimit, upload.single('file'), async (req, res, next) => {
  let requestHash;
  let ownsRequestLock = false;
  try {
    const submittedText = String(req.body?.text || '').replace(/\u0000/g, '').trim();
    let documentText = '';
    let uploadedEvidence = [];

    if (req.file) {
      documentText = (await extractDocumentText(req.file)).replace(/\u0000/g, '').trim().slice(0, maxTextChars);
      uploadedEvidence = [{
        evidenceId: 'upload-1',
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        fileSizeBytes: req.file.size,
        extractedCharacters: documentText.length,
        status: 'user_supplied_not_independently_verified'
      }];
    }

    const checkedText = [submittedText, documentText].filter(Boolean).join('\n\n').slice(0, maxTextChars).trim();
    if (checkedText.length < 8) {
      throw new HttpError(400, 'Please provide at least 8 characters of claim text or readable uploaded content.');
    }

    // If the user entered a specific claim, retain it. Otherwise Gemini extracts
    // the factual claims from the uploaded article/document.
    const requestClaim = submittedText || firstSentence(documentText);
    const query = firstSentence(requestClaim);
    requestHash = crypto.createHash('sha256').update(checkedText).digest('hex');
    if (inFlight.has(requestHash)) throw new HttpError(409, 'This exact submission is already being processed.');
    inFlight.add(requestHash);
    ownsRequestLock = true;

    const [factChecks, ml] = await Promise.all([
      searchFactChecks(query),
      callMl(checkedText)
    ]);
    const mapped = mapFactCheckResults(factChecks.items, query);
    mapped.evidence = mapped.evidence.map(item => ({ ...item, sourceType: 'google_fact_check' }));

    // Gemini is the primary evidence assessment; its Google Search tool retrieves
    // current sources and returns attributable source URLs in grounding metadata.
    const gemini = await verifyWithGeminiCached({
      text: checkedText,
      factCheckReviews: mapped.reviews.map(review => ({
        ...review,
        url: mapped.evidence.find(item => item.evidenceId === review.evidenceId)?.url || '',
        reviewDate: mapped.evidence.find(item => item.evidenceId === review.evidenceId)?.publishedAt || ''
      })),
      apiKey: process.env.GEMINI_API_KEY?.trim(),
      model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      useSearch: geminiUseSearch()
    });
    const knowledgeOnly = gemini.status === 'connected' && gemini.grounded === false;

    const evidence = [...mapped.evidence, ...(gemini.sources || [])];
    const hasIndependentWebSources = (gemini.sources || []).length > 0;
    const hasFactCheckReviews = mapped.reviews.length > 0;
    const hasEvidence = hasIndependentWebSources || hasFactCheckReviews;

    let claims = Array.isArray(gemini.claims) ? gemini.claims : [];
    if (!claims.length) {
      const reviewVerdict = deriveReviewVerdict(mapped.reviews);
      claims = [{
        claimText: requestClaim,
        verdict: gemini.status === 'connected' && !hasEvidence ? 'UNVERIFIED' : reviewVerdict,
        explanation: gemini.status === 'connected'
          ? (gemini.summary || 'Gemini did not extract a separately assessable factual claim from the submitted material.')
          : (hasFactCheckReviews
            ? 'Gemini could not complete the assessment. This fallback summarizes the published fact-check ratings returned for the query; open the reviews and check their relevance and dates.'
            : `Gemini assessment unavailable (${gemini.status}). No matching published fact-check review was found, so the claim remains unverified.`),
        evidenceStrength: hasEvidence ? 'Limited — inspect the linked source material.' : 'Insufficient external evidence'
      }];
    }

    // Do not allow the model to issue a truth verdict without retrieved sources
    // or a matching published ClaimReview record.
    claims = claims.map(claim => {
      const citations = claimSpecificCitations({ claim, query, evidence });
      const claimHasEvidence = citations.length > 0;
      if (knowledgeOnly && !claimHasEvidence) {
        // Search is switched off: keep Gemini's verdict but label it clearly.
        return {
          claimText: claim.claimText || requestClaim,
          verdict: claim.verdict,
          explanation: `Based on the AI model's general knowledge only; no web sources were retrieved. ${claim.explanation || ''}`.trim(),
          evidenceStrength: 'Model knowledge only — not source-verified',
          citations
        };
      }
      const verdict = claimHasEvidence ? claim.verdict : 'UNVERIFIED';
      const explanation = !claimHasEvidence
        ? 'No retrieved source could be linked to this specific claim. The available material is insufficient to establish whether it is true or false.'
        : claim.explanation;
      return {
        claimText: claim.claimText || requestClaim,
        verdict,
        explanation: explanation || 'See the linked evidence and source dates before relying on this assessment.',
        evidenceStrength: claimHasEvidence ? (claim.evidenceStrength || 'Limited — inspect the linked source material.') : 'Insufficient claim-specific evidence',
        citations
      };
    });

    // If Gemini itself failed, use Fact Check ratings only as a transparent fallback.
    if (gemini.status !== 'connected' && hasFactCheckReviews) {
      const reviewVerdict = deriveReviewVerdict(mapped.reviews);
      if (reviewVerdict !== 'UNVERIFIED') {
        claims = [{
          claimText: requestClaim,
          verdict: reviewVerdict,
          explanation: 'Gemini was unavailable. This fallback summarizes existing publisher fact-check ratings returned by Google; review each source for relevance, context and publication date.',
          evidenceStrength: 'Published fact-check reviews found; independent assessment unavailable.',
          citations: mapped.reviews.map(item => ({ evidenceId: item.evidenceId, stance: String(item.normalizedVerdict).toLowerCase() }))
        }];
      }
    }

    const overallVerdict = deriveOverallVerdict(claims);
    const mlClassification = ml.status === 'connected'
      ? {
          status: 'connected',
          prediction: ml.prediction,
          probabilities: ml.probabilities || {},
          modelMode: ml.modelMode || 'unknown',
          modelVersion: ml.modelVersion || null,
          warning: ml.warning || 'Supplementary text classification only. Not proof of factual accuracy.'
        }
      : { status: ml.status, message: ml.message || 'A trained ML prediction is unavailable. This does not stop evidence-based verification.' };

    const providerStatus = {
      gemini: gemini.status,
      geminiModel: gemini.model || process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      googleSearchGrounding: hasIndependentWebSources ? 'sources_returned' : knowledgeOnly ? 'disabled_model_knowledge_only' : gemini.status === 'connected' ? 'no_sources_returned' : 'unavailable',
      googleFactCheck: factChecks.status,
      googleFactCheckReviews: mapped.reviews.length,
      scikitLearn: ml.status,
      factCheckCache: factChecks.cache || 'not_cached',
      geminiCache: gemini.cache || 'not_cached',
      note: 'Gemini assesses claims against retrieved sources. Google Fact Check returns previously published reviews. Scikit-learn remains supplementary and never determines the final verdict.'
    };
    const limitations = [
      'AI-assisted assessments can be wrong. Open the cited sources, check dates and context, and independently review important claims.',
      knowledgeOnly ? 'Google Search grounding is switched off (GEMINI_USE_SEARCH=false). The AI verdict comes from the model\'s own knowledge and is not source-verified; treat it as a hint, not proof.' : !hasIndependentWebSources ? 'Gemini did not return citable Google Search grounding sources for this request.' : 'Google Search grounding sources are shown as external evidence; source quality and relevance still require human review.',
      !hasFactCheckReviews ? 'No matching published Google Fact Check review was returned. This alone does not establish truth or falsity.' : 'Google Fact Check reviews are publisher assessments and may differ in scope, date or wording from the submitted claim.',
      ml.status !== 'connected' ? 'The Scikit-learn classifier is unavailable or not trained; it is supplementary and does not block Gemini evidence assessment.' : 'Scikit-learn output is a supplementary text-pattern signal, not independent fact verification.',
      req.file ? 'Uploaded content is user-provided material and is not automatically treated as independent proof.' : 'No file was uploaded.'
    ];
    if (gemini.status !== 'connected') limitations.push(`Gemini provider status: ${gemini.status}. ${gemini.message || 'Check the Gemini API key, model access, quota and server logs.'}`);

    const checkedAt = new Date().toISOString();
    const modelVersion = ml.modelVersion || null;
    const needsReview = shouldFlagForHumanReview({ verdict: overallVerdict, providerStatus: gemini.status });
    const reviewStatus = needsReview ? 'pending' : 'not_required';
    const geminiAnalysis = {
      status: gemini.status,
      model: gemini.model || process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      summary: gemini.summary || '',
      searchQueries: gemini.searchQueries || [],
      searchSuggestionsHtml: gemini.searchSuggestionsHtml || '',
      message: gemini.message || ''
    };
    const payload = {
      submittedText,
      documentText,
      overallVerdict,
      claims,
      evidence,
      uploadedEvidence,
      limitations,
      providerStatus,
      mlClassification,
      geminiAnalysis,
      modelVersion,
      requestHash,
      needsReview,
      reviewStatus,
      checkedAt
    };

    const id = await persistVerification(payload);
    res.json({
      id, claims, evidence, uploadedEvidence, overallVerdict,
      mlClassification, geminiAnalysis, limitations, providerStatus,
      needsReview, reviewStatus,
      extractedText: documentText, submittedText, checkedText, checkedAt, modelVersion
    });
  } catch (error) {
    next(error);
  } finally {
    if (requestHash && ownsRequestLock) inFlight.delete(requestHash);
  }
});

app.use((err, _req, res, _next) => {
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error('API error:', err?.message || 'Unknown server error');
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: `File is larger than the ${maxMb} MB upload limit.` });
    }
    const status = ['LIMIT_FILE_COUNT', 'LIMIT_FIELD_COUNT', 'LIMIT_PART_COUNT', 'LIMIT_FIELD_KEY'].includes(err.code) ? 400 : 413;
    return res.status(status).json({ error: 'The upload contains too many parts or fields, or an oversized field.' });
  }
  res.status(status).json({ error: status >= 500 ? 'The server could not complete the request. Check the service logs.' : err.message });
});

async function start() {
  try {
    await initializeDatabase();
    const server = app.listen(port, () => {
      console.log(`DOOM verification API listening on http://localhost:${port}`);
      console.log('PostgreSQL connected; schema initialized.');
    });

    async function shutdown() {
      server.close(async () => {
        await pool.end();
        process.exit(0);
      });
    }
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    console.error('Startup failed: PostgreSQL connection/schema initialization failed.');
    console.error(error?.message || error);
    await pool.end().catch(() => {});
    process.exit(1);
  }
}

start();
