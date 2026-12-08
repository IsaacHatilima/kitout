<?php

declare(strict_types=1);

namespace App\Data\Concerns;

use Illuminate\Support\Stringable;

trait NormalizesInput
{
    protected static function name(Stringable $value): string
    {
        return $value->trim()->title()->value();
    }

    protected static function words(Stringable $value): string
    {
        return $value->trim()->ucwords()->value();
    }

    protected static function sentence(Stringable $value): string
    {
        return $value->trim()->ucfirst()->value();
    }

    protected static function identifier(Stringable $value): string
    {
        return $value->trim()->lower()->value();
    }
}
