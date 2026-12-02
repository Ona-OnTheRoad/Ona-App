// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loader = vi.hoisted(() => ({ isLoaded: false, loadError: undefined as Error | undefined, scriptLoaded: false }));
const live = vi.hoisted(() => ({ enabled: true, crash: false }));

vi.mock("@/lib/google-maps-loader", () => ({ useOnaGoogleMaps: () => loader }));
vi.mock("@/lib/google-maps", async (orig) => ({
  ...(await orig<typeof import("@/lib/google-maps")>()),
  getGoogleMapsApiKey: () => "AIzaSyTestKeyTestKeyTestKey12345",
  shouldUseLiveMaps: () => live.enabled,
}));
vi.mock("@/lib/location-gate", () => ({ useLocationGate: () => ({ gate: "ready", allow: vi.fn(), skip: vi.fn() }) }));
vi.mock("@/lib/store", () => ({ useApp: () => ({ theme: "light" }) }));
vi.mock("../service-map/osm-service-map-lazy", () => ({ OsmServiceMap: () => <div data-testid="leaflet" /> }));
vi.mock("../service-map/google-service-map", () => ({
  GoogleServiceMap: () => {
    if (live.crash) throw new Error("google render crash");
    return <div data-testid="google" />;
  },
}));
vi.mock("../service-map/map-loading", () => ({ MapLoading: () => <div data-testid="loading" /> }));
vi.mock("../service-map/location-gate-prompt", () => ({ LocationGatePrompt: () => null }));

import { ServiceMap } from "../service-map";

beforeEach(() => {
  vi.useFakeTimers();
  loader.isLoaded = false;
  loader.loadError = undefined;
  live.enabled = true;
  live.crash = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("home map falls back to Leaflet when Google is not working", () => {
  it("uses Leaflet straight away when live maps are off / no key", () => {
    live.enabled = false;
    render(<ServiceMap technicians={[]} />);
    expect(screen.getByTestId("leaflet")).toBeTruthy();
  });

  it("shows Google when it loads", () => {
    loader.isLoaded = true;
    render(<ServiceMap technicians={[]} />);
    expect(screen.getByTestId("google")).toBeTruthy();
    expect(screen.queryByTestId("leaflet")).toBeNull();
  });

  it("switches to Leaflet when the Google script fails to load", () => {
    loader.loadError = new Error("script blocked");
    render(<ServiceMap technicians={[]} />);
    expect(screen.getByTestId("leaflet")).toBeTruthy();
  });

  it("switches to Leaflet when the Google script hangs past the timeout", () => {
    render(<ServiceMap technicians={[]} />);
    expect(screen.queryByTestId("leaflet")).toBeNull(); // still waiting
    act(() => void vi.advanceTimersByTime(5_900));
    expect(screen.queryByTestId("leaflet")).toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.getByTestId("leaflet")).toBeTruthy();
    expect(screen.getByText("Retry Google")).toBeTruthy();
  });

  it("does not time out once Google has loaded", () => {
    const { rerender } = render(<ServiceMap technicians={[]} />);
    act(() => void vi.advanceTimersByTime(3_000));
    loader.isLoaded = true;
    rerender(<ServiceMap technicians={[]} />);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(screen.getByTestId("google")).toBeTruthy();
    expect(screen.queryByTestId("leaflet")).toBeNull();
  });

  it("re-renders of the parent do not keep resetting the timeout", () => {
    const { rerender } = render(<ServiceMap technicians={[]} />);
    for (let i = 0; i < 5; i += 1) {
      act(() => void vi.advanceTimersByTime(1_500));
      rerender(<ServiceMap technicians={[]} />); // fresh props each time, like a polling refresh
    }
    expect(screen.getByTestId("leaflet")).toBeTruthy();
  });

  it("switches to Leaflet instead of the app error page when Google crashes while rendering", () => {
    loader.isLoaded = true;
    live.crash = true;
    render(<ServiceMap technicians={[]} />);
    expect(screen.getByTestId("leaflet")).toBeTruthy();
  });
});
