<?php

use App\Data\Users\UpdateUserData;
use App\Http\Requests\Settings\ProfileUpdateRequest;

test('the profile factory trims and normalises name and email', function () {
    $data = UpdateUserData::fromProfileRequest(ProfileUpdateRequest::create('/settings/profile', 'PATCH', [
        'name' => "  mary-jane o'NEIL ",
        'email' => '  Mary@Example.COM ',
    ]));

    expect($data->name)->toBe("Mary-Jane O'neil")
        ->and($data->email)->toBe('mary@example.com');
});

test('the profile factory ignores extra fields', function () {
    $data = UpdateUserData::fromProfileRequest(ProfileUpdateRequest::create('/settings/profile', 'PATCH', [
        'name' => 'Test',
        'email' => 'test@example.com',
        'email_verified_at' => null,
    ]));

    expect($data->toArray())->toBe(['name' => 'Test', 'email' => 'test@example.com']);
});
