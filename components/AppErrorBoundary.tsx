import React from "react";
import { Pressable, Text, View } from "react-native";
import { captureClientError } from "../utils/observability";

type AppErrorBoundaryProps = {
  children: React.ReactNode;
};

type AppErrorBoundaryState = {
  hasError: boolean;
};

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    captureClientError(error, {
      source: "AppErrorBoundary",
      isFatal: true,
      componentStack: errorInfo.componentStack?.slice(0, 1500),
    });
  }

  private handleReset = () => {
    this.setState({ hasError: false });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <View className="flex-1 items-center justify-center bg-[#121212] px-6">
          <Text className="mb-2 text-center text-xl font-bold text-white">
            Something went wrong
          </Text>
          <Text className="mb-6 text-center text-sm text-neutral-400">
            PolyTune ran into an unexpected display error. Tap below to reload
            your session.
          </Text>
          <Pressable
            onPress={this.handleReset}
            className="rounded-full bg-[#22C55E] px-6 py-3 active:opacity-80"
          >
            <Text className="text-sm font-semibold text-black">Try Again</Text>
          </Pressable>
        </View>
      );
    }

    return this.props.children;
  }
}
