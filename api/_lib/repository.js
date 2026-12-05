import { CORE_SCHEMA_SQL } from './schemaDdl.js';
import {
  ALLOWED_COLLECTION_KEYS,
  getActiveAdminMeta,
  sanitizeCollectionForResponse
} from './security.js';
import { withTransaction } from '../db.js';

let schemaChecked = false;

export async function ensureSchema(pool) {
  if (!pool || schemaChecked) return;
  const check = await pool.query("SELECT to_regclass('public.collection_sync_meta') AS tbl");
  if (!check.rows[0]?.tbl) {
    await pool.query(CORE_SCHEMA_SQL);
  }
  schemaChecked = true;
}

const PUBLIC_EMPTY_KEYS = new Set(['act_regs', 'mem_regs', 'audit_logs', 'notifications']);

// Table-driven field specifications for relational list tables: [jsKey, dbCol, type, defaultVal]
const TABLE_CONFIGS = {
  divisions: {
    table: 'divisions',
    idPrefix: 'div',
    cols: [
      ['id', 'id', 'text', ''],
      ['name', 'name', 'text', ''],
      ['code', 'code', 'text', ''],
      ['tagline', 'tagline', 'text', ''],
      ['shortDesc', 'short_desc', 'text', ''],
      ['mainTasks', 'main_tasks', 'json', []],
      ['equipment', 'equipment', 'json', []],
      ['coverImage', 'cover_image', 'text', ''],
      ['logoUrl', 'logo_url', 'text', ''],
      ['stats', 'stats', 'json', {}]
    ]
  },
  members: {
    table: 'members',
    idPrefix: 'mem',
    publicFilter: 'is_published = TRUE',
    cols: [
      ['id', 'id', 'text', ''],
      ['name', 'name', 'text', ''],
      ['nia', 'nia', 'text', ''],
      ['generation', 'generation', 'text', ''],
      ['joinYear', 'join_year', 'int', null],
      ['faculty', 'faculty', 'text', ''],
      ['membershipStatus', 'membership_status', 'text', 'Anggota Tetap'],
      ['specializationDivision', 'specialization_division', 'text', 'Hutan Gunung'],
      ['phone', 'phone', 'text', ''],
      ['email', 'email', 'text', ''],
      ['achievements', 'achievements', 'text', ''],
      ['photoUrl', 'photo_url', 'text', ''],
      ['isPublished', 'is_published', 'bool', true]
    ]
  },
  programs: {
    table: 'work_programs',
    idPrefix: 'proker',
    cols: [
      ['id', 'id', 'text', ''],
      ['name', 'name', 'text', ''],
      ['divisionOrField', 'division_or_field', 'text', ''],
      ['targetAudience', 'target_audience', 'text', ''],
      ['timeline', 'timeline', 'text', ''],
      ['output', 'output', 'text', ''],
      ['budgetEstimated', 'budget_estimated', 'text', ''],
      ['status', 'status', 'text', 'Rencana'],
      ['imageUrl', 'image_url', 'text', '']
    ]
  },
  activities: {
    table: 'activities',
    idPrefix: 'act',
    cols: [
      ['id', 'id', 'text', ''],
      ['name', 'name', 'text', ''],
      ['type', 'type', 'text', 'Ekspedisi'],
      ['description', 'description', 'text', ''],
      ['location', 'location', 'text', ''],
      ['startDate', 'start_date', 'text', ''],
      ['endDate', 'end_date', 'text', ''],
      ['pic', 'pic', 'text', ''],
      ['committeeSummary', 'committee_summary', 'text', ''],
      ['budget', 'budget', 'text', ''],
      ['status', 'status', 'text', 'Akan Datang'],
      ['isRegistrationOpen', 'is_registration_open', 'bool', false],
      ['maxParticipants', 'max_participants', 'int', 30],
      ['registeredCount', 'registered_count', 'int', 0],
      ['posterUrl', 'poster_url', 'text', ''],
      ['documentationImages', 'documentation_images', 'json', []],
      ['reportSummary', 'report_summary', 'text', '']
    ]
  },
  act_regs: {
    table: 'activity_registrations',
    idPrefix: 'act-reg',
    fkCheck: { jsKey: 'activityId', refTable: 'activities' },
    cols: [
      ['id', 'id', 'text', ''],
      ['activityId', 'activity_id', 'nullable_text', null],
      ['activityName', 'activity_name', 'text', ''],
      ['participantName', 'participant_name', 'text', ''],
      ['identityNumber', 'identity_number', 'text', ''],
      ['institution', 'institution', 'text', ''],
      ['phone', 'phone', 'text', ''],
      ['email', 'email', 'text', ''],
      ['registeredAt', 'registered_at', 'text', ''],
      ['attendanceStatus', 'attendance_status', 'text', 'Belum Hadir']
    ]
  },
  mem_regs: {
    table: 'member_registrations',
    idPrefix: 'reg',
    cols: [
      ['id', 'id', 'text', ''],
      ['fullName', 'full_name', 'text', ''],
      ['nim', 'nim', 'text', ''],
      ['faculty', 'faculty', 'text', ''],
      ['phone', 'phone', 'text', ''],
      ['reason', 'reason', 'text', ''],
      ['createdAt', 'created_at_label', 'text', ''],
      ['status', 'status', 'text', 'Menunggu Tinjauan']
    ]
  },
  news: {
    table: 'news',
    idPrefix: 'news',
    publicFilter: 'is_draft = FALSE',
    cols: [
      ['id', 'id', 'text', ''],
      ['title', 'title', 'text', ''],
      ['slug', 'slug', 'text', ''],
      ['category', 'category', 'text', ''],
      ['author', 'author', 'text', ''],
      ['publishedDate', 'published_date', 'text', ''],
      ['summary', 'summary', 'text', ''],
      ['content', 'content', 'text', ''],
      ['coverImageUrl', 'cover_image_url', 'text', ''],
      ['tags', 'tags', 'json', []],
      ['isDraft', 'is_draft', 'bool', false]
    ]
  },
  gallery: {
    table: 'gallery',
    idPrefix: 'gal',
    cols: [
      ['id', 'id', 'text', ''],
      ['title', 'title', 'text', ''],
      ['category', 'category', 'text', ''],
      ['imageUrl', 'image_url', 'text', ''],
      ['date', 'date_label', 'text', ''],
      ['location', 'location', 'text', ''],
      ['description', 'description', 'text', '']
    ]
  },
  diklatsar: {
    table: 'diklatsar_events',
    idPrefix: 'dks',
    cols: [
      ['id', 'id', 'text', ''],
      ['batchNumber', 'batch_number', 'text', ''],
      ['batchName', 'batch_name', 'text', ''],
      ['year', 'year', 'text', ''],
      ['location', 'location', 'text', ''],
      ['graduatedCount', 'graduated_count', 'int', 0],
      ['historyNotes', 'history_notes', 'text', ''],
      ['coverImage', 'cover_image', 'text', ''],
      ['photos', 'photos', 'json', []]
    ]
  },
  achievements: {
    table: 'achievements',
    idPrefix: 'ach',
    cols: [
      ['id', 'id', 'text', ''],
      ['title', 'title', 'text', ''],
      ['category', 'category', 'text', ''],
      ['level', 'level', 'text', ''],
      ['year', 'year', 'int', null],
      ['recipient', 'recipient', 'text', ''],
      ['certificateImageUrl', 'certificate_image_url', 'text', ''],
      ['description', 'description', 'text', '']
    ]
  },
  alumni: {
    table: 'alumni',
    idPrefix: 'alm',
    publicFilter: 'is_published = TRUE',
    cols: [
      ['id', 'id', 'text', ''],
      ['name', 'name', 'text', ''],
      ['nia', 'nia', 'text', ''],
      ['batchNumber', 'batch_number', 'text', ''],
      ['graduationYear', 'graduation_year', 'int', null],
      ['currentCareer', 'current_career', 'text', ''],
      ['companyOrInstitution', 'company_or_institution', 'text', ''],
      ['testimony', 'testimony', 'text', ''],
      ['photoUrl', 'photo_url', 'text', ''],
      ['isPublished', 'is_published', 'bool', false]
    ]
  },
  audit_logs: {
    table: 'audit_logs',
    idPrefix: 'log',
    noUpdatedAt: true,
    cols: [
      ['id', 'id', 'text', ''],
      ['timestamp', 'timestamp_label', 'text', ''],
      ['user', 'user_email', 'text', ''],
      ['action', 'action', 'text', ''],
      ['module', 'module', 'text', ''],
      ['details', 'details', 'text', '']
    ]
  },
  notifications: {
    table: 'notifications',
    idPrefix: 'notif',
    noUpdatedAt: true,
    cols: [
      ['id', 'id', 'text', ''],
      ['title', 'title', 'text', ''],
      ['message', 'message', 'text', ''],
      ['type', 'type', 'text', 'info'],
      ['createdAt', 'created_at_label', 'text', ''],
      ['isRead', 'is_read', 'bool', false]
    ]
  }
};

