<?php

use App\Http\Middleware\SecurityHeadersMiddleware;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // Nonaktifkan CSRF session token Laravel untuk API JSON (dilindungi Origin/Referer check & HttpOnly signed cookie)
        $middleware->validateCsrfTokens(except: [
            'api/*',
        ]);

        // Enkripsi cookie dimatikan untuk mapakti_admin_session karena sudah ditandatangani HMAC & dibaca konsisten
        $middleware->encryptCookies(except: [
            'mapakti_admin_session',
        ]);

        // Tambahkan header keamanan standar pada semua respons
        $middleware->append(SecurityHeadersMiddleware::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
