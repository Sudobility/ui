import { Platform } from 'react-native';

import type { UiPlatform } from './contract';

export type { UiPlatform } from './contract';

export const UI_PLATFORM: UiPlatform = Platform.OS as UiPlatform;