const SETTINGS_SCALAR_MAP = [
  ['organizationName', 'organization_name', 'text'],
  ['shortName', 'short_name', 'text'],
  ['brandTitle', 'brand_title', 'text'],
  ['brandBadge', 'brand_badge', 'text'],
  ['brandSubtitle', 'brand_subtitle', 'text'],
  ['tagline', 'tagline', 'text'],
  ['footerDescription', 'footer_description', 'text'],
  ['footerCopyright', 'footer_copyright', 'text'],
  ['establishedYear', 'established_year', 'text'],
  ['baseCampus', 'base_campus', 'text'],
  ['logoUrl', 'logo_url', 'text'],
  ['navMenus', 'nav_menus', 'json'],
  ['chairmanName', 'chairman_name', 'text'],
  ['chairmanTitle', 'chairman_title', 'text'],
  ['chairmanNia', 'chairman_nia', 'text'],
  ['chairmanGreeting', 'chairman_greeting', 'text'],
  ['chairmanPhotoUrl', 'chairman_photo_url', 'text'],
  ['heroHeadline', 'hero_headline', 'text'],
  ['heroSubheadline', 'hero_subheadline', 'text'],
  ['heroSlides', 'hero_slides', 'json'],
  ['stats', 'stats', 'json'],
  ['announcementTicker', 'announcement_ticker', 'text'],
  ['secretariatAddress', 'secretariat_address', 'text'],
  ['email', 'email', 'text'],
  ['phone', 'phone', 'text'],
  ['whatsappNumber', 'whatsapp_number', 'text'],
  ['operationalHours', 'operational_hours', 'text'],
  ['socialMedia', 'social_media', 'json'],
  ['colors', 'colors', 'json'],
  ['registrationIsOpen', 'registration_is_open', 'bool'],
  ['registrationTitle', 'registration_title', 'text'],
  ['registrationSubtitle', 'registration_subtitle', 'text'],
  ['registrationGformUrl', 'registration_gform_url', 'text'],
  ['registrationGuideText', 'registration_guide_text', 'text'],
  ['registrationRequirements', 'registration_requirements', 'json'],
  ['registrationContactPersons', 'registration_contact_persons', 'json'],
  ['metaTitle', 'meta_title', 'text'],
  ['metaDescription', 'meta_description', 'text'],
  ['metaKeywords', 'meta_keywords', 'text']
];

