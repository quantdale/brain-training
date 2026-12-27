import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';

import { MinTouchTarget } from '@/components/a11y';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Radii, Spacing } from '@/constants/theme';

export interface ErrorBoundaryProps {
  fallback?: ReactNode;
  onError?: (error: Error, info: ErrorInfo) => void;
  onRetry?: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  resetKey: number;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, resetKey: 0 };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true, resetKey: 0 };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info);
    if (!this.props.fallback) {
      AccessibilityInfo.announceForAccessibility(
        'Something went wrong. An unexpected error occurred.',
      );
    }
  }

  // INVARIANT: Incrementing resetKey forces a fresh subtree mount on retry instead of reusing the crashed instance; persisted progression stays untouched.
  private handleReset = () => {
    this.props.onRetry?.();
    this.setState((prev) => ({ hasError: false, resetKey: prev.resetKey + 1 }));
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <ThemedView type="surface" style={styles.card}>
          <View style={styles.content}>
            <ThemedText type="subtitle" themeColor="text">
              Something went wrong
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.body}>
              An unexpected error occurred on this screen. Try again to reload it.
            </ThemedText>
            <Pressable
              testID="error-boundary-retry"
              accessibilityRole="button"
              onPress={this.handleReset}
              style={({ pressed }) => [styles.button, pressed && styles.pressed]}
            >
              <ThemedText type="smallBold" themeColor="accentText">
                Try Again
              </ThemedText>
            </Pressable>
          </View>
        </ThemedView>
      );
    }

    return (
      <View key={this.state.resetKey} style={styles.container}>
        {this.props.children}
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  card: {
    borderRadius: Radii.large,
    padding: Spacing.four,
  },
  content: {
    gap: Spacing.two,
  },
  body: {
    marginBottom: Spacing.two,
  },
  button: {
    alignSelf: 'flex-start',
    ...MinTouchTarget,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Radii.pill,
    backgroundColor: 'transparent',
  },
  pressed: {
    opacity: 0.6,
  },
});
