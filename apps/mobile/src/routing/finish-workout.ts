import { router } from 'expo-router';

export function finishWorkout(): void {
  router.dismissTo('/');
}