const SETTINGS_KNOWN_KEYS = new Set([
  ...SETTINGS_SCALAR_MAP.map(([jsKey]) => jsKey),
  'adminAccount'
]);

const PROFILE_FIELD_MAP = [
  ['headerBadge', 'header_badge', 'text'],
  ['title', 'title', 'text'],
  ['subtitle', 'subtitle', 'text'],
  ['historyBadge', 'history_badge', 'text'],
  ['historyHeadline', 'history_headline', 'text'],
  ['historyShortDesc', 'history_short_desc', 'text'],
  ['establishedYear', 'established_year', 'text'],
  ['campusBase', 'campus_base', 'text'],
  ['logoUrl', 'logo_url', 'text'],
  ['history', 'history', 'text'],
  ['vision', 'vision', 'text'],
  ['missions', 'missions', 'json'],
  ['ethicsTitle', 'ethics_title', 'text'],
  ['ethicsPreamble', 'ethics_preamble', 'text'],
  ['codeOfEthics', 'code_of_ethics', 'json'],
  ['ethicsRatification', 'ethics_ratification', 'text'],
  ['symbolMeaning', 'symbol_meaning', 'json']
];

function coerceForDb(val, type, defaultVal) {
  if (type === 'json') {
    return JSON.stringify(val !== undefined && val !== null ? val : defaultVal);
  }
  if (type === 'bool') {
    return val === undefined || val === null ? Boolean(defaultVal) : Boolean(val);
  }
  if (type === 'int') {
    const parsed = parseInt(val, 10);
    return Number.isInteger(parsed) ? parsed : defaultVal;
  }
  if (type === 'nullable_text') {
    const s = val !== undefined && val !== null ? String(val).trim() : '';
    return s || null;
  }
  return val !== undefined && val !== null ? String(val) : String(defaultVal ?? '');
}

