import { describe, expect, it } from "vitest";
import { memoryAccessReader } from "../db/access-reader.ts";
import {
  SEED_ADDRESSES,
  SEED_CONTRACT,
  SEED_ORDERS,
  SEED_OTHER_CONTRACT,
  SEED_USER_IDS,
  seedMemory,
} from "../db/seed.ts";
import { FakeChain, FakeClock } from "../ports/fakes.ts";
import {
  type AccessOptions,
  accessFor,
  canChange,
  canRead,
  memberRoles,
  orderAccess,
  rolesOf,
} from "./access.ts";

// LOCKED path. Task: A-04 (issue #4).

function setup() {
  const data = seedMemory();
  const clock = new FakeClock();
  const chain = new FakeChain();
  const opts: AccessOptions = { reader: memoryAccessReader(data), chain, now: () => clock.now() };
  return { data, clock, chain, opts };
}

const A = SEED_ADDRESSES;
const C = SEED_CONTRACT;

describe("accessFor", () => {
  it("members see the organization, outsiders do not", async () => {
    const { opts } = setup();
    expect(await accessFor({ address: A.requester }, C, opts)).toBe("member");
    expect(await accessFor({ address: A.outsider }, C, opts)).toBe("none");
    expect(await accessFor({ address: A.otherOrgAdmin }, C, opts)).toBe("none");
    expect(await accessFor({ address: A.admin }, SEED_OTHER_CONTRACT, opts)).toBe("none");
  });

  it("a seller or arbiter is an order party with access to their own orders only", async () => {
    const { opts } = setup();
    expect(await accessFor({ address: A.seller }, C, opts)).toBe("order_party");
    expect(await orderAccess({ address: A.seller }, C, SEED_ORDERS.active, opts)).toBe(
      "order_party",
    );
    expect(await orderAccess({ address: A.arbiter }, C, SEED_ORDERS.escalated, opts)).toBe(
      "order_party",
    );
    expect(await orderAccess({ address: A.seller }, C, 999n, opts)).toBe("none");
    expect(await orderAccess({ address: A.outsider }, C, SEED_ORDERS.active, opts)).toBe("none");
    expect(canRead("order_party")).toBe(true);
    expect(canChange("order_party")).toBe(false);
  });

  it("an auditor reads everything in one organization until the grant expires", async () => {
    const { opts, clock } = setup();
    const who = { address: A.auditor, userId: SEED_USER_IDS.auditor };
    expect(await accessFor(who, C, opts)).toBe("auditor");
    expect(await orderAccess(who, C, SEED_ORDERS.pending, opts)).toBe("auditor");
    expect(await accessFor(who, SEED_OTHER_CONTRACT, opts)).toBe("none");
    expect(canChange("auditor")).toBe(false);
    clock.advance(366 * 86_400);
    expect(await accessFor(who, C, opts)).toBe("none");
    // Without a signed-in user id the grant cannot be matched.
    expect(await accessFor({ address: A.auditor }, C, opts)).toBe("none");
  });

  it("a fresh check asks the contract and denies when the chain is down", async () => {
    const { opts, chain, data } = setup();
    const contract = chain.addContract(C);
    // Indexed says member; the contract says removed.
    expect(await accessFor({ address: A.requester }, C, opts, true)).toBe("none");
    contract.members.set(A.requester, 4);
    expect(await accessFor({ address: A.requester }, C, opts, true)).toBe("member");
    expect(chain.calls.filter((c) => c.startsWith("member:"))).toHaveLength(2);
    chain.down = true;
    expect(await accessFor({ address: A.requester }, C, opts, true)).toBe("none");
    expect(await orderAccess({ address: A.requester }, C, SEED_ORDERS.active, opts, true)).toBe(
      "none",
    );
    // The indexed check still works while the chain is down.
    expect(await accessFor({ address: A.requester }, C, opts)).toBe("member");
    data.orgMembers.delete(`${C}:${A.requester}`);
    expect(await accessFor({ address: A.requester }, C, opts)).toBe("none");
  });

  it("a fresh check with no chain reader configured denies", async () => {
    const { opts } = setup();
    const { chain: _chain, ...noChain } = opts;
    expect(await accessFor({ address: A.admin }, C, noChain, true)).toBe("none");
  });

  it("a failing reader denies instead of throwing", async () => {
    const { opts } = setup();
    const broken: AccessOptions = {
      ...opts,
      reader: {
        memberRoles: async () => {
          throw new Error("db down");
        },
        orderPartyIds: async () => [],
        isAuditor: async () => false,
      },
    };
    expect(await accessFor({ address: A.admin }, C, broken)).toBe("none");
  });

  it("reads roles as names", async () => {
    const { opts } = setup();
    expect(rolesOf(1 | 8)).toEqual(["admin", "approver"]);
    expect(await memberRoles({ address: A.finance }, C, opts)).toEqual(["finance"]);
    expect(await memberRoles({ address: A.outsider }, C, opts)).toEqual([]);
  });
});
