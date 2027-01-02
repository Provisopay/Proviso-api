// Rules for documents. Task: A-07. Who may upload: any member of the organization.
// Who may open: decided per link in links.ts with a fresh on-chain check.

export { documentLink, LINK_TTL_SECS } from "./links.ts";
export { sniffType, uploadDocument } from "./upload.ts";
