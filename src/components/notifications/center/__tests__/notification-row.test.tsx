// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AppNotification } from "@/lib/notifications/types";
import { NotificationRow } from "../notification-row";

const mk = (o: Partial<AppNotification>): AppNotification =>
  ({
    id: "n1",
    userId: "u1",
    category: "system",
    priority: "normal",
    title: "Welcome",
    body: "A long body of text for the note",
    createdAt: new Date().toISOString(),
    readAt: null,
    ...o,
  }) as AppNotification;

const renderRow = (n: AppNotification) => {
  const markRead = vi.fn(async () => {});
  const runAction = vi.fn(async () => {});
  render(
    <ul>
      <NotificationRow n={n} accountType="motorist" hoverHoldId={null} onEnter={() => {}} onLeave={() => {}} markRead={markRead} runAction={runAction} />
    </ul>,
  );
  return { markRead, runAction, button: screen.getByRole("button") };
};

describe("NotificationRow", () => {
  it("a text-only note expands in place, marks read once, and never navigates", () => {
    const { button, markRead, runAction } = renderRow(mk({ actionType: "none", href: null }));
    expect(screen.getByText("Tap to expand")).toBeTruthy();
    fireEvent.click(button);
    expect(screen.getByText("Tap to collapse")).toBeTruthy();
    expect(markRead).toHaveBeenCalledWith(["n1"]);
    expect(runAction).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(screen.getByText("Tap to expand")).toBeTruthy();
    expect(markRead).toHaveBeenCalledTimes(2);
  });

  it("an already-read note is not marked read again", () => {
    const { button, markRead } = renderRow(mk({ actionType: "none", href: null, readAt: new Date().toISOString() }));
    fireEvent.click(button);
    expect(markRead).not.toHaveBeenCalled();
  });

  it("a finished-job note is still tappable and runs the action (opens the dialog)", () => {
    const { button, runAction } = renderRow(
      mk({ category: "requests", actionType: "open_job", href: "/jobs/abc", jobId: "abc", jobStatus: "cancelled" }),
    );
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    expect(runAction).toHaveBeenCalledTimes(1);
  });
});
