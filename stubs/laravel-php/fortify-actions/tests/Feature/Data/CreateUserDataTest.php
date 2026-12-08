<?php

use App\Data\Users\CreateUserData;
use App\Http\Requests\Auth\RegisterUserRequest;

function registerRequest(array $input): RegisterUserRequest
{
    return RegisterUserRequest::create('/register', 'POST', $input);
}

test('names are trimmed and title-cased', function () {
    $data = CreateUserData::fromRequest(registerRequest([
        'name' => "  mary-jane o'NEIL ",
        'email' => 'm@example.com',
        'password' => 'secret',
    ]));

    expect($data->name)->toBe("Mary-Jane O'neil");
});

test('emails are trimmed and lowercased', function () {
    $data = CreateUserData::fromRequest(registerRequest([
        'name' => 'Test',
        'email' => '  Mary@Example.COM ',
        'password' => 'secret',
    ]));

    expect($data->email)->toBe('mary@example.com');
});

test('passwords are passed through untouched', function () {
    $data = CreateUserData::fromRequest(registerRequest([
        'name' => 'Test',
        'email' => 'm@example.com',
        'password' => '  Pa ss  ',
    ]));

    expect($data->password)->toBe('  Pa ss  ');
});

test('extra fields are ignored', function () {
    $data = CreateUserData::fromRequest(registerRequest([
        'name' => 'Test',
        'email' => 'm@example.com',
        'password' => 'secret',
        'is_admin' => true,
    ]));

    expect($data->toArray())->toHaveKeys(['name', 'email', 'password'])->toHaveCount(3);
});
