<?php

use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Laravel\Fortify\Features;

beforeEach(function () {
    $this->skipUnlessFortifyHas(Features::registration());
});

test('registration stores the normalised name and email', function () {
    $this->post(route('register.store'), [
        'name' => 'jOHN doe',
        'email' => 'John@Example.COM',
        'password' => 'password',
        'password_confirmation' => 'password',
    ])->assertRedirect(route('dashboard', absolute: false));

    $user = User::query()->sole();

    expect($user->name)->toBe('John Doe')
        ->and($user->email)->toBe('john@example.com')
        ->and(Hash::check('password', $user->password))->toBeTrue();
    $this->assertAuthenticatedAs($user);
});

test('registration rejects an email that differs from an existing one only in case', function () {
    User::factory()->create(['email' => 'john@example.com']);

    $this->post(route('register.store'), [
        'name' => 'John',
        'email' => 'JOHN@example.com',
        'password' => 'password',
        'password_confirmation' => 'password',
    ])->assertSessionHasErrors('email');

    $this->assertGuest();
    expect(User::query()->count())->toBe(1);
});

test('registration validates through RegisterUserRequest', function () {
    $this->post(route('register.store'), [
        'name' => '',
        'email' => 'not-an-email',
        'password' => 'password',
        'password_confirmation' => 'different',
    ])->assertSessionHasErrors(['name', 'email', 'password']);

    $this->assertGuest();
});
