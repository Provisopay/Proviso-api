import { customType, timestamp } from "drizzle-orm/pg-core";

/** Token amount in the smallest unit. Whole number, stored exactly, read as bigint. */
export const amount = customType<{ data: bigint; driverData: string }>({
  dataType: () => "numeric(39, 0)",
  toDriver: (value) => value.toString(),
  fromDriver: (value) => BigInt(value),
});

/** Unsigned 64-bit number from the contract, such as an order ID or quantity. */
export const u64 = customType<{ data: bigint; driverData: string }>({
  dataType: () => "numeric(20, 0)",
  toDriver: (value) => value.toString(),
  fromDriver: (value) => BigInt(value),
});

export const time = (name: string) => timestamp(name, { withTimezone: true });
