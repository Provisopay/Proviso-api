import type { IndexedEvent } from "../indexer/reader.ts";
import type { Mailer } from "../ports/index.ts";

// Task: A-15 (issue #21). Email notifications for approvals, deliveries, deadlines and
// payments (VIS-3). A mail names the order and links to the app; the private details
// stay in the app. Recipients are looked up by address through `emailFor`.

export interface NotifyDeps {
  mailer: Mailer;
  appUrl: string;
  emailFor(address: string): Promise<string | null>;
  /** Addresses that hold the role in the organization. */
  membersWithRole(contractId: string, role: "approver" | "finance"): Promise<string[]>;
  /** The order's parties, from the index. */
  order(
    contractId: string,
    poId: bigint,
  ): Promise<{ requester: string; receiver: string; seller: string; arbiter: string } | undefined>;
}

export interface Notice {
  to: string;
  subject: string;
  text: string;
}

function link(deps: NotifyDeps, contractId: string, poId: string): string {
  return `${deps.appUrl}/orgs/${contractId}/orders/${poId}`;
}

/** The notices one event produces. Pure apart from the lookups. */
export async function noticesFor(
  deps: NotifyDeps,
  contractId: string,
  event: IndexedEvent,
): Promise<Notice[]> {
  const poId = typeof event.fields.poId === "string" ? event.fields.poId : undefined;
  if (poId === undefined) return [];
  const order = await deps.order(contractId, BigInt(poId));
  if (order === undefined) return [];
  const url = link(deps, contractId, poId);
  const toAddresses: { address: string; subject: string; text: string }[] = [];
  switch (event.name) {
    case "po_submitted":
      for (const a of await deps.membersWithRole(contractId, "approver")) {
        if (a !== order.requester)
          toAddresses.push({
            address: a,
            subject: `Order ${poId} needs your approval`,
            text: `An order is waiting for approval.\n\n${url}`,
          });
      }
      break;
    case "po_reserved":
      toAddresses.push({
        address: order.requester,
        subject: `Order ${poId} is approved`,
        text: `Your order was approved and its funds are reserved.\n\n${url}`,
      });
      toAddresses.push({
        address: order.seller,
        subject: `Order ${poId} is ready for you`,
        text: `An order is approved and waiting for your acknowledgement. Check the reserve in the app before you deliver.\n\n${url}`,
      });
      break;
    case "po_rejected":
      toAddresses.push({
        address: order.requester,
        subject: `Order ${poId} was rejected`,
        text: `Your order was rejected.\n\n${url}`,
      });
      break;
    case "delivery_submitted":
      toAddresses.push({
        address: order.receiver,
        subject: `Delivery on order ${poId} needs review`,
        text: `A delivery is waiting for your review.\n\n${url}`,
      });
      break;
    case "delivery_reviewed":
      toAddresses.push({
        address: order.seller,
        subject: `Delivery on order ${poId} was reviewed`,
        text: `The receiver reviewed your delivery.\n\n${url}`,
      });
      break;
    case "delivery_escalated":
      toAddresses.push({
        address: order.arbiter,
        subject: `Order ${poId} needs a ruling`,
        text: `A delivery was escalated to you.\n\n${url}`,
      });
      break;
    case "payment_made":
      toAddresses.push({
        address: order.seller,
        subject: `Payment on order ${poId}`,
        text: `A payment was made for your delivery.\n\n${url}`,
      });
      toAddresses.push({
        address: order.requester,
        subject: `Payment on order ${poId}`,
        text: `A payment was made on your order.\n\n${url}`,
      });
      break;
    default:
      return [];
  }
  const notices: Notice[] = [];
  for (const t of toAddresses) {
    const email = await deps.emailFor(t.address);
    if (email !== null) notices.push({ to: email, subject: t.subject, text: t.text });
  }
  return notices;
}

/** Deadline reminders: orders still open one day before their delivery deadline. */
export async function deadlineNotices(
  deps: NotifyDeps,
  orders: {
    contractId: string;
    poId: bigint;
    seller: string;
    requester: string;
    deliveryDeadline: Date;
    status: string;
  }[],
  now: Date,
): Promise<Notice[]> {
  const notices: Notice[] = [];
  for (const po of orders) {
    if (po.status !== "Active") continue;
    const left = po.deliveryDeadline.getTime() - now.getTime();
    if (left <= 0 || left > 86_400_000) continue;
    const url = link(deps, po.contractId, po.poId.toString());
    for (const address of [po.seller, po.requester]) {
      const email = await deps.emailFor(address);
      if (email !== null)
        notices.push({
          to: email,
          subject: `Order ${po.poId} deadline is tomorrow`,
          text: `The delivery deadline is within a day.\n\n${url}`,
        });
    }
  }
  return notices;
}

export async function sendNotices(
  mailer: Mailer,
  notices: Notice[],
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (const n of notices) {
    try {
      await mailer.send(n);
      sent += 1;
    } catch {
      failed += 1;
    }
  }
  return { sent, failed };
}
