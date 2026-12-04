<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpFoundation\Cookie;

class MapaktiDataController extends Controller
{
    private const SESSION_COOKIE_NAME = 'mapakti_admin_session';
    private const SESSION_TTL_SECONDS = 43200; // 12 hours
    private const INTERNAL_CREDENTIALS_KEY = '_admin_credentials';
    private const INTERNAL_SECRET_KEY = '_server_auth_secret';
    private const DEFAULT_BOOTSTRAP_EMAIL = 'admin@mapakti.tegal';
    private const DEFAULT_BOOTSTRAP_PASS = 'MAPAKTI17JULI';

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

    /**
     * Memastikan database terisi default seed data jika masih kosong
     */
    public function ensureSeeded(): void
    {
        if (DB::table('mapakti_collections')->count() === 0) {
            $seedFile = database_path('seedData.json');
            if (file_exists($seedFile)) {
                $seed = json_decode(file_get_contents($seedFile), true);
                if (is_array($seed)) {
                    $now = now();
                    $insertData = [];
                    foreach ($seed as $key => $data) {
                        if (!in_array($key, self::ALLOWED_KEYS, true)) {
                            continue;
                        }
                        if ($key === 'settings' && is_array($data) && isset($data['adminAccount']['password'])) {
                            unset($data['adminAccount']['password']);
                        }
                        $insertData[] = [
                            'collection_key' => $key,
                            'data_json'      => json_encode($data, JSON_UNESCAPED_UNICODE),
                            'created_at'     => $now,
                            'updated_at'     => $now,
                        ];
                    }
                    if (!empty($insertData)) {
                        DB::table('mapakti_collections')->insert($insertData);
                    }
                }
            }
        }
    }

    /**
     * Render SPA view welcome dengan data publik yang aman (terfilter sesuai status sesi admin)
     */
    public function welcome(Request $request)
    {
        $this->ensureSeeded();

        $isAdmin = $this->verifyAdminSession($request) !== null;
        $rows = DB::table('mapakti_collections')->get();
        $allData = [];
        foreach ($rows as $row) {
            if (!in_array($row->collection_key, self::ALLOWED_KEYS, true)) {
                continue;
            }
            $decoded = json_decode($row->data_json, true);
            $allData[$row->collection_key] = $this->sanitizeForResponse($row->collection_key, $decoded, $isAdmin);
        }

        return response()
            ->view('welcome', [
                'initialData' => $allData,
            ])
            ->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
            ->header('Pragma', 'no-cache')
            ->header('Expires', '0');
    }