function rowToObj(row, cols) {
  const obj = {};
  for (const [jsKey, dbCol, type, defaultVal] of cols) {
    const raw = row[dbCol];
    if (raw === undefined || raw === null) {
      obj[jsKey] = type === 'nullable_text' ? '' : defaultVal;
    } else if (type === 'bool') {
      obj[jsKey] = Boolean(raw);
    } else if (type === 'int') {
      obj[jsKey] = Number(raw);
    } else {
      obj[jsKey] = raw;
    }
  }
  return obj;
}

async function touchSyncMeta(client, key) {
  await client.query(
    `INSERT INTO public.collection_sync_meta (collection_key, updated_at)
     VALUES ($1, NOW())
     ON CONFLICT (collection_key) DO UPDATE SET updated_at = NOW()`,
    [key]
  );
}

export async function getMetaTimestamps(pool) {
  const { rows } = await pool.query(
    'SELECT collection_key, updated_at FROM public.collection_sync_meta'
  );
  const timestamps = {};
  for (const row of rows) {
    if (!ALLOWED_COLLECTION_KEYS.has(row.collection_key)) continue;
    timestamps[row.collection_key] = row.updated_at ? new Date(row.updated_at).getTime() : 0;
  }
  return timestamps;
}

async function readSettings(pool, { isAdmin }) {
  const { rows } = await pool.query('SELECT * FROM public.site_settings WHERE id = 1');
  if (rows.length === 0) return null;
  const row = rows[0];
  const result = { ...(row.extra_json && typeof row.extra_json === 'object' ? row.extra_json : {}) };

  for (const [jsKey, dbCol, type] of SETTINGS_SCALAR_MAP) {
    if (type === 'bool') {
      result[jsKey] = Boolean(row[dbCol]);
    } else {
      result[jsKey] = row[dbCol] ?? (type === 'json' ? [] : '');
    }
  }

  if (isAdmin) {
    const adminMeta = await getActiveAdminMeta(pool);
    result.adminAccount = {
      email: adminMeta.email,
      isCustom: adminMeta.isCustom,
      updatedAt: adminMeta.updatedAt
    };
  }

  return sanitizeCollectionForResponse('settings', result, { isAdmin });
}

async function writeSettings(client, data) {
  const clean = data && typeof data === 'object' ? data : {};
  const extra = {};
  for (const [k, v] of Object.entries(clean)) {
    if (!SETTINGS_KNOWN_KEYS.has(k)) {
      extra[k] = v;
    }
  }

  const dbCols = [...SETTINGS_SCALAR_MAP.map(([, dbCol]) => dbCol), 'extra_json'];
  const values = [
    ...SETTINGS_SCALAR_MAP.map(([jsKey, , type]) =>
      coerceForDb(clean[jsKey], type, type === 'bool' ? true : type === 'json' ? (jsKey === 'stats' || jsKey === 'socialMedia' || jsKey === 'colors' ? {} : []) : '')
    ),
    JSON.stringify(extra)
  ];

  const placeholders = dbCols.map((_, idx) => `$${idx + 2}`).join(', ');
  const updateSet = dbCols.map((c) => `${c} = EXCLUDED.${c}`).join(', ');

  await client.query(
    `INSERT INTO public.site_settings (id, ${dbCols.join(', ')}, updated_at)
     VALUES ($1, ${placeholders}, NOW())
     ON CONFLICT (id) DO UPDATE SET ${updateSet}, updated_at = NOW()`,
    [1, ...values]
  );
  await touchSyncMeta(client, 'settings');
}

async function readProfile(pool) {
  const { rows } = await pool.query('SELECT * FROM public.organization_profiles WHERE id = 1');
  if (rows.length === 0) return null;
  const row = rows[0];
  const result = {};
  for (const [jsKey, dbCol, type] of PROFILE_FIELD_MAP) {
    result[jsKey] = row[dbCol] ?? (type === 'json' ? [] : '');
  }
  return result;
}

