<?php

use App\Models\User;

test('the profile stores the normalised name and email', function () {
    $user = User::factory()->create();

    $this->actingAs($user)
        ->patch(route('profile.update'), [
            'name' => 'jOHN doe',
            'email' => 'John@Example.COM',
        ])
        ->assertSessionHasNoErrors()
        ->assertRedirect(route('profile.edit'));

    $user->refresh();
    expect($user->name)->toBe('John Doe')
        ->and($user->email)->toBe('john@example.com')
        ->and($user->email_verified_at)->toBeNull();
});

test('changing only the letter case of the email keeps it verified', function () {
    $user = User::factory()->create(['email' => 'john@example.com']);

    $this->actingAs($user)
        ->patch(route('profile.update'), [
            'name' => $user->name,
            'email' => 'JOHN@example.com',
        ])
        ->assertSessionHasNoErrors();

    expect($user->refresh()->email_verified_at)->not->toBeNull();
});

test('an email that differs from another user\'s only in case is rejected', function () {
    User::factory()->create(['email' => 'taken@example.com']);
    $user = User::factory()->create(['email' => 'mine@example.com']);

    $this->actingAs($user)
        ->patch(route('profile.update'), [
            'name' => $user->name,
            'email' => 'TAKEN@example.com',
        ])
        ->assertSessionHasErrors('email');

    expect($user->refresh()->email)->toBe('mine@example.com');
});
