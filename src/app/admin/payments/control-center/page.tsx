import { redirect } from "next/navigation";

/** Old link: the payments console lives at /admin/payments/manage. */
export default function PaymentControlCenterPage() {
  redirect("/admin/payments/manage");
}
