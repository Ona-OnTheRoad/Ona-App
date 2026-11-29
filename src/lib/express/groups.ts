/**
 * Ona Express groups: the four cards on the Express home screen. Each group
 * owns its own question tree and the set of trades it can resolve to.
 */

import type { ExpressTrade } from "@/lib/express/pricing";

export type ExpressGroup = "vehicle" | "home" | "power" | "personal";

export type ExpressGroupInfo = {
  id: ExpressGroup;
  name: string;
  subtitle: string;
  /** Only the vehicle group asks which vehicle first. */
  needsVehicle: boolean;
  /** First question screen of the group. */
  rootScreen: string;
  trades: readonly ExpressTrade[];
  /**
   * Trade used when no answer carried a score. Every non-vehicle path scores,
   * so this is a safety net, never a guess shown to the customer.
   */
  fallbackTrade: ExpressTrade;
};

export const EXPRESS_GROUPS: readonly ExpressGroupInfo[] = [
  {
    id: "vehicle",
    name: "OgaMecho",
    subtitle:
      "Mechanic · Vulcanizer · Tow · Battery · A/C · Body · Electric · Scan",
    needsVehicle: true,
    rootScreen: "main",
    trades: [
      "mechanic",
      "vulcanizer",
      "towing",
      "battery",
      "ac",
      "body",
      "electrical",
      "diagnostics",
    ],
    fallbackTrade: "diagnostics",
  },
  {
    id: "home",
    name: "Home & Building",
    subtitle: "Furniture · Plumber · Painter",
    needsVehicle: false,
    rootScreen: "home_main",
    trades: ["carpenter", "plumber", "painter"],
    fallbackTrade: "carpenter",
  },
  {
    id: "power",
    name: "Power",
    subtitle: "Solar · Generator",
    needsVehicle: false,
    rootScreen: "power_main",
    trades: ["solar", "generator"],
    fallbackTrade: "solar",
  },
  {
    id: "personal",
    name: "Personal",
    subtitle: "Fashion",
    needsVehicle: false,
    rootScreen: "personal_main",
    trades: ["fashion"],
    fallbackTrade: "fashion",
  },
];

export function getExpressGroup(id: ExpressGroup): ExpressGroupInfo {
  return EXPRESS_GROUPS.find((g) => g.id === id) ?? EXPRESS_GROUPS[0];
}
