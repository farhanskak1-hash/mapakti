<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class MapaktiApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_data_endpoint_seeds_and_sanitizes_relational_tables(): void
    {
        $res = $this->getJson('/api/data');
        $res->assertStatus(200)
            ->assertJson([
                'ok'      => true,
                'isAdmin' => false,
            ]);

        $data = $res->json('data');
        $this->assertIsArray($data);
        $this->assertArrayHasKey('settings', $data);
        $this->assertArrayNotHasKey('adminAccount', $data['settings']);
        $this->assertSame([], $data['audit_logs']);
        $this->assertSame([], $data['act_regs']);

        foreach ($data['members'] as $member) {
            $this->assertTrue($member['isPublished']);
            $this->assertArrayNotHasKey('phone', $member);
            $this->assertArrayNotHasKey('email', $member);
        }

        $metaRes = $this->getJson('/api/data?meta=1');
        $metaRes->assertStatus(200)
            ->assertJson(['ok' => true, 'metaOnly' => true]);
        $this->assertCount(16, $metaRes->json('timestamps'));
    }

    public function test_public_activity_register_creates_registration_and_increments_count(): void
    {
        $this->getJson('/api/data')->assertStatus(200);
        $before = (int) DB::table('activities')->where('id', 'act-1')->value('registered_count');

        $res = $this->postJson('/api/data', [
            'action'      => 'public_activity_register',
            'activityId'  => 'act-1',
            'participant' => [
                'participantName' => 'Siti Aminah',
                'identityNumber'  => '642410099',
                'institution'     => 'UPS Tegal',
                'phone'           => '081234567890',
                'email'           => 'siti@example.com',
            ],
        ]);

        $res->assertStatus(200)
            ->assertJson([
                'ok'              => true,
                'registeredCount' => $before + 1,
            ]);

        $this->assertDatabaseHas('activity_registrations', [
            'activity_id'      => 'act-1',
            'participant_name' => 'Siti Aminah',
        ]);
    }

    public function test_unauthenticated_admin_mutations_are_rejected(): void
    {
        $this->getJson('/api/auth')->assertStatus(200)->assertJson(['ok' => true, 'authenticated' => false]);
        $this->postJson('/api/data', ['key' => 'gallery', 'data' => []])->assertStatus(401);
    }
}
