// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { JobRecord } from "@/lib/jobs/types";
import { ReviewForm } from "../review-form";
import { ReleasedFooter } from "../released-footer";

const baseJob = {
  id: "job-1",
  serviceType: "ac",
  repairProName: "Amidat Bello",
} as unknown as JobRecord;

describe("ReviewForm and ReleasedFooter", () => {
  it("uses service-specific subtitle without (optional) and falls back cleanly", () => {
    const { rerender } = render(
      <ReviewForm
        job={baseJob}
        payoutPending={true}
        rating={4}
        setRating={vi.fn()}
        reviewText=""
        setReviewText={vi.fn()}
        alreadyLeft={false}
      />,
    );

    expect(
      screen.getByText("Rate the A/C service and leave a short review"),
    ).toBeTruthy();
    expect(screen.queryByText(/optional/i)).toBeNull();
    expect(screen.getByText("Minimum 10 characters")).toBeTruthy();

    rerender(
      <ReviewForm
        job={{ ...baseJob, serviceType: "unknown_service" } as unknown as JobRecord}
        payoutPending={false}
        rating={4}
        setRating={vi.fn()}
        reviewText="Great service"
        setReviewText={vi.fn()}
        alreadyLeft={false}
      />,
    );

    expect(
      screen.getByText("Rate the service and leave a short review"),
    ).toBeTruthy();
    expect(screen.getByText("Looks good")).toBeTruthy();
  });

  it("disables Submit review until rating >= 1 and reviewValid is true", () => {
    const { rerender } = render(
      <ReleasedFooter
        viewer="motorist"
        busy={false}
        rating={5}
        reviewValid={false}
        showReviewForm={true}
        showJobComplete={false}
        canDisputeClosed={false}
        onSubmitReview={vi.fn()}
        onOpenDispute={vi.fn()}
        onDone={vi.fn()}
        onPaymentStatus={vi.fn()}
      />,
    );

    expect(
      (screen.getByRole("button", { name: "Submit review" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    rerender(
      <ReleasedFooter
        viewer="motorist"
        busy={false}
        rating={5}
        reviewValid={true}
        showReviewForm={true}
        showJobComplete={false}
        canDisputeClosed={false}
        onSubmitReview={vi.fn()}
        onOpenDispute={vi.fn()}
        onDone={vi.fn()}
        onPaymentStatus={vi.fn()}
      />,
    );

    expect(
      (screen.getByRole("button", { name: "Submit review" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
});
