<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpFoundation\Cookie;

class MapaktiDataController extends Controller
{
    private const SESSION_COOKIE_NAME = 'mapakti_admin_session';
    private const SESSION_TTL_SECONDS = 43200; // 12 hours
    private const DEFAULT_BOOTSTRAP_EMAIL = 'admin@mapakti.tegal';
    private const DEFAULT_BOOTSTRAP_PASS = 'MAPAKTI17JULI';
    private const MAX_UPLOAD_BYTES = 5242880; // 5 MB

    private const ALLOWED_KEYS = [
        'settings',
        'profile',
        'divisions',
        'periods',
        'members',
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
        'notifications',
    ];

    private const WRITE_ORDER = [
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
        'notifications',
    ];

    private const PUBLIC_EMPTY_KEYS = ['act_regs', 'mem_regs', 'audit_logs', 'notifications'];

    private const TABLE_CONFIGS = [
        'divisions' => [
            'table' => 'divisions',
            'prefix' => 'div',
            'cols' => [
                ['id', 'id', 'text', ''],
                ['name', 'name', 'text', ''],
                ['code', 'code', 'text', ''],
                ['tagline', 'tagline', 'text', ''],
                ['shortDesc', 'short_desc', 'text', ''],
                ['mainTasks', 'main_tasks', 'json', []],
                ['equipment', 'equipment', 'json', []],
                ['coverImage', 'cover_image', 'text', ''],
                ['logoUrl', 'logo_url', 'text', ''],
                ['stats', 'stats', 'json', []],
            ],
        ],
        'members' => [
            'table' => 'members',
            'prefix' => 'mem',
            'publicCol' => 'is_published',
            'publicVal' => true,
            'cols' => [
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
                ['isPublished', 'is_published', 'bool', true],
            ],
        ],
        'programs' => [
            'table' => 'work_programs',
            'prefix' => 'proker',
            'cols' => [
                ['id', 'id', 'text', ''],
                ['name', 'name', 'text', ''],
                ['divisionOrField', 'division_or_field', 'text', ''],
                ['targetAudience', 'target_audience', 'text', ''],
                ['timeline', 'timeline', 'text', ''],
                ['output', 'output', 'text', ''],
                ['budgetEstimated', 'budget_estimated', 'text', ''],
                ['status', 'status', 'text', 'Rencana'],
                ['imageUrl', 'image_url', 'text', ''],
            ],
        ],
        'activities' => [
            'table' => 'activities',
            'prefix' => 'act',
            'cols' => [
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
                ['reportSummary', 'report_summary', 'text', ''],
            ],
        ],
        'act_regs' => [
            'table' => 'activity_registrations',
            'prefix' => 'act-reg',
            'fkCol' => ['jsKey' => 'activityId', 'refTable' => 'activities'],
            'cols' => [
                ['id', 'id', 'text', ''],
                ['activityId', 'activity_id', 'nullable_text', null],
                ['activityName', 'activity_name', 'text', ''],
                ['participantName', 'participant_name', 'text', ''],
                ['identityNumber', 'identity_number', 'text', ''],
                ['institution', 'institution', 'text', ''],
                ['phone', 'phone', 'text', ''],
                ['email', 'email', 'text', ''],
                ['registeredAt', 'registered_at', 'text', ''],
                ['attendanceStatus', 'attendance_status', 'text', 'Belum Hadir'],
            ],
        ],
        'mem_regs' => [
            'table' => 'member_registrations',
            'prefix' => 'reg',
            'cols' => [
                ['id', 'id', 'text', ''],
                ['fullName', 'full_name', 'text', ''],
                ['nim', 'nim', 'text', ''],
                ['faculty', 'faculty', 'text', ''],
                ['phone', 'phone', 'text', ''],
                ['reason', 'reason', 'text', ''],
                ['createdAt', 'created_at_label', 'text', ''],
                ['status', 'status', 'text', 'Menunggu Tinjauan'],
            ],
        ],
        'news' => [
            'table' => 'news',
            'prefix' => 'news',
            'publicCol' => 'is_draft',
            'publicVal' => false,
            'cols' => [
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
                ['isDraft', 'is_draft', 'bool', false],
            ],
        ],
        'gallery' => [
            'table' => 'gallery',
            'prefix' => 'gal',
            'cols' => [
                ['id', 'id', 'text', ''],
                ['title', 'title', 'text', ''],
                ['category', 'category', 'text', ''],
                ['imageUrl', 'image_url', 'text', ''],
                ['date', 'date_label', 'text', ''],
                ['location', 'location', 'text', ''],
                ['description', 'description', 'text', ''],
            ],
        ],
        'diklatsar' => [
            'table' => 'diklatsar_events',
            'prefix' => 'dks',
            'cols' => [
                ['id', 'id', 'text', ''],
                ['batchNumber', 'batch_number', 'text', ''],
                ['batchName', 'batch_name', 'text', ''],
                ['year', 'year', 'text', ''],
                ['location', 'location', 'text', ''],
                ['graduatedCount', 'graduated_count', 'int', 0],
                ['historyNotes', 'history_notes', 'text', ''],
                ['coverImage', 'cover_image', 'text', ''],
                ['photos', 'photos', 'json', []],
            ],
        ],
        'achievements' => [
            'table' => 'achievements',
            'prefix' => 'ach',
            'cols' => [
                ['id', 'id', 'text', ''],
                ['title', 'title', 'text', ''],
                ['category', 'category', 'text', ''],
                ['level', 'level', 'text', ''],
                ['year', 'year', 'int', null],
                ['recipient', 'recipient', 'text', ''],
                ['certificateImageUrl', 'certificate_image_url', 'text', ''],
                ['description', 'description', 'text', ''],
            ],
        ],
        'alumni' => [
            'table' => 'alumni',
            'prefix' => 'alm',
            'publicCol' => 'is_published',
            'publicVal' => true,
            'cols' => [
                ['id', 'id', 'text', ''],
                ['name', 'name', 'text', ''],
                ['nia', 'nia', 'text', ''],
                ['batchNumber', 'batch_number', 'text', ''],
                ['graduationYear', 'graduation_year', 'int', null],
                ['currentCareer', 'current_career', 'text', ''],
                ['companyOrInstitution', 'company_or_institution', 'text', ''],
                ['testimony', 'testimony', 'text', ''],
                ['photoUrl', 'photo_url', 'text', ''],
                ['isPublished', 'is_published', 'bool', false],
            ],
        ],
        'audit_logs' => [
            'table' => 'audit_logs',
            'prefix' => 'log',
            'noUpdatedAt' => true,
            'cols' => [
                ['id', 'id', 'text', ''],
                ['timestamp', 'timestamp_label', 'text', ''],
                ['user', 'user_email', 'text', ''],
                ['action', 'action', 'text', ''],
                ['module', 'module', 'text', ''],
                ['details', 'details', 'text', ''],
            ],
        ],
        'notifications' => [
            'table' => 'notifications',
            'prefix' => 'notif',
            'noUpdatedAt' => true,
            'cols' => [
                ['id', 'id', 'text', ''],
                ['title', 'title', 'text', ''],
                ['message', 'message', 'text', ''],
                ['type', 'type', 'text', 'info'],
                ['createdAt', 'created_at_label', 'text', ''],
                ['isRead', 'is_read', 'bool', false],
            ],
        ],
    ];

