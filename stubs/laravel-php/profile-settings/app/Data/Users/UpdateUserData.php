<?php

declare(strict_types=1);

namespace App\Data\Users;

use App\Data\Concerns\NormalizesInput;
use App\Http\Requests\Settings\ProfileUpdateRequest;
use Spatie\LaravelData\Data;
use Spatie\LaravelData\Optional;

/**
 * The one update contract for the users table. Each form has its own factory and
 * fills only its fields; the rest stay Optional and are not written.
 */
final class UpdateUserData extends Data
{
    use NormalizesInput;

    public function __construct(
        public readonly string|Optional $name = new Optional(),
        public readonly string|Optional $email = new Optional(),
    ) {
    }

    public static function fromProfileRequest(ProfileUpdateRequest $request): self
    {
        return new self(
            name: self::name($request->string('name')),
            email: self::identifier($request->string('email')),
        );
    }
}