    /**
     * GET /api/auth — cek status sesi administrator
     */
    public function authIndex(Request $request)
    {
        $session = $this->verifyAdminSession($request);
        if (!$session) {
            return response()->json(['ok' => true, 'authenticated' => false])
                ->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }

        $creds = $this->getOrInitAdminCredentials();

        return response()->json([
            'ok'            => true,
            'authenticated' => true,
            'adminAccount'  => [
                'email'     => $creds['email'],
                'isCustom'  => (bool) ($creds['isCustom'] ?? false),
                'updatedAt' => $creds['updatedAt'] ?? 'Bawaan Sistem',
            ],
        ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    }

    /**
     * POST /api/auth — login, logout, dan ubah kredensial admin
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

            $creds = $this->getOrInitAdminCredentials();
            $emailMatch = hash_equals($creds['email'], $email);
            $passMatch = $this->verifyPassword($password, $creds['salt'], $creds['passwordHash']);

            if (!$emailMatch || !$passMatch) {
                RateLimiter::hit($rateKey, 900);
                return response()->json(['ok' => false, 'message' => 'Email atau kata sandi tidak sesuai.'], 401);
            }

            RateLimiter::clear($rateKey);
            $token = $this->createSessionToken([
                'email' => $creds['email'],
                'v'     => (int) ($creds['tokenVersion'] ?? 1),
            ]);

            return response()->json([
                'ok'            => true,
                'authenticated' => true,
                'adminAccount'  => [
                    'email'     => $creds['email'],
                    'isCustom'  => (bool) ($creds['isCustom'] ?? false),
                    'updatedAt' => $creds['updatedAt'] ?? 'Bawaan Sistem',
                ],
            ])->withCookie($this->buildSessionCookie($token, self::SESSION_TTL_SECONDS, $request));
        }

        if ($action === 'change_credentials') {
            $session = $this->verifyAdminSession($request);
            if (!$session) {
                return response()->json(['ok' => false, 'message' => 'Sesi administrator tidak valid atau telah berakhir.'], 401);
            }

            $currentPassword = trim((string) $request->input('currentPassword', ''));
            $newEmail = strtolower(trim((string) $request->input('newEmail', '')));
            $newPassword = trim((string) $request->input('newPassword', ''));

            $creds = $this->getOrInitAdminCredentials();
            if (!$this->verifyPassword($currentPassword, $creds['salt'], $creds['passwordHash'])) {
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

            $nowFormatted = now()->format('d/m/Y, H:i');
            $salt = bin2hex(random_bytes(16));
            $hash = hash_pbkdf2('sha256', $newPassword, $salt, 100000, 64, false);

            $nextCreds = [
                'email'        => $newEmail,
                'salt'         => $salt,
                'passwordHash' => $hash,
                'tokenVersion' => ((int) ($creds['tokenVersion'] ?? 1)) + 1,
                'isCustom'     => true,
                'updatedAt'    => $nowFormatted,
            ];

            $this->upsertRaw(self::INTERNAL_CREDENTIALS_KEY, $nextCreds);

            $settingsRow = DB::table('mapakti_collections')->where('collection_key', 'settings')->first();
            if ($settingsRow) {
                $settings = json_decode($settingsRow->data_json, true);
                if (is_array($settings)) {
                    $settings['adminAccount'] = [
                        'email'     => $newEmail,
                        'isCustom'  => true,
                        'updatedAt' => $nowFormatted,
                    ];
                    $this->upsertRaw('settings', $settings);
                }
            }

            $token = $this->createSessionToken([
                'email' => $nextCreds['email'],
                'v'     => $nextCreds['tokenVersion'],
            ]);

            return response()->json([
                'ok'            => true,
                'authenticated' => true,
                'adminAccount'  => [
                    'email'     => $newEmail,
                    'isCustom'  => true,
                    'updatedAt' => $nowFormatted,
                ],
            ])->withCookie($this->buildSessionCookie($token, self::SESSION_TTL_SECONDS, $request));
        }

        return response()->json(['ok' => false, 'message' => 'Action tidak dikenal.'], 400);
    }

    /**
     * GET /api/data — ambil koleksi yang diizinkan (tersanitasi untuk pengunjung publik)
     */
    public function index(Request $request)
    {
        $this->ensureSeeded();

        $isAdmin = $this->verifyAdminSession($request) !== null;
        $meta = $request->query('meta');
        $key = $request->query('key');
        $keysParam = $request->query('keys');

        if ($meta === '1' || $meta === 'true') {
            $rows = DB::table('mapakti_collections')
                ->select('collection_key', 'updated_at')
                ->get();
            $timestamps = [];
            foreach ($rows as $row) {
                if (!in_array($row->collection_key, self::ALLOWED_KEYS, true)) {
                    continue;
                }
                $timestamps[$row->collection_key] = $row->updated_at ? strtotime($row->updated_at) * 1000 : 0;
            }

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

            $row = DB::table('mapakti_collections')
                ->where('collection_key', $key)
                ->first();

            if (!$row) {
                return response()->json(['ok' => false, 'message' => "Key {$key} not found"], 404);
            }

            $decoded = json_decode($row->data_json, true);

            return response()->json([
                'ok'        => true,
                'key'       => $key,
                'data'      => $this->sanitizeForResponse($key, $decoded, $isAdmin),
                'updatedAt' => $row->updated_at,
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

            $rows = DB::table('mapakti_collections')
                ->whereIn('collection_key', $requestedKeys)
                ->get();
            $partialData = [];
            $timestamps = [];
            foreach ($rows as $row) {
                if (!in_array($row->collection_key, self::ALLOWED_KEYS, true)) {
                    continue;
                }
                $decoded = json_decode($row->data_json, true);
                $partialData[$row->collection_key] = $this->sanitizeForResponse($row->collection_key, $decoded, $isAdmin);
                $timestamps[$row->collection_key] = $row->updated_at ? strtotime($row->updated_at) * 1000 : time() * 1000;
            }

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

        $rows = DB::table('mapakti_collections')->get();
        $allData = [];
        $timestamps = [];
        foreach ($rows as $row) {
            if (!in_array($row->collection_key, self::ALLOWED_KEYS, true)) {
                continue;
            }
            $decoded = json_decode($row->data_json, true);
            $allData[$row->collection_key] = $this->sanitizeForResponse($row->collection_key, $decoded, $isAdmin);
            $timestamps[$row->collection_key] = $row->updated_at ? strtotime($row->updated_at) * 1000 : time() * 1000;
        }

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

            $actRow = DB::table('mapakti_collections')->where('collection_key', 'activities')->first();
            $activities = $actRow ? json_decode($actRow->data_json, true) : [];
            if (!is_array($activities)) {
                $activities = [];
            }

            $targetIdx = null;
            foreach ($activities as $idx => $act) {
                if (is_array($act) && ($act['id'] ?? null) === $activityId) {
                    $targetIdx = $idx;
                    break;
                }
            }

            if ($targetIdx === null || empty($activities[$targetIdx]['isRegistrationOpen'])) {
                return response()->json(['ok' => false, 'message' => 'Pendaftaran kegiatan tidak tersedia atau telah ditutup.'], 400);
            }

            $newReg = [
                'id'               => 'act-reg-' . (int) (microtime(true) * 1000),
                'activityId'       => $activityId,
                'activityName'     => $activities[$targetIdx]['name'] ?? '',
                'participantName'  => $participantName,
                'identityNumber'   => $identityNumber,
                'institution'      => $institution,
                'phone'            => $phone,
                'email'            => $email,
                'registeredAt'     => now()->format('d/m/Y, H:i'),
                'attendanceStatus' => 'Belum Hadir',
            ];

            $regRow = DB::table('mapakti_collections')->where('collection_key', 'act_regs')->first();
            $regs = $regRow ? json_decode($regRow->data_json, true) : [];
            if (!is_array($regs)) {
                $regs = [];
            }
            array_unshift($regs, $newReg);

            $activities[$targetIdx]['registeredCount'] = (int) ($activities[$targetIdx]['registeredCount'] ?? 0) + 1;

            $this->upsertRaw('act_regs', $regs);
            $this->upsertRaw('activities', $activities);

            return response()->json([
                'ok'              => true,
                'registration'    => $newReg,
                'registeredCount' => $activities[$targetIdx]['registeredCount'],
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }

        $session = $this->verifyAdminSession($request);
        if (!$session) {
            return response()->json([
                'ok'      => false,
                'message' => 'Akses ditolak: Silakan login sebagai administrator terlebih dahulu.',
            ], 401);
        }

        $key     = $body['key']     ?? null;
        $data    = $body['data']    ?? null;
        $updates = $body['updates'] ?? null;

        if ($key !== null && $data !== null) {
            if (!in_array($key, self::ALLOWED_KEYS, true)) {
                return response()->json(['ok' => false, 'message' => 'Invalid collection key'], 400);
            }
            $this->upsertSafe((string) $key, $data);
            return response()->json([
                'ok'        => true,
                'key'       => $key,
                'updatedAt' => time() * 1000,
                'message'   => "Collection {$key} saved",
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }

        if (is_array($updates)) {
            foreach (array_keys($updates) as $k) {
                if (!in_array($k, self::ALLOWED_KEYS, true)) {
                    return response()->json(['ok' => false, 'message' => "Invalid collection key: {$k}"], 400);
                }
            }
            foreach ($updates as $k => $v) {
                $this->upsertSafe((string) $k, $v);
            }
            return response()->json([
                'ok'        => true,
                'updatedAt' => time() * 1000,
                'message'   => 'All updates saved',
            ])->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }

        return response()->json(['ok' => false, 'message' => 'Invalid payload: key & data or updates required'], 400);
    }

    // -------------------------------------------------------
    private function upsertSafe(string $key, mixed $data): void
    {
        if ($key === 'settings' && is_array($data)) {
            $creds = $this->getOrInitAdminCredentials();
            $data['adminAccount'] = [
                'email'     => $creds['email'],
                'isCustom'  => (bool) ($creds['isCustom'] ?? false),
                'updatedAt' => $creds['updatedAt'] ?? 'Bawaan Sistem',
            ];
        }
        $data = $this->sanitizeForResponse($key, $data, true);
        $this->upsertRaw($key, $data);
    }

    private function upsertRaw(string $key, mixed $data): void
    {
        $json = json_encode($data, JSON_UNESCAPED_UNICODE);

        DB::table('mapakti_collections')->upsert(
            [
                'collection_key' => $key,
                'data_json'      => $json,
                'created_at'     => now(),
                'updated_at'     => now(),
            ],
            ['collection_key'],
            ['data_json', 'updated_at'],
        );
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

    private function getAuthSecret(): string
    {
        $envSecret = env('AUTH_SECRET');
        if (is_string($envSecret) && strlen($envSecret) >= 16) {
            return $envSecret;
        }
        $row = DB::table('mapakti_collections')->where('collection_key', self::INTERNAL_SECRET_KEY)->first();
        if ($row) {
            $decoded = json_decode($row->data_json, true);
            if (!empty($decoded['secret'])) {
                return $decoded['secret'];
            }
        }
        $generated = bin2hex(random_bytes(32));
        $this->upsertRaw(self::INTERNAL_SECRET_KEY, ['secret' => $generated]);
        return $generated;
    }

    private function getOrInitAdminCredentials(): array
    {
        $row = DB::table('mapakti_collections')->where('collection_key', self::INTERNAL_CREDENTIALS_KEY)->first();
        if ($row) {
            $cred = json_decode($row->data_json, true);
            if (is_array($cred) && !empty($cred['email']) && !empty($cred['passwordHash']) && !empty($cred['salt'])) {
                return $cred;
            }
        }

        $email = strtolower(trim((string) env('ADMIN_EMAIL', self::DEFAULT_BOOTSTRAP_EMAIL)));
        $plainPass = trim((string) env('ADMIN_PASSWORD', self::DEFAULT_BOOTSTRAP_PASS));
        $isCustom = (bool) env('ADMIN_PASSWORD');
        $updatedAt = 'Bawaan Sistem';

        $settingsRow = DB::table('mapakti_collections')->where('collection_key', 'settings')->first();
        if ($settingsRow) {
            $settings = json_decode($settingsRow->data_json, true);
            $legacy = $settings['adminAccount'] ?? null;
            if (is_array($legacy) && !empty($legacy['email']) && !empty($legacy['password'])) {
                $email = strtolower(trim((string) $legacy['email']));
                $plainPass = trim((string) $legacy['password']);
                $isCustom = (bool) ($legacy['isCustom'] ?? false);
                $updatedAt = $legacy['updatedAt'] ?? $updatedAt;

                $settings['adminAccount'] = [
                    'email'     => $email,
                    'isCustom'  => $isCustom,
                    'updatedAt' => $updatedAt,
                ];
                $this->upsertRaw('settings', $settings);
            }
        }

        $salt = bin2hex(random_bytes(16));
        $hash = hash_pbkdf2('sha256', $plainPass, $salt, 100000, 64, false);
        $creds = [
            'email'        => $email,
            'salt'         => $salt,
            'passwordHash' => $hash,
            'tokenVersion' => 1,
            'isCustom'     => $isCustom,
            'updatedAt'    => $updatedAt,
        ];
        $this->upsertRaw(self::INTERNAL_CREDENTIALS_KEY, $creds);

        return $creds;
    }

    private function verifyPassword(string $password, string $salt, string $expectedHex): bool
    {
        if ($password === '' || $salt === '' || $expectedHex === '') {
            return false;
        }
        $derived = hash_pbkdf2('sha256', $password, $salt, 100000, 64, false);
        return hash_equals($expectedHex, $derived);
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
            'email' => $payload['email'],
            'v'     => $payload['v'] ?? 1,
            'iat'   => $now,
            'exp'   => $now + self::SESSION_TTL_SECONDS,
        ]));
        $sig = $this->base64UrlEncode(hash_hmac('sha256', $body, $this->getAuthSecret(), true));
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

        $expectedSig = $this->base64UrlEncode(hash_hmac('sha256', $body, $this->getAuthSecret(), true));
        if (!hash_equals($expectedSig, $sig)) {
            return null;
        }

        $parsed = json_decode($this->base64UrlDecode($body), true);
        if (!is_array($parsed) || empty($parsed['exp']) || (int) $parsed['exp'] < time()) {
            return null;
        }

        $creds = $this->getOrInitAdminCredentials();
        if (((int) ($creds['tokenVersion'] ?? 1)) !== ((int) ($parsed['v'] ?? 1))) {
            return null;
        }
        if (($creds['email'] ?? '') !== ($parsed['email'] ?? '')) {
            return null;
        }

        return $parsed;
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

        if (in_array($key, ['act_regs', 'mem_regs', 'audit_logs', 'notifications'], true)) {
            return [];
        }

        return $data;
    }
}
