import type { z } from "zod";
import type { Approval, Delivery, PurchaseOrder } from "../../db/memory.ts";
import { hasRole } from "../../plugins/access.ts";
import type { OrdersRepo } from "../orders/repo.ts";
import type { OrgsRepo } from "../orgs/repo.ts";
import type { task } from "./schema.ts";

// Task: A-11 (issue #16). What the signed-in person can act on right now, by role and
// by order party, across every organization they belong to (VIS-1). Every task names a
// contract action; the API itself never performs one.

export type Task = z.infer<typeof task>;

export interface TasksOptions {
  orders: OrdersRepo;
  orgs: OrgsRepo;
  memberRoles(contractId: string, address: string): Promise<number>;
  now(): Date;
}

export async function tasksFor(
  opts: TasksOptions,
  who: { address: string; userId: string },
): Promise<Task[]> {
  const now = opts.now();
  const contractIds = await opts.orgs.orgsFor(who.address, who.userId, now);
  const orders = await opts.orders.ordersFor(contractIds);
  const deliveries = await opts.orders.deliveriesFor(contractIds);
  const approvals = await opts.orders.approvalsFor(contractIds);
  const roles = new Map<string, number>();
  for (const id of contractIds) roles.set(id, await opts.memberRoles(id, who.address));
  const tasks: Task[] = [];
  for (const po of orders) {
    const bits = roles.get(po.contractId) ?? 0;
    const mine = (d: Delivery) => d.contractId === po.contractId && d.poId === po.poId;
    const open = deliveries.filter(mine).find((d) => d.status !== "Final");
    tasks.push(...memberTasks(po, bits, who.address, approvals, open, now));
    tasks.push(...partyTasks(po, who.address, open, now));
  }
  return tasks.sort(
    (a, b) => (a.dueAt ?? "9").localeCompare(b.dueAt ?? "9") || a.poId.localeCompare(b.poId),
  );
}

function memberTasks(
  po: PurchaseOrder,
  bits: number,
  address: string,
  approvals: Approval[],
  open: Delivery | undefined,
  now: Date,
): Task[] {
  const out: Task[] = [];
  const base = { contractId: po.contractId, poId: po.poId.toString(), deliveryNumber: null };
  if (po.status === "Pending" && hasRole(bits, "approver") && po.approvalExpiresAt > now) {
    const already = approvals.some(
      (a) => a.contractId === po.contractId && a.poId === po.poId && a.approver === address,
    );
    // The requester never approves their own order (role separation).
    if (!already && po.requester !== address)
      out.push({
        ...base,
        kind: "approve",
        text: `Approve or reject order ${po.poId}`,
        dueAt: po.approvalExpiresAt.toISOString(),
      });
  }
  if (po.status === "Active" && po.receiver === address && open?.status === "Submitted") {
    out.push({
      ...base,
      deliveryNumber: open.number,
      kind: "review",
      text: `Review delivery ${open.number} of order ${po.poId}`,
      dueAt: open.inspectionEndsAt.toISOString(),
    });
  }
  if (
    po.status === "Active" &&
    hasRole(bits, "finance") &&
    po.deliveryDeadline <= now &&
    open === undefined
  ) {
    out.push({
      ...base,
      kind: "close",
      text: `Close order ${po.poId}: the deadline has passed`,
      dueAt: null,
    });
  }
  return out;
}

function partyTasks(
  po: PurchaseOrder,
  address: string,
  open: Delivery | undefined,
  now: Date,
): Task[] {
  const out: Task[] = [];
  const base = { contractId: po.contractId, poId: po.poId.toString(), deliveryNumber: null };
  if (po.seller === address) {
    if (po.status === "Approved")
      out.push({
        ...base,
        kind: "acknowledge",
        text: `Acknowledge or decline order ${po.poId}`,
        dueAt: null,
      });
    if (po.status === "Active" && open === undefined && po.deliveryDeadline > now) {
      out.push({
        ...base,
        kind: "deliver",
        text: `Deliver order ${po.poId}`,
        dueAt: po.deliveryDeadline.toISOString(),
      });
    }
    if (open?.status === "Contestable" && open.contestEndsAt !== null && open.contestEndsAt > now) {
      out.push({
        ...base,
        deliveryNumber: open.number,
        kind: "contest",
        text: `Contest the review of delivery ${open.number} of order ${po.poId}, or let it stand`,
        dueAt: open.contestEndsAt.toISOString(),
      });
    }
    if (open?.status === "Submitted" && open.inspectionEndsAt <= now) {
      out.push({
        ...base,
        deliveryNumber: open.number,
        kind: "escalate",
        text: `The receiver has not reviewed delivery ${open.number} of order ${po.poId}. You may escalate`,
        dueAt: null,
      });
    }
  }
  if (po.arbiter === address && open?.status === "Escalated") {
    out.push({
      ...base,
      deliveryNumber: open.number,
      kind: "rule",
      text: `Rule on delivery ${open.number} of order ${po.poId}`,
      dueAt: null,
    });
  }
  return out;
}
