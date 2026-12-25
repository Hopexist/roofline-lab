import type { Chip } from '../core/roofline.ts'
import json from './chips.json' with { type: 'json' }

export const CHIPS = json as Chip[]
