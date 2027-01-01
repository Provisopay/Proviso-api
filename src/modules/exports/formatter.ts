export interface PaymentRecord {
  paidAt: Date;
  contractId: string;
  poId: string;
  to: string;
  /** Smallest token unit, as text. */
  amount: string;
  txHash: string;
}

export interface ExportFormatter {
  format: string;
  write(payments: PaymentRecord[]): Promise<Uint8Array>;
}
