<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('site_settings')) {
            Schema::create('site_settings', function (Blueprint $table) {
                $table->integer('id')->primary();
                $table->text('organization_name')->default('');
                $table->text('short_name')->default('');
                $table->text('brand_title')->default('MAPAKTI');
                $table->text('brand_badge')->default('UPS TEGAL');
                $table->text('brand_subtitle')->default('');
                $table->text('tagline')->default('');
                $table->text('footer_description')->default('');
                $table->text('footer_copyright')->default('');
                $table->text('established_year')->default('1984');
                $table->text('base_campus')->default('Universitas Pancasakti Tegal');
                $table->text('logo_url')->default('/images/logo-mapakti.png');
                $table->jsonb('nav_menus');
                $table->text('chairman_name')->default('');
                $table->text('chairman_title')->default('');
                $table->text('chairman_nia')->default('');
                $table->text('chairman_greeting')->default('');
                $table->text('chairman_photo_url')->default('');
                $table->text('hero_headline')->default('');
                $table->text('hero_subheadline')->default('');
                $table->jsonb('hero_slides');
                $table->jsonb('stats');
                $table->text('announcement_ticker')->default('');
                $table->text('secretariat_address')->default('');
                $table->text('email')->default('');
                $table->text('phone')->default('');
                $table->text('whatsapp_number')->default('');
                $table->text('operational_hours')->default('');
                $table->jsonb('social_media');
                $table->jsonb('colors');
                $table->boolean('registration_is_open')->default(true);
                $table->text('registration_title')->default('');
                $table->text('registration_subtitle')->default('');
                $table->text('registration_gform_url')->default('');
                $table->text('registration_guide_text')->default('');
                $table->jsonb('registration_requirements');
                $table->jsonb('registration_contact_persons');
                $table->text('meta_title')->default('');
                $table->text('meta_description')->default('');
                $table->text('meta_keywords')->default('');
                $table->jsonb('extra_json');
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('organization_profiles')) {
            Schema::create('organization_profiles', function (Blueprint $table) {
                $table->integer('id')->primary();
                $table->text('header_badge')->default('');
                $table->text('title')->default('');
                $table->text('subtitle')->default('');
                $table->text('history_badge')->default('');
                $table->text('history_headline')->default('');
                $table->text('history_short_desc')->default('');
                $table->text('established_year')->default('1996');
                $table->text('campus_base')->default('UPS Tegal');
                $table->text('logo_url')->default('/images/logo-mapakti.png');
                $table->text('history')->default('');
                $table->text('vision')->default('');
                $table->jsonb('missions');
                $table->text('ethics_title')->default('');
                $table->text('ethics_preamble')->default('');
                $table->jsonb('code_of_ethics');
                $table->text('ethics_ratification')->default('');
                $table->jsonb('symbol_meaning');
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('divisions')) {
            Schema::create('divisions', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('name');
                $table->text('code')->default('');
                $table->text('tagline')->default('');
                $table->text('short_desc')->default('');
                $table->jsonb('main_tasks');
                $table->jsonb('equipment');
                $table->text('cover_image')->default('');
                $table->text('logo_url')->default('');
                $table->jsonb('stats');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('members')) {
            Schema::create('members', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('name');
                $table->text('nia')->default('');
                $table->text('generation')->default('');
                $table->integer('join_year')->nullable();
                $table->text('faculty')->default('');
                $table->text('membership_status')->default('Anggota Tetap');
                $table->text('specialization_division')->default('Hutan Gunung');
                $table->text('phone')->default('');
                $table->text('email')->default('');
                $table->text('achievements')->default('');
                $table->text('photo_url')->default('');
                $table->boolean('is_published')->default(true);
                $table->integer('sort_order')->default(0);
                $table->timestamp('created_at')->useCurrent();
                $table->timestamp('updated_at')->useCurrent();
                $table->index(['is_published', 'sort_order'], 'idx_members_published');
            });
        }

        if (!Schema::hasTable('periods')) {
            Schema::create('periods', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('name');
                $table->integer('start_year')->nullable();
                $table->integer('end_year')->nullable();
                $table->text('theme')->default('');
                $table->text('status')->default('Demisioner');
                $table->text('group_photo_url')->default('');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('period_officers')) {
            Schema::create('period_officers', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('period_id');
                $table->text('member_id')->nullable();
                $table->text('name');
                $table->text('nia')->default('');
                $table->text('position')->default('');
                $table->text('division')->default('');
                $table->text('faculty')->default('');
                $table->text('photo_url')->default('');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();

                $table->foreign('period_id')->references('id')->on('periods')->onDelete('cascade');
                $table->foreign('member_id')->references('id')->on('members')->onDelete('set null');
                $table->index(['period_id', 'sort_order'], 'idx_period_officers_period');
                $table->index('member_id', 'idx_period_officers_member');
            });
        }

        if (!Schema::hasTable('work_programs')) {
            Schema::create('work_programs', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('name');
                $table->text('division_or_field')->default('');
                $table->text('target_audience')->default('');
                $table->text('timeline')->default('');
                $table->text('output')->default('');
                $table->text('budget_estimated')->default('');
                $table->text('status')->default('Rencana');
                $table->text('image_url')->default('');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('activities')) {
            Schema::create('activities', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('name');
                $table->text('type')->default('Ekspedisi');
                $table->text('description')->default('');
                $table->text('location')->default('');
                $table->text('start_date')->default('');
                $table->text('end_date')->default('');
                $table->text('pic')->default('');
                $table->text('committee_summary')->default('');
                $table->text('budget')->default('');
                $table->text('status')->default('Akan Datang');
                $table->boolean('is_registration_open')->default(false);
                $table->integer('max_participants')->default(30);
                $table->integer('registered_count')->default(0);
                $table->text('poster_url')->default('');
                $table->jsonb('documentation_images');
                $table->text('report_summary')->default('');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('activity_registrations')) {
            Schema::create('activity_registrations', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('activity_id')->nullable();
                $table->text('activity_name')->default('');
                $table->text('participant_name');
                $table->text('identity_number')->default('');
                $table->text('institution')->default('');
                $table->text('phone')->default('');
                $table->text('email')->default('');
                $table->text('registered_at')->default('');
                $table->text('attendance_status')->default('Belum Hadir');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();

                $table->foreign('activity_id')->references('id')->on('activities')->onDelete('set null');
                $table->index(['activity_id', 'sort_order'], 'idx_activity_regs_activity');
            });
        }

        if (!Schema::hasTable('member_registrations')) {
            Schema::create('member_registrations', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('full_name');
                $table->text('nim')->default('');
                $table->text('faculty')->default('');
                $table->text('phone')->default('');
                $table->text('reason')->default('');
                $table->text('created_at_label')->default('');
                $table->text('status')->default('Menunggu Tinjauan');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('news')) {
            Schema::create('news', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('title');
                $table->text('slug')->default('');
                $table->text('category')->default('');
                $table->text('author')->default('');
                $table->text('published_date')->default('');
                $table->text('summary')->default('');
                $table->text('content')->default('');
                $table->text('cover_image_url')->default('');
                $table->jsonb('tags');
                $table->boolean('is_draft')->default(false);
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
                $table->index(['is_draft', 'sort_order'], 'idx_news_draft');
            });
        }

        if (!Schema::hasTable('gallery')) {
            Schema::create('gallery', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('title');
                $table->text('category')->default('');
                $table->text('image_url')->default('');
                $table->text('date_label')->default('');
                $table->text('location')->default('');
                $table->text('description')->default('');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('diklatsar_events')) {
            Schema::create('diklatsar_events', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('batch_number');
                $table->text('batch_name')->default('');
                $table->text('year')->default('');
                $table->text('location')->default('');
                $table->integer('graduated_count')->default(0);
                $table->text('history_notes')->default('');
                $table->text('cover_image')->default('');
                $table->jsonb('photos');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('achievements')) {
            Schema::create('achievements', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('title');
                $table->text('category')->default('');
                $table->text('level')->default('');
                $table->integer('year')->nullable();
                $table->text('recipient')->default('');
                $table->text('certificate_image_url')->default('');
                $table->text('description')->default('');
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('alumni')) {
            Schema::create('alumni', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('name');
                $table->text('nia')->default('');
                $table->text('batch_number')->default('');
                $table->integer('graduation_year')->nullable();
                $table->text('current_career')->default('');
                $table->text('company_or_institution')->default('');
                $table->text('testimony')->default('');
                $table->text('photo_url')->default('');
                $table->boolean('is_published')->default(false);
                $table->integer('sort_order')->default(0);
                $table->timestamp('updated_at')->useCurrent();
                $table->index(['is_published', 'sort_order'], 'idx_alumni_published');
            });
        }

        if (!Schema::hasTable('audit_logs')) {
            Schema::create('audit_logs', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('timestamp_label')->default('');
                $table->text('user_email')->default('');
                $table->text('action');
                $table->text('module')->default('');
                $table->text('details')->default('');
                $table->integer('sort_order')->default(0);
                $table->timestamp('created_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('notifications')) {
            Schema::create('notifications', function (Blueprint $table) {
                $table->text('id')->primary();
                $table->text('title');
                $table->text('message')->default('');
                $table->text('type')->default('info');
                $table->text('created_at_label')->default('');
                $table->boolean('is_read')->default(false);
                $table->integer('sort_order')->default(0);
                $table->timestamp('created_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('admin_users')) {
            Schema::create('admin_users', function (Blueprint $table) {
                $table->uuid('id')->primary();
                $table->text('email')->unique();
                $table->boolean('is_custom')->default(false);
                $table->text('updated_at_label')->default('Bawaan Sistem');
                $table->timestamp('created_at')->useCurrent();
                $table->timestamp('updated_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('collection_sync_meta')) {
            Schema::create('collection_sync_meta', function (Blueprint $table) {
                $table->text('collection_key')->primary();
                $table->timestamp('updated_at')->useCurrent();
            });
        }
    }

    public function down(): void
    {
        foreach ([
            'collection_sync_meta',
            'admin_users',
            'notifications',
            'audit_logs',
            'alumni',
            'achievements',
            'diklatsar_events',
            'gallery',
            'news',
            'member_registrations',
            'activity_registrations',
            'activities',
            'work_programs',
            'period_officers',
            'periods',
            'members',
            'divisions',
            'organization_profiles',
            'site_settings',
        ] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
