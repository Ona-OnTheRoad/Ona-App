"use client";

import { realEmailOrNull } from "@/lib/placeholder-email";
import type { UpdateUserProfile } from "@/components/profile/shared/types";
import type { UserProfile } from "@/lib/types";
import { AddEmailFlow } from "./add-email-flow";
import { EmailChangeFlow } from "./email-change-flow";

/**
 * The email row of Contact & security: "Add email" for an account that has none
 * (it signed up with just a phone number), otherwise the normal change flow.
 */
export function EmailRow({
  isLight,
  userProfile,
  accessToken,
  updateUserProfile,
}: {
  isLight: boolean;
  userProfile: UserProfile;
  accessToken: string;
  updateUserProfile: UpdateUserProfile;
}) {
  const email = realEmailOrNull(userProfile.email);
  if (!email) {
    return (
      <AddEmailFlow
        isLight={isLight}
        onEmailAdded={(e) => updateUserProfile({ email: e, emailVerified: true })}
      />
    );
  }
  return (
    <EmailChangeFlow
      isLight={isLight}
      currentEmail={email}
      isEmailVerified={!!userProfile.emailVerified}
      guarantorName={userProfile.guarantor?.fullName}
      accessToken={accessToken}
      onEmailChanged={(e) => updateUserProfile({ email: e })}
    />
  );
}
