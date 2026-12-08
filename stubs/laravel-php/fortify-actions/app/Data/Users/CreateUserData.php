<?php

declare(strict_types=1);

namespace App\Data\Users;

use App\Data\Concerns\NormalizesInput;
use App\Http\Requests\Auth\RegisterUserRequest;
use Spatie\LaravelData\Data;

final class CreateUserData extends Data
{
    use NormalizesInput;

    public function __construct(
        public readonly string $name,
        public readonly string $email,
        public readonly string $password,
    ) {
    }

    public static function fromRequest(RegisterUserRequest $request): self
    {
        return new self(
            name: self::name($request->string('name')),
            email: self::identifier($request->string('email')),
            password: $request->string('password')->value(),
        );
    }
}
