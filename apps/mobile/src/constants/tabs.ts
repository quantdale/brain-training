import type { AppIconName } from '@/components/ui/app-icon';

export interface TabDefinition {
  name: 'index' | 'games' | 'progress' | 'profile';
  label: string;
  testID: string;
  icon: AppIconName;
  href: '/' | '/games' | '/progress' | '/profile';
}

export const TAB_DEFINITIONS: readonly TabDefinition[] = [
  {
    name: 'index',
    label: 'Home',
    testID: 'tab-home',
    icon: 'home',
    href: '/',
  },
  {
    name: 'games',
    label: 'Games',
    testID: 'tab-games',
    icon: 'games',
    href: '/games',
  },
  {
    name: 'progress',
    label: 'Progress',
    testID: 'tab-progress',
    icon: 'progress',
    href: '/progress',
  },
  {
    name: 'profile',
    label: 'Profile',
    testID: 'tab-profile',
    icon: 'profile',
    href: '/profile',
  },
] as const;