async function writeProfile(client, data) {
  const clean = data && typeof data === 'object' ? data : {};
  const dbCols = PROFILE_FIELD_MAP.map(([, dbCol]) => dbCol);
  const values = PROFILE_FIELD_MAP.map(([jsKey, , type]) =>
    coerceForDb(clean[jsKey], type, type === 'json' ? [] : '')
  );

  const placeholders = dbCols.map((_, idx) => `$${idx + 2}`).join(', ');
  const updateSet = dbCols.map((c) => `${c} = EXCLUDED.${c}`).join(', ');

  await client.query(
    `INSERT INTO public.organization_profiles (id, ${dbCols.join(', ')}, updated_at)
     VALUES ($1, ${placeholders}, NOW())
     ON CONFLICT (id) DO UPDATE SET ${updateSet}, updated_at = NOW()`,
    [1, ...values]
  );
  await touchSyncMeta(client, 'profile');
}

async function readPeriods(pool) {
  const [{ rows: periodRows }, { rows: officerRows }] = await Promise.all([
    pool.query('SELECT * FROM public.periods ORDER BY sort_order ASC, id ASC'),
    pool.query('SELECT * FROM public.period_officers ORDER BY sort_order ASC, id ASC')
  ]);

  if (periodRows.length === 0) return [];

  const officersByPeriod = new Map();
  for (const o of officerRows) {
    if (!officersByPeriod.has(o.period_id)) {
      officersByPeriod.set(o.period_id, []);
    }
    officersByPeriod.get(o.period_id).push({
      id: o.id,
      memberId: o.member_id || '',
      name: o.name,
      nia: o.nia || '',
      position: o.position || '',
      division: o.division || '',
      faculty: o.faculty || '',
      photoUrl: o.photo_url || ''
    });
  }

  return periodRows.map((p) => ({
    id: p.id,
    name: p.name,
    ...(p.start_year !== null ? { startYear: Number(p.start_year) } : {}),
    ...(p.end_year !== null ? { endYear: Number(p.end_year) } : {}),
    theme: p.theme || '',
    status: p.status || 'Demisioner',
    ...(p.group_photo_url ? { groupPhotoUrl: p.group_photo_url } : {}),
    members: officersByPeriod.get(p.id) || []
  }));
}

async function writePeriods(client, items) {
  const list = Array.isArray(items) ? items : [];
  const periodIds = [];

  const memberIdsRes = await client.query('SELECT id FROM public.members');
  const validMemberIds = new Set(memberIdsRes.rows.map((r) => r.id));

  for (let pIdx = 0; pIdx < list.length; pIdx++) {
    const p = list[pIdx];
    if (!p || typeof p !== 'object') continue;
    const pId = String(p.id || `period-${Date.now()}-${pIdx}`);
    periodIds.push(pId);

    const startYear = parseInt(p.startYear, 10);
    const endYear = parseInt(p.endYear, 10);

    await client.query(
      `INSERT INTO public.periods (id, name, start_year, end_year, theme, status, group_photo_url, sort_order, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         start_year = EXCLUDED.start_year,
         end_year = EXCLUDED.end_year,
         theme = EXCLUDED.theme,
         status = EXCLUDED.status,
         group_photo_url = EXCLUDED.group_photo_url,
         sort_order = EXCLUDED.sort_order,
         updated_at = NOW()`,
      [
        pId,
        String(p.name || 'Periode Baru'),
        Number.isInteger(startYear) ? startYear : null,
        Number.isInteger(endYear) ? endYear : null,
        String(p.theme || ''),
        String(p.status || 'Demisioner'),
        String(p.groupPhotoUrl || ''),
        pIdx
      ]
    );

    const officers = Array.isArray(p.members) ? p.members : [];
    const officerIds = [];
    for (let oIdx = 0; oIdx < officers.length; oIdx++) {
      const o = officers[oIdx];
      if (!o || typeof o !== 'object') continue;
      const oId = String(o.id || `peng-${pId}-${oIdx}`);
      officerIds.push(oId);
      const rawMemId = o.memberId ? String(o.memberId).trim() : '';
      const validMemId = rawMemId && validMemberIds.has(rawMemId) ? rawMemId : null;

      await client.query(
        `INSERT INTO public.period_officers (id, period_id, member_id, name, nia, position, division, faculty, photo_url, sort_order, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         ON CONFLICT (id) DO UPDATE SET
           period_id = EXCLUDED.period_id,
           member_id = EXCLUDED.member_id,
           name = EXCLUDED.name,
           nia = EXCLUDED.nia,
           position = EXCLUDED.position,
           division = EXCLUDED.division,
           faculty = EXCLUDED.faculty,
           photo_url = EXCLUDED.photo_url,
           sort_order = EXCLUDED.sort_order,
           updated_at = NOW()`,
        [
          oId,
          pId,
          validMemId,
          String(o.name || ''),
          String(o.nia || ''),
          String(o.position || ''),
          String(o.division || ''),
          String(o.faculty || ''),
          String(o.photoUrl || ''),
          oIdx
        ]
      );
    }

    if (officerIds.length > 0) {
      await client.query(
        'DELETE FROM public.period_officers WHERE period_id = $1 AND NOT (id = ANY($2::text[]))',
        [pId, officerIds]
      );
    } else {
      await client.query('DELETE FROM public.period_officers WHERE period_id = $1', [pId]);
    }
  }

  if (periodIds.length > 0) {
    await client.query('DELETE FROM public.periods WHERE NOT (id = ANY($1::text[]))', [periodIds]);
  } else {
    await client.query('DELETE FROM public.periods');
  }

  await touchSyncMeta(client, 'periods');
}

