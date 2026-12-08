import type { Preset } from '../types.js';
import laravelPhp from './laravel-php/index.js';

/** Register new presets here (laravel-rust, nest, …). */
export const presets: Preset[] = [laravelPhp];

export const findPreset = (name: string): Preset | undefined => presets.find((p) => p.name === name);
