import { Component, type ErrorInfo, type ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LoadFailure } from './LoadFailure';
import { hideNativeSplash } from './BootScreen';

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean; version: number }> {
  state = { failed: false, version: 0 };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    // Component names are useful diagnostics; never log session tokens or profile payloads.
    console.error('drink2 screen failed', error.name, info.componentStack);
    // A crash before BootScreen laid out must not stay hidden behind the native splash.
    hideNativeSplash();
  }
  render() {
    if (this.state.failed) return <SafeAreaProvider><LoadFailure title="Something went wrong." message="Reload the app to try again. Your saved account and events are safe." onRetry={() => this.setState(({ version }) => ({ failed: false, version: version + 1 }))} /></SafeAreaProvider>;
    return this.props.children;
  }
}