async function readListCollection(pool, key, config, { isAdmin }) {
  if (!isAdmin && PUBLIC_EMPTY_KEYS.has(key)) {
    return [];
  }
  const whereClause = !isAdmin && config.publicFilter ? `WHERE ${config.publicFilter}` : '';
  const { rows } = await pool.query(
    `SELECT * FROM public.${config.table} ${whereClause} ORDER BY sort_order ASC, id ASC`
  );
  const mapped = rows.map((r) => rowToObj(r, config.cols));
  return sanitizeCollectionForResponse(key, mapped, { isAdmin });
}

async function writeListCollection(client, key, items, config) {
  const list = Array.isArray(items) ? items : [];
  const validFkIds = config.fkCheck
    ? new Set((await client.query(`SELECT id FROM public.${config.fkCheck.refTable}`)).rows.map((r) => r.id))
    : null;

  const dbCols = [...config.cols.map(([, dbCol]) => dbCol), 'sort_order'];
  const placeholders = dbCols.map((_, idx) => `$${idx + 1}`).join(', ');
  const updateSet = dbCols
    .filter((c) => c !== 'id')
    .map((c) => `${c} = EXCLUDED.${c}`)
    .join(', ');
  const updatedAtExpr = config.noUpdatedAt ? '' : ', updated_at = NOW()';

  const insertSql = `
    INSERT INTO public.${config.table} (${dbCols.join(', ')}${config.noUpdatedAt ? '' : ', updated_at'})
    VALUES (${placeholders}${config.noUpdatedAt ? '' : ', NOW()'})
    ON CONFLICT (id) DO UPDATE SET ${updateSet}${updatedAtExpr}
  `;

  const keptIds = [];
  for (let idx = 0; idx < list.length; idx++) {
    const item = list[idx];
    if (!item || typeof item !== 'object') continue;
    const itemId = String(item.id || `${config.idPrefix}-${Date.now()}-${idx}`);
    keptIds.push(itemId);

    const rowValues = config.cols.map(([jsKey, , type, defaultVal]) => {
      if (jsKey === 'id') return itemId;
      let val = item[jsKey];
      if (config.fkCheck && jsKey === config.fkCheck.jsKey) {
        const trimmed = val ? String(val).trim() : '';
        return trimmed && validFkIds.has(trimmed) ? trimmed : null;
      }
      return coerceForDb(val, type, defaultVal);
    });
    rowValues.push(idx);

    await client.query(insertSql, rowValues);
  }

  if (keptIds.length > 0) {
    await client.query(`DELETE FROM public.${config.table} WHERE NOT (id = ANY($1::text[]))`, [keptIds]);
  } else {
    await client.query(`DELETE FROM public.${config.table}`);
  }

  await touchSyncMeta(client, key);
}

export async function getCollection(pool, key, { isAdmin = false } = {}) {
  if (!ALLOWED_COLLECTION_KEYS.has(key)) {
    throw new Error(`Invalid collection key: ${key}`);
  }
  if (key === 'settings') return readSettings(pool, { isAdmin });
  if (key === 'profile') return readProfile(pool);
  if (key === 'periods') return readPeriods(pool);
  return readListCollection(pool, key, TABLE_CONFIGS[key], { isAdmin });
}

