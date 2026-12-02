"use client";

import { Component, type ReactNode } from "react";

/**
 * Catches a crash while rendering a Google map and tells the parent so it can
 * switch to the OpenStreetMap (Leaflet) fallback instead of the app error page.
 */
export class GoogleMapErrorBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}
