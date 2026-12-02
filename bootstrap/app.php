<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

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
        $middleware->append(function (Request $request, \Closure $next): Response {
            $response = $next($request);
            $response->headers->set('X-Content-Type-Options', 'nosniff');
            $response->headers->set('X-Frame-Options', 'DENY');
            $response->headers->set('Referrer-Policy', 'strict-origin-when-cross-origin');
            $response->headers->set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
            return $response;
        });
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