export async function getCollections(pool, { isAdmin = false, keys = null } = {}) {
  const targetKeys = Array.isArray(keys)
    ? keys.filter((k) => ALLOWED_COLLECTION_KEYS.has(k))
    : Array.from(ALLOWED_COLLECTION_KEYS);

  const timestamps = await getMetaTimestamps(pool);
  const data = {};

  await Promise.all(
    targetKeys.map(async (key) => {
      const val = await getCollection(pool, key, { isAdmin });
      if (val !== null && val !== undefined) {
        data[key] = val;
      }
    })
  );

  return { data, timestamps };
}

// Enforce dependency order when writing multiple collections in one batch (e.g. restore/reset)
const WRITE_ORDER = [
  'settings',
  'profile',
  'divisions',
  'members',
  'periods',
  'programs',
  'activities',
  'act_regs',
  'mem_regs',
  'news',
  'gallery',
  'diklatsar',
  'achievements',
  'alumni',
  'audit_logs',
  'notifications'
];

async function upsertCollectionInTx(client, pool, key, rawData) {
  if (!ALLOWED_COLLECTION_KEYS.has(key)) {
    throw new Error(`Collection key tidak valid: ${key}`);
  }
  const cleanData = sanitizeCollectionForResponse(key, rawData, { isAdmin: true });

  if (key === 'settings') {
    await writeSettings(client, cleanData);
    return;
  }
  if (key === 'profile') {
    await writeProfile(client, cleanData);
    return;
  }
  if (key === 'periods') {
    await writePeriods(client, cleanData);
    return;
  }
  await writeListCollection(client, key, cleanData, TABLE_CONFIGS[key]);
}

export async function upsertCollection(pool, key, rawData) {
  return withTransaction(pool, async (client) => {
    await upsertCollectionInTx(client, pool, key, rawData);
  });
}

export async function upsertMultipleCollections(pool, updates) {
  const orderedKeys = WRITE_ORDER.filter((k) => Object.prototype.hasOwnProperty.call(updates, k));
  return withTransaction(pool, async (client) => {
    for (const k of orderedKeys) {
      await upsertCollectionInTx(client, pool, k, updates[k]);
    }
  });
}

export async function registerForActivityTx(pool, { activityId, participant }) {
  const participantName = String(participant.participantName || '').trim().slice(0, 120);
  const identityNumber = String(participant.identityNumber || '').trim().slice(0, 80);
  const institution = String(participant.institution || '').trim().slice(0, 150);
  const phone = String(participant.phone || '').trim().slice(0, 40);
  const email = String(participant.email || '').trim().slice(0, 150);

  if (!activityId || !participantName || !phone) {
    return { status: 400, error: 'Data pendaftaran kegiatan tidak lengkap.' };
  }

  return withTransaction(pool, async (client) => {
    const actRes = await client.query(
      'SELECT id, name, is_registration_open, registered_count FROM public.activities WHERE id = $1 FOR UPDATE',
      [activityId]
    );
    if (actRes.rows.length === 0 || !actRes.rows[0].is_registration_open) {
      return { status: 400, error: 'Pendaftaran kegiatan tidak tersedia atau telah ditutup.' };
    }

    const target = actRes.rows[0];
    const newReg = {
      id: `act-reg-${Date.now()}`,
      activityId,
      activityName: target.name,
      participantName,
      identityNumber,
      institution,
      phone,
      email,
      registeredAt: new Date().toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }),
      attendanceStatus: 'Belum Hadir'
    };

    // Shift existing sort_order by +1 so newest registration stays at index 0
    await client.query('UPDATE public.activity_registrations SET sort_order = sort_order + 1');
    await client.query(
      `INSERT INTO public.activity_registrations
       (id, activity_id, activity_name, participant_name, identity_number, institution, phone, email, registered_at, attendance_status, sort_order, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, NOW())`,
      [
        newReg.id,
        newReg.activityId,
        newReg.activityName,
        newReg.participantName,
        newReg.identityNumber,
        newReg.institution,
        newReg.phone,
        newReg.email,
        newReg.registeredAt,
        newReg.attendanceStatus
      ]
    );

    const updRes = await client.query(
      'UPDATE public.activities SET registered_count = COALESCE(registered_count, 0) + 1, updated_at = NOW() WHERE id = $1 RETURNING registered_count',
      [activityId]
    );

    await touchSyncMeta(client, 'act_regs');
    await touchSyncMeta(client, 'activities');

    return {
      status: 200,
      registration: newReg,
      registeredCount: Number(updRes.rows[0]?.registered_count || (target.registered_count || 0) + 1)
    };
  });
}
