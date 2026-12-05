<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\MapaktiDataController;

// Halaman utama (SPA React) dengan inject data database terkini
Route::get('/', [MapaktiDataController::class, 'welcome']);

// API endpoint untuk autentikasi Supabase Auth, upload Storage & data relasional
Route::prefix('api')->group(function () {
    Route::get('/auth',    [MapaktiDataController::class, 'authIndex']);
    Route::post('/auth',   [MapaktiDataController::class, 'authStore']);
    Route::get('/data',    [MapaktiDataController::class, 'index']);
    Route::post('/data',   [MapaktiDataController::class, 'store']);
    Route::post('/upload', [MapaktiDataController::class, 'upload']);
});
