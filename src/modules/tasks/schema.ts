import { z } from "zod";

// Zod shapes for tasks. Task: A-11.

export const taskKind = z.enum([
  "approve",
  "acknowledge",
  "review",
  "contest",
  "escalate",
  "rule",
  "close",
  "deliver",
]);

export const task = z.object({
  kind: taskKind,
  contractId: z.string(),
  poId: z.string(),
  deliveryNumber: z.number().int().nullable(),
  /** Plain words, such as "Approve order 12". */
  text: z.string(),
  /** When this task stops being possible, if it does. */
  dueAt: z.string().datetime().nullable(),
});

export const tasksResponse = z.object({ tasks: z.array(task) });
