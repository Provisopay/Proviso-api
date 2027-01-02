import { z } from "zod";

// Zod shapes for exports. Task: A-16.

export const paymentsCsvColumns = z.tuple([
  z.literal("paid_at"),
  z.literal("po_id"),
  z.literal("delivery"),
  z.literal("to"),
  z.literal("amount"),
  z.literal("tx_hash"),
]);

export const budgetsCsvColumns = z.tuple([
  z.literal("budget_id"),
  z.literal("name"),
  z.literal("allocated"),
  z.literal("available"),
  z.literal("reserved"),
  z.literal("spent"),
  z.literal("active"),
]);