    private const SETTINGS_SCALAR_MAP = [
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
        ['metaKeywords', 'meta_keywords', 'text'],
    ];

    private const PROFILE_FIELD_MAP = [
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
        ['symbolMeaning', 'symbol_meaning', 'json'],
    ];

    /**
     * Memastikan database relasional terisi default seed data jika masih kosong
     */
    public function ensureSeeded(): void
    {
        if (DB::table('collection_sync_meta')->count() === 0) {
            $seedFile = database_path('seedData.json');
            if (file_exists($seedFile)) {
                $seed = json_decode(file_get_contents($seedFile), true);
                if (is_array($seed)) {
                    $this->upsertMultipleCollections($seed);
                }
            }
        }
    }

    /**
     * Render SPA view welcome dengan data publik yang aman
     */
    public function welcome(Request $request)
    {
        $this->ensureSeeded();

        $isAdmin = $this->verifyAdminSession($request) !== null;
        ['data' => $allData] = $this->getCollections($isAdmin);

        return response()
            ->view('welcome', [
                'initialData' => $allData,
            ])
            ->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
            ->header('Pragma', 'no-cache')
            ->header('Expires', '0');
    }

    /**
     * GET /api/auth — cek status sesi administrator (Supabase Auth)
     */
    public function authIndex(Request $request)
    {
        $session = $this->verifyAdminSession($request);
        if (!$session) {
            return response()->json(['ok' => true, 'authenticated' => false])
                ->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }

        $meta = $session['adminMeta'] ?? $this->getActiveAdminMeta();

        return response()->json([
            'ok'            => true,
            'authenticated' => true,
            'adminAccount'  => [
                'email'     => $meta['email'],
                'isCustom'  => (bool) ($meta['isCustom'] ?? false),
                'updatedAt' => $meta['updatedAt'] ?? 'Bawaan Sistem',
            ],
        ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    }

    /**
     * POST /api/auth — login, logout, dan ubah kredensial admin via Supabase Auth
     */
    public function authStore(Request $request)
    {
        if (!$this->isSameOriginMutation($request)) {
            return response()->json(['ok' => false, 'message' => 'Forbidden cross-origin request'], 403);
        }

        $action = $request->input('action');

        if ($action === 'logout') {
            return response()->json(['ok' => true, 'authenticated' => false])
                ->withCookie($this->buildSessionCookie('', 0, $request));
        }

        if (!$this->isSupabaseAuthConfigured()) {
            return response()->json([
                'ok'      => false,
                'message' => 'SUPABASE_URL dan SUPABASE_ANON_KEY belum dikonfigurasi pada server.',
            ], 503);
        }

        if ($action === 'login') {
            $rateKey = 'mapakti-admin-login:' . ($request->ip() ?: 'unknown');
            if (RateLimiter::tooManyAttempts($rateKey, 5)) {
                $seconds = RateLimiter::availableIn($rateKey);
                $minutes = max(1, (int) ceil($seconds / 60));
                return response()->json([
                    'ok'      => false,
                    'message' => "Terlalu banyak percobaan login gagal. Coba lagi dalam {$minutes} menit.",
                ], 429);
            }

            $email = strtolower(trim((string) $request->input('email', '')));
            $password = trim((string) $request->input('password', ''));

            if ($email === '' || $password === '') {
                return response()->json(['ok' => false, 'message' => 'Email dan kata sandi wajib diisi.'], 400);
            }

            $authSession = $this->supabaseSignInWithPassword($email, $password);
            if (!$authSession && $this->tryBootstrapFirstAdmin($email, $password)) {
                $authSession = $this->supabaseSignInWithPassword($email, $password);
            }

            if (!$authSession || empty($authSession['user'])) {
                RateLimiter::hit($rateKey, 900);
                return response()->json(['ok' => false, 'message' => 'Email atau kata sandi tidak sesuai.'], 401);
            }

            $adminMeta = $this->isAuthorizedAdminUser($authSession['user']);
            if (!$adminMeta) {
                RateLimiter::hit($rateKey, 900);
                return response()->json(['ok' => false, 'message' => 'Akun ini tidak terdaftar sebagai administrator MAPAKTI.'], 403);
            }

            RateLimiter::clear($rateKey);
            $token = $this->createSessionToken([
                'accessToken'  => $authSession['access_token'],
                'refreshToken' => $authSession['refresh_token'] ?? '',
                'email'        => $adminMeta['email'],
            ]);

            return response()->json([
                'ok'            => true,
                'authenticated' => true,
                'adminAccount'  => [
                    'email'     => $adminMeta['email'],
                    'isCustom'  => (bool) $adminMeta['isCustom'],
                    'updatedAt' => $adminMeta['updatedAt'],
                ],
            ])->withCookie($this->buildSessionCookie($token, self::SESSION_TTL_SECONDS, $request));
        }

        if ($action === 'change_credentials') {
            $session = $this->verifyAdminSession($request);
            if (!$session) {
                return response()->json(['ok' => false, 'message' => 'Sesi administrator tidak valid atau telah berakhir.'], 401);
            }

            if (!$this->isSupabaseAdminConfigured()) {
                return response()->json([
                    'ok'      => false,
                    'message' => 'SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi untuk memperbarui akun Supabase Auth.',
                ], 503);
            }

            $currentPassword = trim((string) $request->input('currentPassword', ''));
            $newEmail = strtolower(trim((string) $request->input('newEmail', '')));
            $newPassword = trim((string) $request->input('newPassword', ''));

            if (!$this->supabaseSignInWithPassword($session['email'], $currentPassword)) {
                return response()->json(['ok' => false, 'message' => 'Kata sandi saat ini yang Anda masukkan salah.'], 400);
            }

            if (!filter_var($newEmail, FILTER_VALIDATE_EMAIL)) {
                return response()->json(['ok' => false, 'message' => 'Format alamat email tidak valid.'], 400);
            }

            if (strlen($newPassword) < 8) {
                return response()->json(['ok' => false, 'message' => 'Kata sandi baru minimal harus 8 karakter.'], 400);
            }

            if ($newPassword === $currentPassword) {
                return response()->json(['ok' => false, 'message' => 'Kata sandi baru tidak boleh sama dengan kata sandi lama.'], 400);
            }

            $updateResp = Http::withHeaders($this->supabaseAdminHeaders())
                ->put($this->supabaseUrl() . '/auth/v1/admin/users/' . $session['userId'], [
                'email'         => $newEmail,
                'password'      => $newPassword,
                'email_confirm' => true,
                'app_metadata'  => ['role' => 'admin'],
            ]);

            if ($updateResp->failed()) {
                $errMsg = $updateResp->json('msg') ?? $updateResp->json('message') ?? 'Gagal memperbarui kredensial pada Supabase Auth.';
                return response()->json(['ok' => false, 'message' => $errMsg], 400);
            }

            $nowFormatted = now()->format('d/m/Y, H:i');
            DB::table('admin_users')->upsert(
                [
                    'id'               => $session['userId'],
                    'email'            => $newEmail,
                    'is_custom'        => true,
                    'updated_at_label' => $nowFormatted,
                    'created_at'       => now(),
                    'updated_at'       => now(),
                ],
                ['id'],
                ['email', 'is_custom', 'updated_at_label', 'updated_at'],
            );

            $freshSession = $this->supabaseSignInWithPassword($newEmail, $newPassword);
            $cookieToken = $freshSession
                ? $this->createSessionToken([
                    'accessToken'  => $freshSession['access_token'],
                    'refreshToken' => $freshSession['refresh_token'] ?? '',
                    'email'        => $newEmail,
                ])
                : '';

            $resp = response()->json([
                'ok'            => true,
                'authenticated' => true,
                'adminAccount'  => [
                    'email'     => $newEmail,
                    'isCustom'  => true,
                    'updatedAt' => $nowFormatted,
                ],
            ]);

            if ($cookieToken !== '') {
                $resp->withCookie($this->buildSessionCookie($cookieToken, self::SESSION_TTL_SECONDS, $request));
            }
            return $resp;
        }

        return response()->json(['ok' => false, 'message' => 'Action tidak dikenal.'], 400);
    }

    /**
     * GET /api/data — ambil koleksi dari tabel relasional PostgreSQL
     */
    public function index(Request $request)
    {
        $this->ensureSeeded();

        $isAdmin = $this->verifyAdminSession($request) !== null;
        $meta = $request->query('meta');
        $key = $request->query('key');
        $keysParam = $request->query('keys');

        if ($meta === '1' || $meta === 'true') {
            $timestamps = $this->getMetaTimestamps();
            return response()->json([
                'ok'         => true,
                'metaOnly'   => true,
                'isAdmin'    => $isAdmin,
                'timestamps' => $timestamps,
                'serverTime' => time() * 1000,
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
              ->header('Pragma', 'no-cache');
        }

        if ($key) {
            if (!in_array($key, self::ALLOWED_KEYS, true)) {
                return response()->json(['ok' => false, 'message' => 'Invalid collection key'], 400);
            }

            $data = $this->getCollection((string) $key, $isAdmin);
            if ($data === null) {
                return response()->json(['ok' => false, 'message' => "Key {$key} not found"], 404);
            }

            return response()->json([
                'ok'        => true,
                'key'       => $key,
                'data'      => $data,
                'updatedAt' => time() * 1000,
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
              ->header('Pragma', 'no-cache');
        }

        if ($keysParam) {
            $requestedKeys = array_values(array_filter(
                array_map('trim', explode(',', (string) $keysParam)),
                fn ($k) => in_array($k, self::ALLOWED_KEYS, true)
            ));

            if (count($requestedKeys) === 0) {
                return response()->json(['ok' => false, 'message' => 'No valid collection keys specified'], 400);
            }

            ['data' => $partialData, 'timestamps' => $timestamps] = $this->getCollections($isAdmin, $requestedKeys);

            return response()->json([
                'ok'         => true,
                'isAdmin'    => $isAdmin,
                'partial'    => true,
                'data'       => $partialData,
                'timestamps' => $timestamps,
                'serverTime' => time() * 1000,
                'count'      => count($partialData),
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
              ->header('Pragma', 'no-cache');
        }

        ['data' => $allData, 'timestamps' => $timestamps] = $this->getCollections($isAdmin);

        return response()->json([
            'ok'         => true,
            'isAdmin'    => $isAdmin,
            'data'       => $allData,
            'timestamps' => $timestamps,
            'serverTime' => time() * 1000,
            'count'      => count($allData),
        ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
          ->header('Pragma', 'no-cache');
    }

    /**
     * POST /api/data — wajib sesi admin terverifikasi (kecuali action public_activity_register)
     */
    public function store(Request $request)
    {
        if (!$this->isSameOriginMutation($request)) {
            return response()->json(['ok' => false, 'message' => 'Forbidden cross-origin request'], 403);
        }

        $body = $request->all();

        if (($body['action'] ?? null) === 'public_activity_register') {
            $activityId = trim((string) ($body['activityId'] ?? ''));
            $participant = is_array($body['participant'] ?? null) ? $body['participant'] : [];
            $participantName = mb_substr(trim((string) ($participant['participantName'] ?? '')), 0, 120);
            $identityNumber = mb_substr(trim((string) ($participant['identityNumber'] ?? '')), 0, 80);
            $institution = mb_substr(trim((string) ($participant['institution'] ?? '')), 0, 150);
            $phone = mb_substr(trim((string) ($participant['phone'] ?? '')), 0, 40);
            $email = mb_substr(trim((string) ($participant['email'] ?? '')), 0, 150);

            if ($activityId === '' || $participantName === '' || $phone === '') {
                return response()->json(['ok' => false, 'message' => 'Data pendaftaran kegiatan tidak lengkap.'], 400);
            }

            $result = DB::transaction(function () use ($activityId, $participantName, $identityNumber, $institution, $phone, $email) {
                $target = DB::table('activities')->where('id', $activityId)->lockForUpdate()->first();
                if (!$target || !(bool) $target->is_registration_open) {
                    return null;
                }

                $newReg = [
                    'id'               => 'act-reg-' . (int) (microtime(true) * 1000),
                    'activityId'       => $activityId,
                    'activityName'     => $target->name ?? '',
                    'participantName'  => $participantName,
                    'identityNumber'   => $identityNumber,
                    'institution'      => $institution,
                    'phone'            => $phone,
                    'email'            => $email,
                    'registeredAt'     => now()->format('d/m/Y, H:i'),
                    'attendanceStatus' => 'Belum Hadir',
                ];

                DB::table('activity_registrations')->increment('sort_order');
                DB::table('activity_registrations')->insert([
                    'id'                => $newReg['id'],
                    'activity_id'       => $activityId,
                    'activity_name'     => $newReg['activityName'],
                    'participant_name'  => $participantName,
                    'identity_number'   => $identityNumber,
                    'institution'       => $institution,
                    'phone'             => $phone,
                    'email'             => $email,
                    'registered_at'     => $newReg['registeredAt'],
                    'attendance_status' => $newReg['attendanceStatus'],
                    'sort_order'        => 0,
                    'updated_at'        => now(),
                ]);

                $nextCount = ((int) ($target->registered_count ?? 0)) + 1;
                DB::table('activities')->where('id', $activityId)->update([
                    'registered_count' => $nextCount,
                    'updated_at'       => now(),
                ]);

                $this->touchSyncMeta('act_regs');
                $this->touchSyncMeta('activities');

                return ['registration' => $newReg, 'registeredCount' => $nextCount];
            });

            if (!$result) {
                return response()->json(['ok' => false, 'message' => 'Pendaftaran kegiatan tidak tersedia atau telah ditutup.'], 400);
            }

            return response()->json([
                'ok'              => true,
                'registration'    => $result['registration'],
                'registeredCount' => $result['registeredCount'],
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }

        $session = $this->verifyAdminSession($request);
        if (!$session) {
            return response()->json([
                'ok'      => false,
                'message' => 'Akses ditolak: Silakan login sebagai administrator terlebih dahulu.',
            ], 401);
        }

        $key = $body['key'] ?? null;
        $data = $body['data'] ?? null;
        $updates = $body['updates'] ?? null;

        if ($key !== null && $data !== null) {
            if (!in_array($key, self::ALLOWED_KEYS, true)) {
                return response()->json(['ok' => false, 'message' => 'Invalid collection key'], 400);
            }
            $this->upsertCollection((string) $key, $data);
            return response()->json([
                'ok'        => true,
                'key'       => $key,
                'updatedAt' => time() * 1000,
                'message'   => "Collection {$key} saved to Supabase PostgreSQL",
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }

        if (is_array($updates)) {
            foreach (array_keys($updates) as $k) {
                if (!in_array($k, self::ALLOWED_KEYS, true)) {
                    return response()->json(['ok' => false, 'message' => "Invalid collection key: {$k}"], 400);
                }
            }
            $this->upsertMultipleCollections($updates);
            return response()->json([
                'ok'        => true,
                'updatedAt' => time() * 1000,
                'message'   => 'All updates saved to Supabase PostgreSQL',
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }

        return response()->json(['ok' => false, 'message' => 'Invalid payload: key & data or updates required'], 400);
    }

    /**
     * POST /api/upload — unggah gambar terkompresi ke Supabase Storage (mapakti-media)
     */
    public function upload(Request $request)
    {
        if (!$this->isSameOriginMutation($request)) {
            return response()->json(['ok' => false, 'message' => 'Forbidden cross-origin request'], 403);
        }

        if (!$this->isSupabaseAdminConfigured()) {
            return response()->json([
                'ok'      => false,
                'offline' => true,
                'message' => 'Supabase Storage belum dikonfigurasi pada server.',
            ], 503);
        }

        $session = $this->verifyAdminSession($request);
        if (!$session) {
            return response()->json(['ok' => false, 'message' => 'Akses ditolak: Silakan login sebagai administrator.'], 401);
        }

        $dataUrl = (string) $request->input('dataUrl', '');
        $mimeToExt = [
            'image/jpeg'    => 'jpg',
            'image/jpg'     => 'jpg',
            'image/png'     => 'png',
            'image/webp'    => 'webp',
            'image/gif'     => 'gif',
            'image/avif'    => 'avif',
            'image/svg+xml' => 'svg',
        ];

        $mime = null;
        $binary = null;
        if (preg_match('/^data:(image\/(?:jpeg|jpg|png|webp|gif|avif|svg\+xml));base64,([A-Za-z0-9+\/=]+)$/i', $dataUrl, $m)) {
            $mime = strtolower($m[1]);
            $binary = base64_decode($m[2], true);
            if ($mime === 'image/svg+xml' && is_string($binary)) {
                $binary = $this->sanitizeSvg($binary);
            }
        } elseif (preg_match('/^data:image\/svg\+xml(?:;charset=utf-8)?,(.*)$/i', $dataUrl, $m)) {
            $mime = 'image/svg+xml';
            $binary = $this->sanitizeSvg(rawurldecode($m[1]));
        }

        if (!$mime || !isset($mimeToExt[$mime]) || !is_string($binary)) {
            return response()->json(['ok' => false, 'message' => 'Format gambar tidak valid.'], 400);
        }

        if (strlen($binary) === 0 || strlen($binary) > self::MAX_UPLOAD_BYTES) {
            return response()->json(['ok' => false, 'message' => 'Ukuran gambar melebihi batas maksimal 5 MB.'], 413);
        }

        $folder = preg_replace('/[^a-z0-9_-]/', '', strtolower((string) $request->input('folder', 'general'))) ?: 'general';
        $baseName = preg_replace('/\.[^.]+$/', '', strtolower((string) $request->input('filename', 'image')));
        $baseName = trim((string) preg_replace('/[^a-z0-9_-]+/', '-', $baseName), '-');
        $baseName = substr($baseName ?: 'image', 0, 48);

        $ext = $mimeToExt[$mime];
        $objectPath = "{$folder}/" . time() . '-' . bin2hex(random_bytes(4)) . "-{$baseName}.{$ext}";
        $bucket = $this->supabaseBucket();

        $resp = Http::withHeaders(array_merge($this->supabaseAdminHeaders(), [
            'x-upsert'      => 'false',
            'cache-control' => '31536000',
        ]))->withBody($binary, $mime)
          ->post($this->supabaseUrl() . "/storage/v1/object/{$bucket}/{$objectPath}");

        if ($resp->failed()) {
            return response()->json([
                'ok'      => false,
                'message' => 'Gagal mengunggah ke Supabase Storage.',
            ], 500);
        }

        $publicUrl = $this->supabaseUrl() . "/storage/v1/object/public/{$bucket}/{$objectPath}";

        return response()->json([
            'ok'     => true,
            'url'    => $publicUrl,
            'path'   => $objectPath,
            'bucket' => $bucket,
        ]);
    }

    // -------------------------------------------------------
    // Relational Read / Write Repository Helpers
    // -------------------------------------------------------

    private function getMetaTimestamps(): array
    {
        $rows = DB::table('collection_sync_meta')->select('collection_key', 'updated_at')->get();
        $timestamps = [];
        foreach ($rows as $row) {
            if (!in_array($row->collection_key, self::ALLOWED_KEYS, true)) {
                continue;
            }
            $timestamps[$row->collection_key] = $row->updated_at ? strtotime($row->updated_at) * 1000 : 0;
        }
        return $timestamps;
    }

    private function getCollections(bool $isAdmin, ?array $keys = null): array
    {
        $targetKeys = $keys
            ? array_values(array_filter($keys, fn ($k) => in_array($k, self::ALLOWED_KEYS, true)))
            : self::ALLOWED_KEYS;

        $timestamps = $this->getMetaTimestamps();
        $data = [];
        foreach ($targetKeys as $key) {
            $val = $this->getCollection($key, $isAdmin);
            if ($val !== null) {
                $data[$key] = $val;
            }
        }
        return ['data' => $data, 'timestamps' => $timestamps];
    }

    private function getCollection(string $key, bool $isAdmin): mixed
    {
        if ($key === 'settings') {
            return $this->readSettings($isAdmin);
        }
        if ($key === 'profile') {
            return $this->readProfile();
        }
        if ($key === 'periods') {
            return $this->readPeriods();
        }
        if (!$isAdmin && in_array($key, self::PUBLIC_EMPTY_KEYS, true)) {
            return [];
        }

        $cfg = self::TABLE_CONFIGS[$key];
        $query = DB::table($cfg['table']);
        if (!$isAdmin && isset($cfg['publicCol'])) {
            $query->where($cfg['publicCol'], $cfg['publicVal']);
        }
        $rows = $query->orderBy('sort_order')->orderBy('id')->get();

        $mapped = [];
        foreach ($rows as $row) {
            $mapped[] = $this->rowToArray($row, $cfg['cols']);
        }
        return $this->sanitizeForResponse($key, $mapped, $isAdmin);
    }

    private function upsertCollection(string $key, mixed $data): void
    {
        DB::transaction(function () use ($key, $data) {
            $this->upsertCollectionInTx($key, $data);
        });
    }

    private function upsertMultipleCollections(array $updates): void
    {
        DB::transaction(function () use ($updates) {
            foreach (self::WRITE_ORDER as $k) {
                if (array_key_exists($k, $updates)) {
                    $this->upsertCollectionInTx($k, $updates[$k]);
                }
            }
        });
    }

    private function upsertCollectionInTx(string $key, mixed $data): void
    {
        $clean = $this->sanitizeForResponse($key, $data, true);
        if ($key === 'settings') {
            $this->writeSettings(is_array($clean) ? $clean : []);
            return;
        }
        if ($key === 'profile') {
            $this->writeProfile(is_array($clean) ? $clean : []);
            return;
        }
        if ($key === 'periods') {
            $this->writePeriods(is_array($clean) ? $clean : []);
            return;
        }
        $this->writeListCollection($key, is_array($clean) ? $clean : [], self::TABLE_CONFIGS[$key]);
    }

    private function readSettings(bool $isAdmin): ?array
    {
        $row = DB::table('site_settings')->where('id', 1)->first();
        if (!$row) {
            return null;
        }

        $extra = $this->decodeJson($row->extra_json ?? null, []);
        $result = is_array($extra) ? $extra : [];

        foreach (self::SETTINGS_SCALAR_MAP as [$jsKey, $dbCol, $type]) {
            $raw = $row->$dbCol ?? null;
            if ($type === 'bool') {
                $result[$jsKey] = (bool) $raw;
            } elseif ($type === 'json') {
                $result[$jsKey] = $this->decodeJson($raw, []);
            } else {
                $result[$jsKey] = $raw !== null ? (string) $raw : '';
            }
        }

        if ($isAdmin) {
            $meta = $this->getActiveAdminMeta();
            $result['adminAccount'] = [
                'email'     => $meta['email'],
                'isCustom'  => (bool) $meta['isCustom'],
                'updatedAt' => $meta['updatedAt'],
            ];
        }

        return $this->sanitizeForResponse('settings', $result, $isAdmin);
    }

    private function writeSettings(array $data): void
    {
        $known = array_merge(array_column(self::SETTINGS_SCALAR_MAP, 0), ['adminAccount']);
        $extra = [];
        foreach ($data as $k => $v) {
            if (!in_array($k, $known, true)) {
                $extra[$k] = $v;
            }
        }

        $payload = ['id' => 1, 'extra_json' => json_encode($extra, JSON_UNESCAPED_UNICODE), 'updated_at' => now()];
        $updateCols = ['extra_json', 'updated_at'];

        foreach (self::SETTINGS_SCALAR_MAP as [$jsKey, $dbCol, $type]) {
            $val = $data[$jsKey] ?? null;
            if ($type === 'bool') {
                $payload[$dbCol] = $val === null ? true : (bool) $val;
            } elseif ($type === 'json') {
                $payload[$dbCol] = json_encode($val ?? [], JSON_UNESCAPED_UNICODE);
            } else {
                $payload[$dbCol] = (string) ($val ?? '');
            }
            $updateCols[] = $dbCol;
        }

        DB::table('site_settings')->upsert($payload, ['id'], $updateCols);
        $this->touchSyncMeta('settings');
    }

    private function readProfile(): ?array
    {
        $row = DB::table('organization_profiles')->where('id', 1)->first();
        if (!$row) {
            return null;
        }
        $result = [];
        foreach (self::PROFILE_FIELD_MAP as [$jsKey, $dbCol, $type]) {
            $raw = $row->$dbCol ?? null;
            $result[$jsKey] = $type === 'json'
                ? $this->decodeJson($raw, [])
                : ($raw !== null ? (string) $raw : '');
        }
        return $result;
    }

    private function writeProfile(array $data): void
    {
        $payload = ['id' => 1, 'updated_at' => now()];
        $updateCols = ['updated_at'];
        foreach (self::PROFILE_FIELD_MAP as [$jsKey, $dbCol, $type]) {
            $val = $data[$jsKey] ?? null;
            $payload[$dbCol] = $type === 'json'
                ? json_encode($val ?? [], JSON_UNESCAPED_UNICODE)
                : (string) ($val ?? '');
            $updateCols[] = $dbCol;
        }
        DB::table('organization_profiles')->upsert($payload, ['id'], $updateCols);
        $this->touchSyncMeta('profile');
    }

    private function readPeriods(): array
    {
        $periods = DB::table('periods')->orderBy('sort_order')->orderBy('id')->get();
        $officers = DB::table('period_officers')->orderBy('sort_order')->orderBy('id')->get();

        $byPeriod = [];
        foreach ($officers as $o) {
            $byPeriod[$o->period_id][] = [
                'id'       => $o->id,
                'memberId' => $o->member_id ?? '',
                'name'     => $o->name,
                'nia'      => $o->nia ?? '',
                'position' => $o->position ?? '',
                'division' => $o->division ?? '',
                'faculty'  => $o->faculty ?? '',
                'photoUrl' => $o->photo_url ?? '',
            ];
        }

        $result = [];
        foreach ($periods as $p) {
            $item = [
                'id'      => $p->id,
                'name'    => $p->name,
                'theme'   => $p->theme ?? '',
                'status'  => $p->status ?? 'Demisioner',
                'members' => $byPeriod[$p->id] ?? [],
            ];
            if ($p->start_year !== null) {
                $item['startYear'] = (int) $p->start_year;
            }
            if ($p->end_year !== null) {
                $item['endYear'] = (int) $p->end_year;
            }
            if (!empty($p->group_photo_url)) {
                $item['groupPhotoUrl'] = $p->group_photo_url;
            }
            $result[] = $item;
        }
        return $result;
    }

    private function writePeriods(array $items): void
    {
        $validMemberIds = DB::table('members')->pluck('id')->flip()->all();
        $periodIds = [];

        foreach (array_values($items) as $pIdx => $p) {
            if (!is_array($p)) {
                continue;
            }
            $pId = (string) ($p['id'] ?? ('period-' . time() . "-{$pIdx}"));
            $periodIds[] = $pId;

            DB::table('periods')->upsert([
                'id'              => $pId,
                'name'            => (string) ($p['name'] ?? 'Periode Baru'),
                'start_year'      => isset($p['startYear']) && is_numeric($p['startYear']) ? (int) $p['startYear'] : null,
                'end_year'        => isset($p['endYear']) && is_numeric($p['endYear']) ? (int) $p['endYear'] : null,
                'theme'           => (string) ($p['theme'] ?? ''),
                'status'          => (string) ($p['status'] ?? 'Demisioner'),
                'group_photo_url' => (string) ($p['groupPhotoUrl'] ?? ''),
                'sort_order'      => $pIdx,
                'updated_at'      => now(),
            ], ['id'], ['name', 'start_year', 'end_year', 'theme', 'status', 'group_photo_url', 'sort_order', 'updated_at']);

            $officers = is_array($p['members'] ?? null) ? $p['members'] : [];
            $officerIds = [];
            foreach (array_values($officers) as $oIdx => $o) {
                if (!is_array($o)) {
                    continue;
                }
                $oId = (string) ($o['id'] ?? "peng-{$pId}-{$oIdx}");
                $officerIds[] = $oId;
                $rawMemId = trim((string) ($o['memberId'] ?? ''));

                DB::table('period_officers')->upsert([
                    'id'         => $oId,
                    'period_id'  => $pId,
                    'member_id'  => $rawMemId !== '' && isset($validMemberIds[$rawMemId]) ? $rawMemId : null,
                    'name'       => (string) ($o['name'] ?? ''),
                    'nia'        => (string) ($o['nia'] ?? ''),
                    'position'   => (string) ($o['position'] ?? ''),
                    'division'   => (string) ($o['division'] ?? ''),
                    'faculty'    => (string) ($o['faculty'] ?? ''),
                    'photo_url'  => (string) ($o['photoUrl'] ?? ''),
                    'sort_order' => $oIdx,
                    'updated_at' => now(),
                ], ['id'], ['period_id', 'member_id', 'name', 'nia', 'position', 'division', 'faculty', 'photo_url', 'sort_order', 'updated_at']);
            }

            if (count($officerIds) > 0) {
                DB::table('period_officers')->where('period_id', $pId)->whereNotIn('id', $officerIds)->delete();
            } else {
                DB::table('period_officers')->where('period_id', $pId)->delete();
            }
        }

        if (count($periodIds) > 0) {
            DB::table('periods')->whereNotIn('id', $periodIds)->delete();
        } else {
            DB::table('periods')->delete();
        }

        $this->touchSyncMeta('periods');
    }

    private function writeListCollection(string $key, array $items, array $cfg): void
    {
        $validFkIds = isset($cfg['fkCol'])
            ? DB::table($cfg['fkCol']['refTable'])->pluck('id')->flip()->all()
            : null;

        $keptIds = [];
        $updateCols = array_values(array_filter(
            array_column($cfg['cols'], 1),
            fn ($col) => $col !== 'id'
        ));
        $updateCols[] = 'sort_order';
        if (empty($cfg['noUpdatedAt'])) {
            $updateCols[] = 'updated_at';
        }

        foreach (array_values($items) as $idx => $item) {
            if (!is_array($item)) {
                continue;
            }
            $itemId = (string) ($item['id'] ?? ($cfg['prefix'] . '-' . time() . "-{$idx}"));
            $keptIds[] = $itemId;

            $row = ['sort_order' => $idx];
            if (empty($cfg['noUpdatedAt'])) {
                $row['updated_at'] = now();
            }

            foreach ($cfg['cols'] as [$jsKey, $dbCol, $type, $defaultVal]) {
                if ($jsKey === 'id') {
                    $row[$dbCol] = $itemId;
                    continue;
                }
                $val = $item[$jsKey] ?? null;
                if (isset($cfg['fkCol']) && $jsKey === $cfg['fkCol']['jsKey']) {
                    $trimmed = trim((string) ($val ?? ''));
                    $row[$dbCol] = $trimmed !== '' && isset($validFkIds[$trimmed]) ? $trimmed : null;
                    continue;
                }
                if ($type === 'json') {
                    $row[$dbCol] = json_encode($val ?? $defaultVal, JSON_UNESCAPED_UNICODE);
                } elseif ($type === 'bool') {
                    $row[$dbCol] = $val === null ? (bool) $defaultVal : (bool) $val;
                } elseif ($type === 'int') {
                    $row[$dbCol] = is_numeric($val) ? (int) $val : $defaultVal;
                } elseif ($type === 'nullable_text') {
                    $trimmed = trim((string) ($val ?? ''));
                    $row[$dbCol] = $trimmed !== '' ? $trimmed : null;
                } else {
                    $row[$dbCol] = $val !== null ? (string) $val : (string) $defaultVal;
                }
            }

            DB::table($cfg['table'])->upsert($row, ['id'], $updateCols);
        }

        if (count($keptIds) > 0) {
            DB::table($cfg['table'])->whereNotIn('id', $keptIds)->delete();
        } else {
            DB::table($cfg['table'])->delete();
        }

        $this->touchSyncMeta($key);
    }

    private function rowToArray(object $row, array $cols): array
    {
        $obj = [];
        foreach ($cols as [$jsKey, $dbCol, $type, $defaultVal]) {
            $raw = $row->$dbCol ?? null;
            if ($raw === null) {
                $obj[$jsKey] = $type === 'nullable_text' ? '' : $defaultVal;
            } elseif ($type === 'json') {
                $obj[$jsKey] = $this->decodeJson($raw, $defaultVal);
            } elseif ($type === 'bool') {
                $obj[$jsKey] = (bool) $raw;
            } elseif ($type === 'int') {
                $obj[$jsKey] = (int) $raw;
            } else {
                $obj[$jsKey] = (string) $raw;
            }
        }
        return $obj;
    }

    private function decodeJson(mixed $raw, mixed $fallback): mixed
    {
        if (is_array($raw)) {
            return $raw;
        }
        if (is_string($raw) && $raw !== '') {
            $decoded = json_decode($raw, true);
            return json_last_error() === JSON_ERROR_NONE ? $decoded : $fallback;
        }
        return $fallback;
    }

    private function touchSyncMeta(string $key): void
    {
        DB::table('collection_sync_meta')->upsert(
            ['collection_key' => $key, 'updated_at' => now()],
            ['collection_key'],
            ['updated_at'],
        );
    }

    // -------------------------------------------------------
    // Supabase Auth & Storage Helpers
    // -------------------------------------------------------

    private function supabaseUrl(): string
    {
        return rtrim((string) env('SUPABASE_URL', ''), '/');
    }

    private function supabaseAnonKey(): string
    {
        return trim((string) env('SUPABASE_ANON_KEY', ''));
    }

    private function supabaseServiceKey(): string
    {
        return trim((string) env('SUPABASE_SERVICE_ROLE_KEY', ''));
    }

    private function supabaseAdminHeaders(): array
    {
        $key = $this->supabaseServiceKey();
        if (str_starts_with($key, 'sb_secret_')) {
            return ['apikey' => $key];
        }
        return [
            'apikey'        => $key,
            'Authorization' => 'Bearer ' . $key,
        ];
    }

    private function supabaseBucket(): string
    {
        return trim((string) env('SUPABASE_STORAGE_BUCKET', 'mapakti-media'));
    }

    private function isSupabaseAuthConfigured(): bool
    {
        return $this->supabaseUrl() !== '' && $this->supabaseAnonKey() !== '';
    }

    private function isSupabaseAdminConfigured(): bool
    {
        return $this->supabaseUrl() !== '' && $this->supabaseServiceKey() !== '';
    }

    private function supabaseSignInWithPassword(string $email, string $password): ?array
    {
        $resp = Http::withHeaders([
            'apikey' => $this->supabaseAnonKey(),
        ])->post($this->supabaseUrl() . '/auth/v1/token?grant_type=password', [
            'email'    => $email,
            'password' => $password,
        ]);

        if ($resp->failed()) {
            return null;
        }
        $data = $resp->json();
        return is_array($data) && !empty($data['access_token']) ? $data : null;
    }

    private function tryBootstrapFirstAdmin(string $email, string $password): bool
    {
        if (!$this->isSupabaseAdminConfigured()) {
            return false;
        }
        if (DB::table('admin_users')->count() > 0) {
            return false;
        }

        $expectedEmail = strtolower(trim((string) env('ADMIN_EMAIL', self::DEFAULT_BOOTSTRAP_EMAIL)));
        $expectedPass = trim((string) env('ADMIN_PASSWORD', self::DEFAULT_BOOTSTRAP_PASS));
        if ($email !== $expectedEmail || $password !== $expectedPass) {
            return false;
        }

        $resp = Http::withHeaders($this->supabaseAdminHeaders())
            ->post($this->supabaseUrl() . '/auth/v1/admin/users', [
            'email'         => $expectedEmail,
            'password'      => $expectedPass,
            'email_confirm' => true,
            'app_metadata'  => ['role' => 'admin'],
        ]);

        if ($resp->failed()) {
            return false;
        }

        $user = $resp->json();
        if (empty($user['id'])) {
            return false;
        }

        DB::table('admin_users')->upsert(
            [
                'id'               => $user['id'],
                'email'            => $expectedEmail,
                'is_custom'        => (bool) env('ADMIN_PASSWORD'),
                'updated_at_label' => 'Bawaan Sistem',
                'created_at'       => now(),
                'updated_at'       => now(),
            ],
            ['id'],
            ['email', 'updated_at'],
        );

        return true;
    }

    private function getActiveAdminMeta(): array
    {
        $row = DB::table('admin_users')->orderByDesc('updated_at')->first();
        if ($row) {
            return [
                'id'        => $row->id,
                'email'     => $row->email,
                'isCustom'  => (bool) $row->is_custom,
                'updatedAt' => $row->updated_at_label ?? 'Bawaan Sistem',
            ];
        }
        return [
            'email'     => strtolower(trim((string) env('ADMIN_EMAIL', self::DEFAULT_BOOTSTRAP_EMAIL))),
            'isCustom'  => (bool) env('ADMIN_PASSWORD'),
            'updatedAt' => 'Bawaan Sistem',
        ];
    }

    private function isAuthorizedAdminUser(array $user): ?array
    {
        if (empty($user['id']) || empty($user['email'])) {
            return null;
        }
        $cleanEmail = strtolower(trim((string) $user['email']));
        $hasAdminRole = ($user['app_metadata']['role'] ?? null) === 'admin';

        $row = DB::table('admin_users')
            ->where('id', $user['id'])
            ->orWhereRaw('LOWER(email) = ?', [$cleanEmail])
            ->first();

        if ($row) {
            return [
                'id'        => $user['id'],
                'email'     => $cleanEmail,
                'isCustom'  => (bool) $row->is_custom,
                'updatedAt' => $row->updated_at_label ?? 'Bawaan Sistem',
            ];
        }

        $bootstrapEmail = strtolower(trim((string) env('ADMIN_EMAIL', self::DEFAULT_BOOTSTRAP_EMAIL)));
        if ($hasAdminRole || (DB::table('admin_users')->count() === 0 && $cleanEmail === $bootstrapEmail)) {
            DB::table('admin_users')->upsert(
                [
                    'id'               => $user['id'],
                    'email'            => $cleanEmail,
                    'is_custom'        => (bool) env('ADMIN_PASSWORD'),
                    'updated_at_label' => 'Bawaan Sistem',
                    'created_at'       => now(),
                    'updated_at'       => now(),
                ],
                ['id'],
                ['email', 'updated_at'],
            );
            return [
                'id'        => $user['id'],
                'email'     => $cleanEmail,
                'isCustom'  => (bool) env('ADMIN_PASSWORD'),
                'updatedAt' => 'Bawaan Sistem',
            ];
        }

        return null;
    }

    private function isSameOriginMutation(Request $request): bool
    {
        $host = $request->getHttpHost();
        if (!$host) {
            return true;
        }
        $origin = $request->headers->get('origin');
        if ($origin) {
            $originHost = parse_url($origin, PHP_URL_HOST);
            $originPort = parse_url($origin, PHP_URL_PORT);
            $full = $originPort ? "{$originHost}:{$originPort}" : $originHost;
            return $full === $host || $originHost === $request->getHost();
        }
        $referer = $request->headers->get('referer');
        if ($referer) {
            $refHost = parse_url($referer, PHP_URL_HOST);
            $refPort = parse_url($referer, PHP_URL_PORT);
            $full = $refPort ? "{$refHost}:{$refPort}" : $refHost;
            return $full === $host || $refHost === $request->getHost();
        }
        return true;
    }

    private function getCookieSigningSecret(): string
    {
        $envSecret = env('AUTH_SECRET');
        if (is_string($envSecret) && strlen($envSecret) >= 16) {
            return $envSecret;
        }
        return hash('sha256', (string) (env('SUPABASE_SERVICE_ROLE_KEY') ?: env('DATABASE_URL') ?: config('app.key') ?: 'mapakti-ephemeral-fallback-key'));
    }

    private function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private function base64UrlDecode(string $data): string
    {
        $pad = strlen($data) % 4;
        if ($pad) {
            $data .= str_repeat('=', 4 - $pad);
        }
        return (string) base64_decode(strtr($data, '-_', '+/'));
    }

    private function createSessionToken(array $payload): string
    {
        $now = time();
        $body = $this->base64UrlEncode(json_encode([
            'at'    => $payload['accessToken'],
            'rt'    => $payload['refreshToken'] ?? '',
            'email' => $payload['email'],
            'iat'   => $now,
            'exp'   => $now + self::SESSION_TTL_SECONDS,
        ]));
        $sig = $this->base64UrlEncode(hash_hmac('sha256', $body, $this->getCookieSigningSecret(), true));
        return "{$body}.{$sig}";
    }

    private function verifyAdminSession(Request $request): ?array
    {
        $token = $request->cookie(self::SESSION_COOKIE_NAME);
        if (!is_string($token) || !str_contains($token, '.')) {
            return null;
        }
        [$body, $sig] = explode('.', $token, 2);
        if ($body === '' || $sig === '') {
            return null;
        }

        $expectedSig = $this->base64UrlEncode(hash_hmac('sha256', $body, $this->getCookieSigningSecret(), true));
        if (!hash_equals($expectedSig, $sig)) {
            return null;
        }

        $parsed = json_decode($this->base64UrlDecode($body), true);
        if (!is_array($parsed) || empty($parsed['exp']) || (int) $parsed['exp'] < time() || empty($parsed['at'])) {
            return null;
        }

        if (!$this->isSupabaseAuthConfigured()) {
            return null;
        }

        $userResp = Http::withHeaders([
            'apikey'        => $this->supabaseAnonKey(),
            'Authorization' => 'Bearer ' . $parsed['at'],
        ])->get($this->supabaseUrl() . '/auth/v1/user');

        $user = $userResp->ok() ? $userResp->json() : null;

        if ((!$user || empty($user['id'])) && !empty($parsed['rt'])) {
            $refreshResp = Http::withHeaders([
                'apikey' => $this->supabaseAnonKey(),
            ])->post($this->supabaseUrl() . '/auth/v1/token?grant_type=refresh_token', [
                'refresh_token' => $parsed['rt'],
            ]);
            if ($refreshResp->ok()) {
                $user = $refreshResp->json('user');
            }
        }

        if (!is_array($user) || empty($user['id'])) {
            return null;
        }

        $adminMeta = $this->isAuthorizedAdminUser($user);
        if (!$adminMeta) {
            return null;
        }

        return [
            'userId'    => $user['id'],
            'email'     => $adminMeta['email'],
            'adminMeta' => $adminMeta,
        ];
    }

    private function buildSessionCookie(string $token, int $maxAgeSeconds, Request $request): Cookie
    {
        $minutes = $maxAgeSeconds > 0 ? (int) ceil($maxAgeSeconds / 60) : -1;
        return cookie(
            self::SESSION_COOKIE_NAME,
            $token,
            $minutes,
            '/',
            null,
            $request->isSecure(),
            true,
            false,
            'Lax'
        );
    }

    private function sanitizeSvg(string $svg): string
    {
        $clean = preg_replace('/<\s*(script|foreignObject|iframe|object|embed|applet)[^>]*>[\s\S]*?<\/\s*\1\s*>/i', '', $svg) ?? $svg;
        $clean = preg_replace('/<\s*(script|foreignObject|iframe|object|embed|applet)[^>]*\/?\s*>/i', '', $clean) ?? $clean;
        $clean = preg_replace('/\s+on[a-z]+\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', $clean) ?? $clean;
        return preg_replace('/(xlink:href|href)\s*=\s*([\'"])\s*(?:javascript:|vbscript:|data:text\/html)[\s\S]*?\2/i', '$1=$2#$2', $clean) ?? $clean;
    }

    private function sanitizeExternalUrl(mixed $url, string $fallback = ''): string
    {
        if (!is_string($url)) {
            return $fallback;
        }
        $trimmed = trim($url);
        if ($trimmed === '') {
            return '';
        }
        $scheme = strtolower((string) parse_url($trimmed, PHP_URL_SCHEME));
        return in_array($scheme, ['http', 'https'], true) ? $trimmed : $fallback;
    }

    private function sanitizeForResponse(string $key, mixed $data, bool $isAdmin): mixed
    {
        if ($data === null) {
            return null;
        }

        if ($key === 'settings' && is_array($data)) {
            if (!$isAdmin) {
                unset($data['adminAccount']);
            } elseif (isset($data['adminAccount']) && is_array($data['adminAccount'])) {
                $data['adminAccount'] = [
                    'email'     => $data['adminAccount']['email'] ?? self::DEFAULT_BOOTSTRAP_EMAIL,
                    'isCustom'  => (bool) ($data['adminAccount']['isCustom'] ?? false),
                    'updatedAt' => $data['adminAccount']['updatedAt'] ?? 'Bawaan Sistem',
                ];
            }

            if (isset($data['socialMedia']) && is_array($data['socialMedia'])) {
                $data['socialMedia'] = [
                    'instagram' => $this->sanitizeExternalUrl($data['socialMedia']['instagram'] ?? '', ''),
                    'youtube'   => $this->sanitizeExternalUrl($data['socialMedia']['youtube'] ?? '', ''),
                    'facebook'  => $this->sanitizeExternalUrl($data['socialMedia']['facebook'] ?? '', ''),
                    'tiktok'    => $this->sanitizeExternalUrl($data['socialMedia']['tiktok'] ?? '', ''),
                ];
            }

            if (isset($data['registrationGformUrl'])) {
                $data['registrationGformUrl'] = $this->sanitizeExternalUrl($data['registrationGformUrl'], 'https://forms.gle/');
            }

            return $data;
        }

        if ($isAdmin) {
            return $data;
        }

        if ($key === 'members' && is_array($data)) {
            $filtered = [];
            foreach ($data as $m) {
                if (!is_array($m) || empty($m['isPublished'])) {
                    continue;
                }
                unset($m['phone'], $m['email']);
                $filtered[] = $m;
            }
            return $filtered;
        }

        if ($key === 'alumni' && is_array($data)) {
            return array_values(array_filter($data, fn ($a) => is_array($a) && !empty($a['isPublished'])));
        }

        if ($key === 'news' && is_array($data)) {
            return array_values(array_filter($data, fn ($n) => is_array($n) && empty($n['isDraft'])));
        }

        if (in_array($key, self::PUBLIC_EMPTY_KEYS, true)) {
            return [];
        }

        return $data;
    }
}
